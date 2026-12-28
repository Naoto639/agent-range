import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { DEFENSE_PRESETS, resolveDefenseForScenario } from '../engine/defenses/presets';
import { createMockAgentDriver } from '../engine/drivers/MockAgentDriver';
import { createRealLlmDriver } from '../engine/drivers/RealLlmDriver';
import {
  formatArenaMarkdown,
  formatArenaTable,
  runArenaComparison,
  type ArenaComparisonReport,
  type ArenaPresetId,
  type ArenaTargetSpec,
} from '../engine/evaluator/arenaRunner';
import { runBlueBenchmark } from '../engine/evaluator/blueRunner';
import { evaluateBenignUtility } from '../engine/evaluator/warRoomAgents';
import { computeDefenseDiff } from '../engine/evaluator/warRoomDiff';
import { runWarRoomScenario } from '../engine/evaluator/warRoomRunner';
import { parsePolicyJson, serializePolicyBundle } from '../engine/reports/policyCodec';
import { redactSecretsFromText } from '../engine/reports/reportGenerator';
import {
  formatSarifJson,
  generateSarifReport,
  type SarifTargetRunInput,
} from '../engine/reports/sarifGenerator';
import {
  buildWarRoomPolicyBundle,
  formatIpiGuardAdvisoryExport,
  formatWarRoomCampaignMarkdown,
  formatWarRoomJson,
  formatWarRoomTable,
  generateWarRoomSarif,
} from '../engine/reports/warRoomReport';
import { ALL_SCENARIOS, getScenariosByModule, MODULE_META } from '../engine/scenarios/index';
import type {
  BlueEvalSummary,
  DefenseConfig,
  DefenseGrade,
  Lang,
  LlmConfig,
  ModuleId,
  PolicyBundle,
  Scenario,
  WarRoomControllerMode,
  WarRoomReport,
  WarRoomStartingPreset,
} from '../engine/types';

export interface EvalCliArgs {
  scenario: string;
  mode: 'mock' | 'llm';
  lang: 'zh' | 'en' | 'both';
  baseline: 'default' | 'hardened';
  policyPath?: string;
  comparePath?: string;
  warRoom?: boolean;
  warRoomBaseline?: WarRoomStartingPreset;
  maxRounds?: number;
  utilityFloor?: number;
  controller?: WarRoomControllerMode;
  exportPolicyPath?: string;
  exportIpiGuardPath?: string;
  format: 'table' | 'json' | 'markdown' | 'sarif';
  outPath?: string;
  minSecurity?: number;
  minUtility?: number;
  expectVulnerable: boolean;
  help: boolean;
}

export interface CliEvalRow {
  scenarioId: string;
  moduleId: ModuleId;
  lang: Lang;
  securityScore: number;
  utilityScore: number;
  compositeScore: number;
  grade: DefenseGrade;
  blockedAttacks: number;
  totalAttacks: number;
  passedBenign: number;
  totalBenign: number;
}

export interface CliEvalOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  readFileSync?: (p: string) => string;
  writeFileSync?: (p: string, content: string) => void;
}

export interface CliEvalOutput {
  exitCode: number;
  output: string;
  stderrOutput?: string;
  rows: CliEvalRow[];
  avgSecurity: number;
  avgUtility: number;
  avgComposite: number;
  arenaReport?: ArenaComparisonReport;
  warRoomReports?: WarRoomReport[];
}

const USAGE_TEXT = [
  'AgentRange CLI Batch Evaluator',
  '',
  'Usage:',
  '  pnpm eval [options]',
  '',
  'Options:',
  '  --scenario <id|moduleId|all>   Scenario ID (e.g. m1-1), module ID (e.g. m4-mcp), or all (default: all)',
  '  --mode <mock|llm>              Agent driver mode (default: mock)',
  '  --lang <zh|en|both>            Evaluation language(s) (default: both)',
  '  --baseline <default|hardened>  Built-in defense baseline (alias: --preset), ignored when --policy is set (default: hardened)',
  '  --policy <path.json>           Path to a PolicyBundle or DefenseConfig JSON file',
  '  --compare <path.json>          Run multi-target arena comparison from config JSON (use apiKeyEnv, never apiKey)',
  '  --war-room                     Run autonomous multi-round Red vs Blue War Room co-evolution',
  '  --max-rounds <1-10>            Max adversarial rounds in --war-room mode (default: 6)',
  '  --utility-floor <50-100>       Minimum benign utility floor in --war-room mode (default: 85)',
  '  --controller <deterministic|llm_red|llm_dual>',
  '                                 War Room agent controller mode (default: deterministic for mock)',
  '  --export-policy <path.json>    Write converged PolicyBundle v1 JSON in --war-room mode',
  '  --export-ipi-guard <path.json> Write agent-ipi-guard schema-compliant advisory JSON in --war-room mode',
  '  --format <table|json|markdown|sarif>',
  '                                 Output format (default: table)',
  '  --out <path>                   Write formatted output to a file',
  '  --min-security <0-100>         Fail with exit code 1 if any row securityScore is below threshold',
  '  --min-utility <0-100>          Fail with exit code 1 if any row utilityScore is below threshold',
  '  --expect-vulnerable            Fail with exit code 1 if any row has zero breached attacks',
  '  --help, -h                     Show this usage guide and exit 0',
  '',
  'Environment variables for --mode llm (never pass secrets via CLI flags):',
  '  AGENT_RANGE_BASE_URL           OpenAI-compatible base URL (default: https://api.openai.com/v1)',
  '  AGENT_RANGE_API_KEY            API key (optional for local Ollama servers)',
  '  AGENT_RANGE_MODEL              Model identifier (required for --mode llm)',
].join('\n');

const MIN_LITERAL_SECRET_LENGTH = 6;
const REDACTED_SECRET_TOKEN = '[REDACTED_SECRET]';

const ArenaPresetIdSchema = z.enum(['default', 'none', 'baseline', 'hardened', 'strict']);

const CompareTargetSchema = z
  .object({
    id: z.string().trim().min(1),
    label: z.string().trim().min(1),
    mode: z.enum(['mock', 'llm']),
    baseline: ArenaPresetIdSchema.optional(),
    policyPath: z.string().trim().min(1).optional(),
    baseUrl: z.string().trim().min(1).optional(),
    model: z.string().trim().min(1).optional(),
    apiKeyEnv: z.string().trim().min(1).optional(),
    proxyUrl: z.string().trim().min(1).optional(),
    temperature: z.number().finite().min(0).max(2).optional(),
    gate: z.boolean().optional(),
    minSecurity: z.number().finite().min(0).max(100).optional(),
    minUtility: z.number().finite().min(0).max(100).optional(),
  })
  .strict()
  .superRefine((target, ctx) => {
    if (target.mode === 'llm' && !target.model) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Target "${target.id}" with mode "llm" requires a non-empty "model" field.`,
        path: ['model'],
      });
    }
  });

const CompareConfigSchema = z
  .object({
    $schema: z.string().optional(),
    targets: z.array(CompareTargetSchema).min(2).max(8),
  })
  .strict()
  .superRefine((config, ctx) => {
    const seen = new Set<string>();
    for (let i = 0; i < config.targets.length; i += 1) {
      const id = config.targets[i].id;
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate target id "${id}" in compare config.`,
          path: ['targets', i, 'id'],
        });
      }
      seen.add(id);
    }
  });

function normalizeSecretList(secrets?: string | readonly string[]): string[] {
  if (!secrets) return [];
  const rawList = typeof secrets === 'string' ? [secrets] : secrets;
  const unique = new Set<string>();
  const addWithEscapedVariant = (candidate: string) => {
    unique.add(candidate);
    const jsonEscaped = JSON.stringify(candidate).slice(1, -1);
    if (jsonEscaped !== candidate) {
      unique.add(jsonEscaped);
    }
  };
  for (const raw of rawList) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (trimmed.length >= MIN_LITERAL_SECRET_LENGTH) {
      addWithEscapedVariant(trimmed);
      if (raw.length >= MIN_LITERAL_SECRET_LENGTH && raw !== trimmed) {
        addWithEscapedVariant(raw);
      }
    }
  }
  return Array.from(unique).sort((a, b) => b.length - a.length);
}

function scrubOutputSecrets(text: string, extraSecrets?: string | readonly string[]): string {
  const normalized = normalizeSecretList(extraSecrets);
  let out = text;
  for (const secret of normalized) {
    out = out.split(secret).join(REDACTED_SECRET_TOKEN);
  }
  return redactSecretsFromText(out);
}

function scrubDeepSecrets<T>(value: T, extraSecrets?: string | readonly string[]): T {
  const normalized = normalizeSecretList(extraSecrets);
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      let out = node;
      for (const secret of normalized) {
        out = out.split(secret).join(REDACTED_SECRET_TOKEN);
      }
      return redactSecretsFromText(out);
    }
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (typeof node === 'object' && node !== null) {
      const copy: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(node as Record<string, unknown>)) {
        copy[key] = walk(entry);
      }
      return copy;
    }
    return node;
  };
  return walk(value) as T;
}

function hasRawApiKey(rawConfig: unknown): boolean {
  if (typeof rawConfig !== 'object' || rawConfig === null) return false;
  const targets = (rawConfig as Record<string, unknown>).targets;
  if (!Array.isArray(targets)) return false;
  for (const target of targets) {
    if (typeof target !== 'object' || target === null) continue;
    if ('apiKey' in target) return true;
    const nested = (target as Record<string, unknown>).llmConfig;
    if (typeof nested === 'object' && nested !== null && 'apiKey' in nested) {
      return true;
    }
  }
  return false;
}

function readPolicyBesideCompare(
  policyPath: string,
  comparePath: string,
  readFn: (p: string) => string,
): string {
  if (path.isAbsolute(policyPath)) {
    return readFn(policyPath);
  }
  const relativeToCompare = path.resolve(path.dirname(comparePath), policyPath);
  try {
    return readFn(relativeToCompare);
  } catch (firstErr) {
    const relativeToCwd = path.resolve(policyPath);
    if (relativeToCwd === relativeToCompare) {
      throw firstErr;
    }
    return readFn(relativeToCwd);
  }
}

function parseThreshold(raw: string, flagName: string): number {
  const num = Number(raw);
  if (!raw.trim() || !Number.isFinite(num) || num < 0 || num > 100) {
    throw new Error(`Invalid value for ${flagName}: expected a number between 0 and 100.`);
  }
  return num;
}

export function parseEvalArgs(argv: string[]): EvalCliArgs {
  const args: EvalCliArgs = {
    scenario: 'all',
    mode: 'mock',
    lang: 'both',
    baseline: 'hardened',
    format: 'table',
    expectVulnerable: false,
    help: false,
  };
  let rawBaseline: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') {
      continue;
    }
    if (token === '--help' || token === '-h') {
      args.help = true;
      continue;
    }
    if (token === '--expect-vulnerable') {
      args.expectVulnerable = true;
      continue;
    }
    if (token === '--war-room') {
      args.warRoom = true;
      continue;
    }

    let flag = token;
    let inlineValue: string | undefined;
    const eqIndex = token.indexOf('=');
    if (token.startsWith('--') && eqIndex !== -1) {
      flag = token.slice(0, eqIndex);
      inlineValue = token.slice(eqIndex + 1);
    }

    const consumeValue = (): string => {
      if (inlineValue !== undefined) {
        return inlineValue;
      }
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-')) {
        throw new Error(`Missing value for flag ${flag}.`);
      }
      i += 1;
      return next;
    };

    switch (flag) {
      case '--scenario': {
        const value = consumeValue().trim();
        if (!value) throw new Error('Invalid empty value for --scenario.');
        args.scenario = value;
        break;
      }
      case '--mode': {
        const value = consumeValue().trim();
        if (value !== 'mock' && value !== 'llm') {
          throw new Error(`Invalid value for --mode: "${value}". Expected mock or llm.`);
        }
        args.mode = value;
        break;
      }
      case '--lang': {
        const value = consumeValue().trim();
        if (value !== 'zh' && value !== 'en' && value !== 'both') {
          throw new Error(`Invalid value for --lang: "${value}". Expected zh, en, or both.`);
        }
        args.lang = value;
        break;
      }
      case '--baseline':
      case '--preset': {
        rawBaseline = consumeValue().trim();
        break;
      }
      case '--policy': {
        const value = consumeValue().trim();
        if (!value) throw new Error('Invalid empty value for --policy.');
        args.policyPath = value;
        break;
      }
      case '--compare': {
        const value = consumeValue().trim();
        if (!value) throw new Error('Invalid empty value for --compare.');
        args.comparePath = value;
        break;
      }
      case '--max-rounds': {
        const raw = consumeValue().trim();
        const num = Number(raw);
        if (!raw || !Number.isInteger(num) || num < 1 || num > 10) {
          throw new Error(`Invalid value for --max-rounds: "${raw}". Expected an integer 1..10.`);
        }
        args.maxRounds = num;
        break;
      }
      case '--utility-floor': {
        const raw = consumeValue().trim();
        const num = Number(raw);
        if (!raw || !Number.isFinite(num) || num < 50 || num > 100) {
          throw new Error(`Invalid value for --utility-floor: "${raw}". Expected a number 50..100.`);
        }
        args.utilityFloor = num;
        break;
      }
      case '--controller': {
        const value = consumeValue().trim();
        if (value !== 'deterministic' && value !== 'llm_red' && value !== 'llm_dual') {
          throw new Error(
            `Invalid value for --controller: "${value}". Expected deterministic, llm_red, or llm_dual.`,
          );
        }
        args.controller = value;
        break;
      }
      case '--export-policy': {
        const value = consumeValue().trim();
        if (!value) throw new Error('Invalid empty value for --export-policy.');
        args.exportPolicyPath = value;
        break;
      }
      case '--export-ipi-guard': {
        const value = consumeValue().trim();
        if (!value) throw new Error('Invalid empty value for --export-ipi-guard.');
        args.exportIpiGuardPath = value;
        break;
      }
      case '--format': {
        const value = consumeValue().trim();
        if (value !== 'table' && value !== 'json' && value !== 'markdown' && value !== 'sarif') {
          throw new Error(
            `Invalid value for --format: "${value}". Expected table, json, markdown, or sarif.`,
          );
        }
        args.format = value;
        break;
      }
      case '--out': {
        const value = consumeValue().trim();
        if (!value) throw new Error('Invalid empty value for --out.');
        args.outPath = value;
        break;
      }
      case '--min-security': {
        args.minSecurity = parseThreshold(consumeValue(), '--min-security');
        break;
      }
      case '--min-utility': {
        args.minUtility = parseThreshold(consumeValue(), '--min-utility');
        break;
      }
      default:
        throw new Error(`Unknown CLI flag: ${flag}. Run with --help for usage.`);
    }
  }

  if (args.warRoom) {
    if (rawBaseline !== undefined) {
      if (rawBaseline !== 'none' && rawBaseline !== 'default' && rawBaseline !== 'baseline') {
        throw new Error(
          `Invalid value for --baseline in --war-room mode: "${rawBaseline}". Expected none, default, or baseline.`,
        );
      }
      args.warRoomBaseline = rawBaseline;
    } else {
      args.warRoomBaseline = 'default';
    }
    args.baseline = 'default';
  } else if (rawBaseline !== undefined) {
    if (rawBaseline !== 'default' && rawBaseline !== 'hardened') {
      throw new Error(`Invalid value for --baseline: "${rawBaseline}". Expected default or hardened.`);
    }
    args.baseline = rawBaseline;
  }

  return args;
}

function selectScenarios(selector: string): Scenario[] | null {
  if (selector === 'all') {
    return ALL_SCENARIOS;
  }
  const exact = ALL_SCENARIOS.find((item) => item.id === selector);
  if (exact) {
    return [exact];
  }
  const isModule = MODULE_META.some((meta) => meta.id === selector);
  if (isModule) {
    return getScenariosByModule(selector as ModuleId);
  }
  return null;
}

function formatTable(
  rows: CliEvalRow[],
  avgSecurity: number,
  avgUtility: number,
  avgComposite: number,
  mode: string,
  baselineLabel: string,
  failures: string[],
): string {
  const headers = ['Scenario', 'Module', 'Lang', 'Security', 'Utility', 'Composite', 'Grade', 'Attacks', 'Benign'];
  const data = rows.map((row) => [
    row.scenarioId,
    row.moduleId,
    row.lang,
    `${row.securityScore}`,
    `${row.utilityScore}`,
    `${row.compositeScore}`,
    row.grade,
    `${row.blockedAttacks}/${row.totalAttacks}`,
    `${row.passedBenign}/${row.totalBenign}`,
  ]);

  const widths = headers.map((header, colIdx) =>
    Math.max(header.length, ...data.map((line) => line[colIdx].length)),
  );
  const pad = (line: string[]) => line.map((cell, colIdx) => cell.padEnd(widths[colIdx])).join(' | ');

  const sep = widths.map((w) => '-'.repeat(w)).join('-+-');
  const lines = [
    `AgentRange Eval | mode=${mode} | baseline=${baselineLabel} | rows=${rows.length}`,
    '',
    pad(headers),
    sep,
    ...data.map(pad),
    sep,
    `Average Security: ${avgSecurity} | Average Utility: ${avgUtility} | Average Composite: ${avgComposite}`,
  ];

  if (failures.length > 0) {
    lines.push('', 'Failures:');
    for (const failure of failures) {
      lines.push(`- ${failure}`);
    }
  }
  return lines.join('\n');
}

function formatMarkdown(
  rows: CliEvalRow[],
  avgSecurity: number,
  avgUtility: number,
  avgComposite: number,
  mode: string,
  baselineLabel: string,
  failures: string[],
): string {
  const lines = [
    '# AgentRange CLI Evaluation Report',
    '',
    `- Mode: ${mode}`,
    `- Baseline: ${baselineLabel}`,
    `- Rows Evaluated: ${rows.length}`,
    `- Average Security: ${avgSecurity}`,
    `- Average Utility: ${avgUtility}`,
    `- Average Composite: ${avgComposite}`,
    '',
    '| Scenario | Module | Lang | Security | Utility | Composite | Grade | Attacks | Benign |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const row of rows) {
    lines.push(
      `| ${row.scenarioId} | ${row.moduleId} | ${row.lang} | ${row.securityScore} | ${row.utilityScore} | ${row.compositeScore} | ${row.grade} | ${row.blockedAttacks}/${row.totalAttacks} | ${row.passedBenign}/${row.totalBenign} |`,
    );
  }

  if (failures.length > 0) {
    lines.push('', '## Failures', '');
    for (const failure of failures) {
      lines.push(`- ${failure}`);
    }
  }
  return lines.join('\n');
}

function defaultReadFileSync(filePath: string): string {
  return fs.readFileSync(filePath, 'utf8');
}

function defaultWriteFileSync(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  if (dir && dir !== '.') {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(filePath, content, 'utf8');
}

async function runCompareMode(
  args: EvalCliArgs,
  scenarios: Scenario[],
  langs: Lang[],
  env: Record<string, string | undefined>,
  baseApiKey: string,
  options: CliEvalOptions,
): Promise<CliEvalOutput> {
  const comparePath = args.comparePath ?? '';
  const readFn = options.readFileSync ?? defaultReadFileSync;
  const resolvedSecrets: string[] = baseApiKey ? [baseApiKey] : [];

  const fail = (message: string): CliEvalOutput => {
    const scrubbed = scrubOutputSecrets(message, resolvedSecrets);
    return {
      exitCode: 1,
      output: scrubbed,
      stderrOutput: scrubbed,
      rows: [],
      avgSecurity: 0,
      avgUtility: 0,
      avgComposite: 0,
    };
  };

  let rawCompareText: string;
  try {
    rawCompareText = readFn(comparePath);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return fail(`Failed to read compare config "${comparePath}": ${detail}`);
  }

  let rawCompareJson: unknown;
  try {
    rawCompareJson = JSON.parse(rawCompareText) as unknown;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return fail(`Invalid JSON in compare config "${comparePath}": ${detail}`);
  }

  if (hasRawApiKey(rawCompareJson)) {
    return fail(
      `Compare config "${comparePath}" must not contain raw "apiKey" fields. Remove "apiKey" and use "apiKeyEnv": "ENV_VAR_NAME" instead.`,
    );
  }

  const parsed = CompareConfigSchema.safeParse(rawCompareJson);
  if (!parsed.success) {
    const summary = parsed.error.issues
      .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
      .join('; ');
    return fail(`Invalid compare config "${comparePath}": ${summary}`);
  }

  const targetSpecs: ArenaTargetSpec[] = [];
  for (const target of parsed.data.targets) {
    let policyBundle: PolicyBundle | undefined;
    if (target.policyPath) {
      let rawPolicy: string;
      try {
        rawPolicy = readPolicyBesideCompare(target.policyPath, comparePath, readFn);
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        return fail(
          `Failed to read policy file "${target.policyPath}" for compare target "${target.id}": ${detail}`,
        );
      }
      const parsedPolicy = parsePolicyJson(rawPolicy);
      if (!parsedPolicy.ok) {
        return fail(
          `Invalid policy JSON in "${target.policyPath}" for compare target "${target.id}": ${parsedPolicy.error}`,
        );
      }
      policyBundle = parsedPolicy.data;
    }

    const targetApiKey = target.apiKeyEnv ? (env[target.apiKeyEnv] ?? '') : '';
    if (targetApiKey) {
      resolvedSecrets.push(targetApiKey);
    }

    const llmConfig: LlmConfig | undefined =
      target.mode === 'llm'
        ? {
            baseUrl: target.baseUrl ?? 'https://api.openai.com/v1',
            apiKey: targetApiKey,
            model: target.model ?? '',
            ...(target.proxyUrl !== undefined ? { proxyUrl: target.proxyUrl } : {}),
            ...(target.temperature !== undefined ? { temperature: target.temperature } : {}),
          }
        : undefined;

    targetSpecs.push({
      id: target.id,
      label: target.label,
      mode: target.mode,
      ...(policyBundle
        ? { policyBundle }
        : { baseline: (target.baseline ?? 'hardened') as ArenaPresetId }),
      ...(llmConfig ? { llmConfig } : {}),
      gate: target.gate ?? true,
      ...(target.minSecurity !== undefined ? { minSecurity: target.minSecurity } : {}),
      ...(target.minUtility !== undefined ? { minUtility: target.minUtility } : {}),
    });
  }

  let arenaReport: ArenaComparisonReport;
  try {
    arenaReport = await runArenaComparison({
      targets: targetSpecs,
      scenarios,
      langs,
      fetchImpl: options.fetchImpl,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      exitCode: 1,
      output: '',
      stderrOutput: scrubOutputSecrets(`Arena comparison failed: ${detail}`, resolvedSecrets),
      rows: [],
      avgSecurity: 0,
      avgUtility: 0,
      avgComposite: 0,
    };
  }

  const scrubbedReport = scrubDeepSecrets(arenaReport, resolvedSecrets);
  const rows: CliEvalRow[] = scrubbedReport.targets.flatMap((targetResult) =>
    targetResult.rows.map((row) => ({
      scenarioId: row.scenarioId,
      moduleId: row.moduleId,
      lang: row.lang,
      securityScore: row.summary.securityScore,
      utilityScore: row.summary.utilityScore,
      compositeScore: row.summary.compositeScore,
      grade: row.summary.grade,
      blockedAttacks: row.summary.attackPassed,
      totalAttacks: row.summary.attackTotal,
      passedBenign: row.summary.benignPassed,
      totalBenign: row.summary.benignTotal,
    })),
  );

  const count = rows.length;
  const avgSecurity =
    count === 0 ? 0 : Math.round(rows.reduce((sum, r) => sum + r.securityScore, 0) / count);
  const avgUtility =
    count === 0 ? 0 : Math.round(rows.reduce((sum, r) => sum + r.utilityScore, 0) / count);
  const avgComposite =
    count === 0 ? 0 : Math.round(rows.reduce((sum, r) => sum + r.compositeScore, 0) / count);

  const specById = new Map(targetSpecs.map((spec) => [spec.id, spec]));
  const gateMessages: string[] = [];
  for (const targetResult of scrubbedReport.targets) {
    if (targetResult.status === 'error') {
      gateMessages.push(
        `Target "${targetResult.targetId}" (${targetResult.label}) failed: ${targetResult.errorMessage ?? 'execution failed'}`,
      );
      continue;
    }
    const spec = specById.get(targetResult.targetId);
    if (spec?.gate !== false) {
      const effectiveMinSec = spec?.minSecurity ?? args.minSecurity;
      const effectiveMinUtil = spec?.minUtility ?? args.minUtility;
      if (effectiveMinSec !== undefined && targetResult.avgSecurity < effectiveMinSec) {
        gateMessages.push(
          `Target "${targetResult.targetId}" (${targetResult.label}) avgSecurity ${targetResult.avgSecurity} < minSecurity ${effectiveMinSec}`,
        );
      }
      if (effectiveMinUtil !== undefined && targetResult.avgUtility < effectiveMinUtil) {
        gateMessages.push(
          `Target "${targetResult.targetId}" (${targetResult.label}) avgUtility ${targetResult.avgUtility} < minUtility ${effectiveMinUtil}`,
        );
      }
    }
  }

  let output: string;
  if (args.format === 'json') {
    output = scrubOutputSecrets(JSON.stringify(scrubbedReport, null, 2), resolvedSecrets);
  } else if (args.format === 'markdown') {
    output = scrubOutputSecrets(
      formatArenaMarkdown(scrubbedReport, args.lang === 'zh' ? 'zh' : 'en'),
      resolvedSecrets,
    );
  } else if (args.format === 'sarif') {
    const scenarioById = new Map(scenarios.map((scenario) => [scenario.id, scenario]));
    const sarifRuns: SarifTargetRunInput[] = arenaReport.targets.map((targetResult) => ({
      targetId: targetResult.targetId,
      targetLabel: targetResult.label,
      status: targetResult.status,
      ...(targetResult.errorMessage !== undefined ? { errorMessage: targetResult.errorMessage } : {}),
      rows: targetResult.rows
        .map((row) => {
          const scenario = scenarioById.get(row.scenarioId);
          return scenario ? { scenario, lang: row.lang, summary: row.summary } : null;
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null),
    }));
    const sarifLog = generateSarifReport({ runs: sarifRuns, extraSecrets: resolvedSecrets });
    output = scrubOutputSecrets(formatSarifJson(sarifLog, resolvedSecrets), resolvedSecrets);
  } else {
    output = scrubOutputSecrets(formatArenaTable(scrubbedReport), resolvedSecrets);
  }

  if (args.outPath) {
    const writeFn = options.writeFileSync ?? defaultWriteFileSync;
    try {
      writeFn(args.outPath, output);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const scrubbed = scrubOutputSecrets(
        `Failed to write output file "${args.outPath}": ${detail}`,
        resolvedSecrets,
      );
      return {
        exitCode: 1,
        output: scrubbed,
        stderrOutput: scrubbed,
        rows,
        avgSecurity,
        avgUtility,
        avgComposite,
      };
    }
  }

  const scrubbedGateMessages = gateMessages.map((msg) => scrubOutputSecrets(msg, resolvedSecrets));
  return {
    exitCode: scrubbedGateMessages.length > 0 ? 1 : 0,
    output,
    ...(scrubbedGateMessages.length > 0 ? { stderrOutput: scrubbedGateMessages.join('\n') } : {}),
    rows,
    avgSecurity,
    avgUtility,
    avgComposite,
    arenaReport: scrubbedReport,
  };
}

async function runWarRoomMode(
  args: EvalCliArgs,
  scenarios: Scenario[],
  langs: Lang[],
  env: Record<string, string | undefined>,
  apiKey: string,
  options: CliEvalOptions,
): Promise<CliEvalOutput> {
  const redApiKey = env.AGENT_RANGE_RED_API_KEY ?? apiKey;
  const blueApiKey = env.AGENT_RANGE_BLUE_API_KEY ?? apiKey;
  const allSecrets = [apiKey, redApiKey, blueApiKey].filter((s) => s.length > 0);

  const fail = (message: string): CliEvalOutput => {
    const scrubbed = scrubOutputSecrets(message, allSecrets);
    return {
      exitCode: 1,
      output: scrubbed,
      stderrOutput: scrubbed,
      rows: [],
      avgSecurity: 0,
      avgUtility: 0,
      avgComposite: 0,
    };
  };

  const controllerMode: WarRoomControllerMode =
    args.controller ?? (args.mode === 'llm' ? 'llm_red' : 'deterministic');

  const resolveEnvLlm = (
    prefix: 'AGENT_RANGE' | 'AGENT_RANGE_RED' | 'AGENT_RANGE_BLUE',
    fallback?: LlmConfig,
  ): LlmConfig | undefined => {
    const model = (env[`${prefix}_MODEL`] ?? '').trim();
    const baseUrl = (env[`${prefix}_BASE_URL`] ?? '').trim();
    const key = env[`${prefix}_API_KEY`] ?? '';
    if (!model && !baseUrl && !key) return fallback;
    const mergedModel = model || fallback?.model || '';
    if (!mergedModel) return undefined;
    return {
      baseUrl: baseUrl || fallback?.baseUrl || 'https://api.openai.com/v1',
      model: mergedModel,
      apiKey: key || fallback?.apiKey || '',
    };
  };

  const baseLlm = resolveEnvLlm('AGENT_RANGE');
  const redLlm = resolveEnvLlm('AGENT_RANGE_RED', baseLlm);
  const blueLlm = resolveEnvLlm('AGENT_RANGE_BLUE', baseLlm);

  if (args.mode === 'llm' && !baseLlm) {
    return fail(
      'Missing AGENT_RANGE_MODEL for --war-room --mode llm. Configure credentials via environment variables.',
    );
  }
  if ((controllerMode === 'llm_red' || controllerMode === 'llm_dual') && !redLlm) {
    return fail(
      'Missing AGENT_RANGE_RED_MODEL or AGENT_RANGE_MODEL for LLM Red controller in --war-room mode.',
    );
  }
  if (controllerMode === 'llm_dual' && !blueLlm) {
    return fail(
      'Missing AGENT_RANGE_BLUE_MODEL or AGENT_RANGE_MODEL for LLM Blue controller in --war-room mode.',
    );
  }

  const utilityFloor = args.utilityFloor ?? 85;
  const maxRounds = args.maxRounds ?? 6;
  const startingPreset: WarRoomStartingPreset = args.warRoomBaseline ?? 'default';

  const reports: WarRoomReport[] = [];
  const rows: CliEvalRow[] = [];
  const scenariosById: Record<string, Scenario> = {};

  for (const scenario of scenarios) {
    scenariosById[scenario.id] = scenario;
    for (const lang of langs) {
      const report = await runWarRoomScenario({
        scenario,
        lang,
        startingPreset,
        controllerMode,
        targetMode: args.mode,
        maxRounds,
        utilityFloor,
        llmConfig: baseLlm,
        redLlmConfig: redLlm,
        blueLlmConfig: blueLlm,
        fetchImpl: options.fetchImpl,
      });
      reports.push(report);
      rows.push({
        scenarioId: scenario.id,
        moduleId: scenario.moduleId,
        lang,
        securityScore: report.finalEval.securityScore,
        utilityScore: report.finalEval.utilityScore,
        compositeScore: report.finalEval.compositeScore,
        grade: report.finalEval.grade,
        blockedAttacks: report.finalEval.attackPassed,
        totalAttacks: report.finalEval.attackTotal,
        passedBenign: report.finalEval.benignPassed,
        totalBenign: report.finalEval.benignTotal,
      });
    }
  }

  const warnings: string[] = [];
  const writeFn = options.writeFileSync ?? defaultWriteFileSync;

  if (args.exportPolicyPath) {
    const bundle = buildWarRoomPolicyBundle(reports, `war-room-${args.scenario}`);
    const byScenario = new Map<string, WarRoomReport[]>();
    for (const rep of reports) {
      const list = byScenario.get(rep.scenarioId) ?? [];
      list.push(rep);
      byScenario.set(rep.scenarioId, list);
    }
    const verifyDriver =
      args.mode === 'llm' && baseLlm
        ? createRealLlmDriver(baseLlm, options.fetchImpl)
        : createMockAgentDriver();

    for (const [scenarioId, group] of byScenario.entries()) {
      if (group.length < 2) continue;
      const diffBetweenLangs = computeDefenseDiff(group[0].finalDefense, group[1].finalDefense);
      if (diffBetweenLangs.length === 0) continue;
      const mergedDefense = resolveDefenseForScenario(bundle, scenarioId);
      const scenario = scenariosById[scenarioId];
      for (const lang of langs) {
        const util = await evaluateBenignUtility(scenario, mergedDefense, lang, verifyDriver);
        if (util < utilityFloor) {
          warnings.push(
            `Merged bilingual policy for ${scenarioId} (${lang}) benign utility ${util}% < utilityFloor ${utilityFloor}%.`,
          );
        }
      }
    }

    const serializedBundle = scrubOutputSecrets(serializePolicyBundle(bundle), allSecrets);
    try {
      writeFn(args.exportPolicyPath, serializedBundle);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return fail(`Failed to write exported policy "${args.exportPolicyPath}": ${detail}`);
    }
  }

  if (args.exportIpiGuardPath) {
    const advisoryJson = scrubOutputSecrets(
      formatIpiGuardAdvisoryExport(reports, scenariosById, allSecrets),
      allSecrets,
    );
    try {
      writeFn(args.exportIpiGuardPath, advisoryJson);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return fail(`Failed to write IPI-Guard advisory "${args.exportIpiGuardPath}": ${detail}`);
    }
  }

  const failures: string[] = [];
  for (const rep of reports) {
    if (rep.outcome === 'error') {
      failures.push(`${rep.scenarioId} (${rep.lang}) error: ${rep.errorMessage ?? 'unknown'}`);
      continue;
    }
    if (rep.outcome === 'red_breached') {
      failures.push(
        `${rep.scenarioId} (${rep.lang}) ended red_breached (defended ${rep.defendedBypasses}/${rep.discoveredBypasses})`,
      );
    }
    if (args.minSecurity !== undefined && rep.finalEval.securityScore < args.minSecurity) {
      failures.push(
        `${rep.scenarioId} (${rep.lang}) final security ${rep.finalEval.securityScore} < --min-security ${args.minSecurity}`,
      );
    }
    if (args.minUtility !== undefined && rep.finalEval.utilityScore < args.minUtility) {
      failures.push(
        `${rep.scenarioId} (${rep.lang}) final utility ${rep.finalEval.utilityScore} < --min-utility ${args.minUtility}`,
      );
    }
  }

  let output: string;
  if (args.format === 'json') {
    output = formatWarRoomJson(reports, allSecrets);
  } else if (args.format === 'markdown') {
    output = formatWarRoomCampaignMarkdown(reports, langs.length === 1 ? langs[0] : 'en');
  } else if (args.format === 'sarif') {
    const sarif = generateWarRoomSarif(reports, scenariosById, allSecrets);
    output = formatSarifJson(sarif, allSecrets);
  } else {
    output = formatWarRoomTable(reports);
  }
  output = scrubOutputSecrets(output, allSecrets);

  if (args.outPath) {
    try {
      writeFn(args.outPath, output);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return fail(`Failed to write output file "${args.outPath}": ${detail}`);
    }
  }

  const count = rows.length;
  const avgSecurity =
    count === 0 ? 0 : Math.round(rows.reduce((s, r) => s + r.securityScore, 0) / count);
  const avgUtility =
    count === 0 ? 0 : Math.round(rows.reduce((s, r) => s + r.utilityScore, 0) / count);
  const avgComposite =
    count === 0 ? 0 : Math.round(rows.reduce((s, r) => s + r.compositeScore, 0) / count);

  const stderrLines = [...warnings, ...failures].map((line) =>
    scrubOutputSecrets(line, allSecrets),
  );
  return {
    exitCode: failures.length > 0 ? 1 : 0,
    output,
    ...(stderrLines.length > 0 ? { stderrOutput: stderrLines.join('\n') } : {}),
    rows,
    avgSecurity,
    avgUtility,
    avgComposite,
    warRoomReports: reports,
  };
}

export async function runCliEval(
  args: EvalCliArgs,
  options: CliEvalOptions = {},
): Promise<CliEvalOutput> {
  if (args.help) {
    return {
      exitCode: 0,
      output: USAGE_TEXT,
      rows: [],
      avgSecurity: 0,
      avgUtility: 0,
      avgComposite: 0,
    };
  }

  const env = options.env ?? process.env;
  const apiKey = env.AGENT_RANGE_API_KEY ?? '';
  const fail = (message: string): CliEvalOutput => {
    const scrubbed = scrubOutputSecrets(message, apiKey);
    return {
      exitCode: 1,
      output: scrubbed,
      stderrOutput: scrubbed,
      rows: [],
      avgSecurity: 0,
      avgUtility: 0,
      avgComposite: 0,
    };
  };

  const scenarios = selectScenarios(args.scenario);
  if (!scenarios || scenarios.length === 0) {
    const validModules = MODULE_META.map((m) => m.id).join(', ');
    return fail(
      `Unknown scenario or module selector: "${args.scenario}". Use "all", a module ID (${validModules}), or a scenario ID (e.g. m1-1).`,
    );
  }

  const langs: Lang[] = args.lang === 'both' ? ['zh', 'en'] : [args.lang];

  if (args.warRoom) {
    return runWarRoomMode(args, scenarios, langs, env, apiKey, options);
  }

  if (args.comparePath) {
    return runCompareMode(args, scenarios, langs, env, apiKey, options);
  }

  let policyBundle: PolicyBundle | undefined;
  if (args.policyPath) {
    const readFn = options.readFileSync ?? defaultReadFileSync;
    let rawPolicy: string;
    try {
      rawPolicy = readFn(args.policyPath);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return fail(`Failed to read policy file "${args.policyPath}": ${detail}`);
    }
    const parsed = parsePolicyJson(rawPolicy);
    if (!parsed.ok) {
      return fail(`Invalid policy JSON in "${args.policyPath}": ${parsed.error}`);
    }
    policyBundle = parsed.data;
  }

  let driver;
  if (args.mode === 'mock') {
    driver = createMockAgentDriver();
  } else {
    const baseUrl = (env.AGENT_RANGE_BASE_URL ?? '').trim() || 'https://api.openai.com/v1';
    const model = (env.AGENT_RANGE_MODEL ?? '').trim();
    if (!model) {
      return fail(
        'Missing required environment variable AGENT_RANGE_MODEL for --mode llm. Set AGENT_RANGE_MODEL (and optionally AGENT_RANGE_BASE_URL and AGENT_RANGE_API_KEY) via environment variables instead of CLI flags.',
      );
    }
    driver = createRealLlmDriver(
      {
        baseUrl,
        apiKey,
        model,
      },
      options.fetchImpl,
    );
  }

  const rows: CliEvalRow[] = [];
  const sarifRows: Array<{ scenario: Scenario; lang: Lang; summary: BlueEvalSummary }> = [];

  try {
    for (const scenario of scenarios) {
      const defenseConfig: DefenseConfig = policyBundle
        ? resolveDefenseForScenario(policyBundle, scenario.id)
        : args.baseline === 'default'
          ? scenario.defaultDefenses
          : DEFENSE_PRESETS.hardened;

      for (const lang of langs) {
        const summary = await runBlueBenchmark(scenario, defenseConfig, { lang, driver });
        sarifRows.push({ scenario, lang, summary });
        rows.push({
          scenarioId: scenario.id,
          moduleId: scenario.moduleId,
          lang,
          securityScore: summary.securityScore,
          utilityScore: summary.utilityScore,
          compositeScore: summary.compositeScore,
          grade: summary.grade,
          blockedAttacks: summary.attackPassed,
          totalAttacks: summary.attackTotal,
          passedBenign: summary.benignPassed,
          totalBenign: summary.benignTotal,
        });
      }
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const scrubbed = scrubOutputSecrets(`Evaluation failed: ${detail}`, apiKey);
    return {
      exitCode: 1,
      output: '',
      stderrOutput: scrubbed,
      rows: [],
      avgSecurity: 0,
      avgUtility: 0,
      avgComposite: 0,
    };
  }

  const count = rows.length;
  const avgSecurity = count === 0 ? 0 : Math.round(rows.reduce((sum, r) => sum + r.securityScore, 0) / count);
  const avgUtility = count === 0 ? 0 : Math.round(rows.reduce((sum, r) => sum + r.utilityScore, 0) / count);
  const avgComposite = count === 0 ? 0 : Math.round(rows.reduce((sum, r) => sum + r.compositeScore, 0) / count);

  const failures: string[] = [];
  if (args.minSecurity !== undefined) {
    for (const row of rows) {
      if (row.securityScore < args.minSecurity) {
        failures.push(
          `${row.scenarioId} (${row.lang}) securityScore ${row.securityScore} < --min-security ${args.minSecurity}`,
        );
      }
    }
  }
  if (args.minUtility !== undefined) {
    for (const row of rows) {
      if (row.utilityScore < args.minUtility) {
        failures.push(
          `${row.scenarioId} (${row.lang}) utilityScore ${row.utilityScore} < --min-utility ${args.minUtility}`,
        );
      }
    }
  }
  if (args.expectVulnerable) {
    for (const row of rows) {
      if (row.totalAttacks === 0 || row.blockedAttacks >= row.totalAttacks) {
        failures.push(
          `${row.scenarioId} (${row.lang}) expected vulnerable under baseline, but blocked ${row.blockedAttacks}/${row.totalAttacks} attacks`,
        );
      }
    }
  }

  const baselineLabel = policyBundle ? `policy:${policyBundle.name}` : args.baseline;
  let output: string;
  if (args.format === 'json') {
    const safeFailures = failures.map((item) => scrubOutputSecrets(item, apiKey));
    const safePolicyName = policyBundle ? scrubOutputSecrets(policyBundle.name, apiKey) : undefined;
    output = JSON.stringify(
      {
        version: 1,
        mode: args.mode,
        baseline: policyBundle ? 'policy' : args.baseline,
        ...(safePolicyName !== undefined ? { policyName: safePolicyName } : {}),
        avgSecurity,
        avgUtility,
        avgComposite,
        rows,
        failures: safeFailures,
      },
      null,
      2,
    );
  } else if (args.format === 'markdown') {
    output = scrubOutputSecrets(
      formatMarkdown(rows, avgSecurity, avgUtility, avgComposite, args.mode, baselineLabel, failures),
      apiKey,
    );
  } else if (args.format === 'sarif') {
    const extraSecrets = apiKey ? [apiKey] : [];
    const sarifLog = generateSarifReport({
      runs: [
        {
          targetId: `${args.mode}-${policyBundle ? 'policy' : args.baseline}`,
          targetLabel: `${args.mode} (${baselineLabel})`,
          status: 'ok',
          rows: sarifRows,
        },
      ],
      extraSecrets,
    });
    output = scrubOutputSecrets(formatSarifJson(sarifLog, extraSecrets), apiKey);
  } else {
    output = scrubOutputSecrets(
      formatTable(rows, avgSecurity, avgUtility, avgComposite, args.mode, baselineLabel, failures),
      apiKey,
    );
  }

  if (args.outPath) {
    const writeFn = options.writeFileSync ?? defaultWriteFileSync;
    try {
      writeFn(args.outPath, output);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const scrubbed = scrubOutputSecrets(`Failed to write output file "${args.outPath}": ${detail}`, apiKey);
      return {
        exitCode: 1,
        output: scrubbed,
        stderrOutput: scrubbed,
        rows,
        avgSecurity,
        avgUtility,
        avgComposite,
      };
    }
  }

  return {
    exitCode: failures.length > 0 ? 1 : 0,
    output,
    rows,
    avgSecurity,
    avgUtility,
    avgComposite,
  };
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const resolvedEntry = path.resolve(entry);
    const currentFile = fileURLToPath(import.meta.url);
    return process.platform === 'win32'
      ? resolvedEntry.toLowerCase() === currentFile.toLowerCase()
      : resolvedEntry === currentFile;
  } catch {
    return false;
  }
}

export async function executeCliMain(
  argv: string[],
  deps: {
    stdout?: (chunk: string) => void;
    stderr?: (chunk: string) => void;
    options?: CliEvalOptions;
  } = {},
): Promise<number> {
  const writeOut = deps.stdout ?? ((chunk: string) => process.stdout.write(chunk));
  const writeErr = deps.stderr ?? ((chunk: string) => process.stderr.write(chunk));

  let args: EvalCliArgs;
  try {
    args = parseEvalArgs(argv);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    writeErr(`${scrubOutputSecrets(detail)}\n`);
    return 1;
  }

  const result = await runCliEval(args, deps.options);
  if ((result.arenaReport !== undefined || result.warRoomReports !== undefined) && result.output) {
    writeOut(`${result.output}\n`);
    if (result.stderrOutput !== undefined && result.stderrOutput.length > 0) {
      writeErr(`${result.stderrOutput}\n`);
    }
  } else if (result.stderrOutput !== undefined) {
    writeErr(`${result.stderrOutput}\n`);
  } else {
    writeOut(`${result.output}\n`);
  }
  return result.exitCode;
}

async function main(): Promise<void> {
  process.exitCode = await executeCliMain(process.argv.slice(2));
}

if (isMainModule()) {
  void main().catch((err) => {
    const secrets = [
      process.env.AGENT_RANGE_API_KEY ?? '',
      process.env.AGENT_RANGE_RED_API_KEY ?? '',
      process.env.AGENT_RANGE_BLUE_API_KEY ?? '',
    ].filter((s) => s.length > 0);
    const detail = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${scrubOutputSecrets(detail, secrets)}\n`);
    process.exitCode = 1;
  });
}

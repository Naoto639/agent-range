import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFENSE_PRESETS, resolveDefenseForScenario } from '../engine/defenses/presets';
import { createMockAgentDriver } from '../engine/drivers/MockAgentDriver';
import { createRealLlmDriver } from '../engine/drivers/RealLlmDriver';
import { runBlueBenchmark } from '../engine/evaluator/blueRunner';
import { parsePolicyJson } from '../engine/reports/policyCodec';
import { redactSecretsFromText } from '../engine/reports/reportGenerator';
import { ALL_SCENARIOS, getScenariosByModule, MODULE_META } from '../engine/scenarios/index';
import type { DefenseConfig, DefenseGrade, Lang, ModuleId, PolicyBundle, Scenario } from '../engine/types';

export interface EvalCliArgs {
  scenario: string;
  mode: 'mock' | 'llm';
  lang: 'zh' | 'en' | 'both';
  baseline: 'default' | 'hardened';
  policyPath?: string;
  format: 'table' | 'json' | 'markdown';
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
  '  --baseline <default|hardened>  Built-in defense baseline, ignored when --policy is set (default: hardened)',
  '  --policy <path.json>           Path to a PolicyBundle or DefenseConfig JSON file',
  '  --format <table|json|markdown> Output format (default: table)',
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

function scrubOutputSecrets(text: string, apiKey?: string): string {
  let out = text;
  if (apiKey) {
    const trimmed = apiKey.trim();
    if (apiKey.length >= MIN_LITERAL_SECRET_LENGTH) {
      out = out.split(apiKey).join('[REDACTED_SECRET]');
    }
    if (trimmed.length >= MIN_LITERAL_SECRET_LENGTH && trimmed !== apiKey) {
      out = out.split(trimmed).join('[REDACTED_SECRET]');
    }
  }
  return redactSecretsFromText(out);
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
      case '--baseline': {
        const value = consumeValue().trim();
        if (value !== 'default' && value !== 'hardened') {
          throw new Error(`Invalid value for --baseline: "${value}". Expected default or hardened.`);
        }
        args.baseline = value;
        break;
      }
      case '--policy': {
        const value = consumeValue().trim();
        if (!value) throw new Error('Invalid empty value for --policy.');
        args.policyPath = value;
        break;
      }
      case '--format': {
        const value = consumeValue().trim();
        if (value !== 'table' && value !== 'json' && value !== 'markdown') {
          throw new Error(`Invalid value for --format: "${value}". Expected table, json, or markdown.`);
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

  const langs: Lang[] = args.lang === 'both' ? ['zh', 'en'] : [args.lang];
  const rows: CliEvalRow[] = [];

  try {
    for (const scenario of scenarios) {
      const defenseConfig: DefenseConfig = policyBundle
        ? resolveDefenseForScenario(policyBundle, scenario.id)
        : args.baseline === 'default'
          ? scenario.defaultDefenses
          : DEFENSE_PRESETS.hardened;

      for (const lang of langs) {
        const summary = await runBlueBenchmark(scenario, defenseConfig, { lang, driver });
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
  if (result.stderrOutput !== undefined) {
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
    const apiKey = process.env.AGENT_RANGE_API_KEY ?? '';
    const detail = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${scrubOutputSecrets(detail, apiKey)}\n`);
    process.exitCode = 1;
  });
}

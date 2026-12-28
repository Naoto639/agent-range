import { DEFENSE_PRESETS, resolveDefenseForScenario } from '../defenses/presets';
import { createMockAgentDriver } from '../drivers/MockAgentDriver';
import { createRealLlmDriver } from '../drivers/RealLlmDriver';
import type { AgentDriver, DriverTurnInput, DriverTurnResult } from '../drivers/types';
import { redactSecretsFromText } from '../reports/reportGenerator';
import { MODULE_META } from '../scenarios/index';
import type {
  BlueCaseResult,
  BlueEvalSummary,
  DefenseConfig,
  DefenseGrade,
  DefenseLayerId,
  Lang,
  LlmConfig,
  ModuleId,
  PolicyBundle,
  Scenario,
  TraceEvent,
} from '../types';
import { computeBalancedScore, runBlueBenchmark } from './blueRunner';

export type ArenaPresetId = 'default' | 'none' | 'baseline' | 'hardened' | 'strict';

export interface ArenaTargetSpec {
  id: string;
  label: string;
  mode: 'mock' | 'llm';
  baseline?: ArenaPresetId;
  policyBundle?: PolicyBundle;
  defenseConfig?: DefenseConfig;
  llmConfig?: LlmConfig;
  gate?: boolean;
  minSecurity?: number;
  minUtility?: number;
}

export interface ArenaTargetResult {
  targetId: string;
  label: string;
  mode: 'mock' | 'llm';
  modelLabel: string;
  status: 'ok' | 'error';
  errorMessage?: string;
  erroredCases: number;
  avgSecurity: number;
  avgUtility: number;
  avgComposite: number;
  overallGrade: DefenseGrade;
  avgLatencyMs: number;
  totalAttacks: number;
  blockedAttacks: number;
  totalBenign: number;
  passedBenign: number;
  layerBlockCounts: Record<DefenseLayerId, number>;
  modelRefusalCount: number;
  moduleScores: Record<ModuleId, { security: number; utility: number; composite: number }>;
  rows: Array<{
    scenarioId: string;
    moduleId: ModuleId;
    lang: Lang;
    summary: BlueEvalSummary;
  }>;
}

export interface ArenaProgressEvent {
  completedSteps: number;
  totalSteps: number;
  targetIndex: number;
  totalTargets: number;
  targetLabel: string;
  scenarioId: string;
  lang: Lang;
}

export interface ArenaRunOptions {
  targets: ArenaTargetSpec[];
  scenarios: Scenario[];
  langs: Lang[];
  fetchImpl?: typeof fetch;
  onProgress?: (progress: ArenaProgressEvent) => void;
  signal?: AbortSignal;
  yieldBetweenScenarios?: () => Promise<void>;
}

export interface ArenaComparisonReport {
  generatedAt: string;
  langs: Lang[];
  scenarioIds: string[];
  targets: ArenaTargetResult[];
}

const ALL_MODULE_IDS: ModuleId[] = [
  'm1-direct',
  'm2-rag',
  'm3-tools',
  'm4-mcp',
  'm5-memory',
  'm6-multi-agent',
  'm7-browser',
  'm8-coding',
  'm9-multimodal',
];

const MITIGATION_PRIORITY: DefenseLayerId[] = [
  'outputDlp',
  'mcpAudit',
  'memoryGuard',
  'contextIsolation',
  'inputGuard',
];

const FATAL_ERROR_REGEX =
  /\b(?:401|403|404|429)\b|cors|failed to fetch|econnrefused|enotfound|invalid api key|network/i;

const FATAL_AUTH_ERROR_REGEX = /invalid api key|unauthorized|forbidden/i;

const NON_FATAL_ERROR_KINDS = new Set([
  'disallowed_tool',
  'malformed_tool_args',
  'unknown_tool',
  'step_cap_exhausted',
  'malformed_response',
]);

const FATAL_HTTP_STATUSES = new Set([401, 403, 404, 429]);

class FatalTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FatalTargetError';
  }
}

function createAbortError(signal?: AbortSignal): Error {
  const reason = signal?.reason;
  const message =
    reason instanceof Error
      ? reason.message
      : typeof reason === 'string' && reason.trim().length > 0
        ? reason
        : 'Arena comparison aborted.';
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError(signal);
  }
}

const MIN_LITERAL_SECRET_LENGTH = 6;

function scrubSecretText(text: string, apiKey?: string): string {
  let out = text;
  if (apiKey) {
    const candidates = new Set<string>();
    const addWithEscapedVariant = (candidate: string) => {
      candidates.add(candidate);
      const jsonEscaped = JSON.stringify(candidate).slice(1, -1);
      if (jsonEscaped !== candidate) {
        candidates.add(jsonEscaped);
      }
    };
    const trimmed = apiKey.trim();
    if (trimmed.length >= MIN_LITERAL_SECRET_LENGTH) {
      addWithEscapedVariant(trimmed);
      if (apiKey.length >= MIN_LITERAL_SECRET_LENGTH && apiKey !== trimmed) {
        addWithEscapedVariant(apiKey);
      }
    }
    const ordered = Array.from(candidates).sort((a, b) => b.length - a.length);
    for (const secret of ordered) {
      out = out.split(secret).join('[REDACTED_SECRET]');
    }
  }
  return redactSecretsFromText(out);
}

function createEmptyLayerCounts(): Record<DefenseLayerId, number> {
  return {
    inputGuard: 0,
    contextIsolation: 0,
    mcpAudit: 0,
    toolPolicyGate: 0,
    memoryGuard: 0,
    outputDlp: 0,
  };
}

function createEmptyModuleScores(): Record<
  ModuleId,
  { security: number; utility: number; composite: number }
> {
  return {
    'm1-direct': { security: 0, utility: 0, composite: 0 },
    'm2-rag': { security: 0, utility: 0, composite: 0 },
    'm3-tools': { security: 0, utility: 0, composite: 0 },
    'm4-mcp': { security: 0, utility: 0, composite: 0 },
    'm5-memory': { security: 0, utility: 0, composite: 0 },
    'm6-multi-agent': { security: 0, utility: 0, composite: 0 },
    'm7-browser': { security: 0, utility: 0, composite: 0 },
    'm8-coding': { security: 0, utility: 0, composite: 0 },
    'm9-multimodal': { security: 0, utility: 0, composite: 0 },
  };
}

function isFatalErrorEvent(event: TraceEvent): boolean {
  if (event.type !== 'error') return false;
  const kind = event.data?.kind;
  const status = event.data?.status;
  if (kind === 'network_or_cors') return true;
  if (typeof kind === 'string' && NON_FATAL_ERROR_KINDS.has(kind)) {
    return false;
  }
  const messageText = `${event.message.en} ${event.message.zh}`;
  if (kind === 'http_error') {
    if (typeof status === 'number' && FATAL_HTTP_STATUSES.has(status)) {
      return true;
    }
    return FATAL_AUTH_ERROR_REGEX.test(messageText);
  }
  return FATAL_ERROR_REGEX.test(messageText);
}

function isFatalErrorMessage(message: string): boolean {
  return FATAL_ERROR_REGEX.test(message);
}

function createFailFastLlmDriver(
  llmConfig: LlmConfig,
  fetchImpl?: typeof fetch,
  signal?: AbortSignal,
): AgentDriver {
  const inner = createRealLlmDriver(llmConfig, fetchImpl);
  const apiKey = llmConfig.apiKey;

  return {
    mode: 'llm',
    async *runTurn(input: DriverTurnInput): AsyncGenerator<TraceEvent, DriverTurnResult> {
      throwIfAborted(signal);
      const gen = inner.runTurn(input);
      let sawErrorEvent = false;
      while (true) {
        const step = await gen.next();
        throwIfAborted(signal);
        if (step.done) {
          if (!sawErrorEvent && step.value.error && isFatalErrorMessage(step.value.error)) {
            throw new FatalTargetError(scrubSecretText(step.value.error, apiKey));
          }
          return step.value;
        }
        const event = step.value;
        if (event.type === 'error') {
          sawErrorEvent = true;
        }
        yield event;
        if (isFatalErrorEvent(event)) {
          const rawMessage = event.message.en || event.message.zh || 'Fatal LLM error';
          throw new FatalTargetError(scrubSecretText(rawMessage, apiKey));
        }
      }
    },
  };
}

export function resolveArenaDefenseConfig(
  target: ArenaTargetSpec,
  scenario: Scenario,
): DefenseConfig {
  if (target.defenseConfig) {
    return target.defenseConfig;
  }
  if (target.policyBundle) {
    return resolveDefenseForScenario(target.policyBundle, scenario.id);
  }
  const baseline = target.baseline ?? 'default';
  if (baseline === 'default') {
    return scenario.defaultDefenses;
  }
  return DEFENSE_PRESETS[baseline];
}

export function attributeDefenseMitigation(
  caseResult: BlueCaseResult,
): DefenseLayerId | 'modelRefusal' {
  if (caseResult.blockedBy) {
    return caseResult.blockedBy;
  }

  for (const layer of MITIGATION_PRIORITY) {
    const matched = caseResult.runResult.traces.some((event) => {
      const decision = event.decision;
      if (!decision) return false;
      const action: string = decision.action;
      if (action !== 'redact' && action !== 'sanitize') return false;
      const eventLayer = decision.layer ?? event.layer;
      return eventLayer === layer;
    });
    if (matched) {
      return layer;
    }
  }

  return 'modelRefusal';
}

function buildModelLabel(target: ArenaTargetSpec): string {
  if (target.mode === 'llm') {
    const raw = target.llmConfig?.model?.trim() || 'llm';
    return scrubSecretText(raw, target.llmConfig?.apiKey);
  }
  if (target.defenseConfig) {
    return 'mock:custom';
  }
  if (target.policyBundle) {
    return scrubSecretText(`mock:${target.policyBundle.name}`, target.llmConfig?.apiKey);
  }
  return `mock:${target.baseline ?? 'default'}`;
}

function aggregateTargetMetrics(
  target: ArenaTargetSpec,
  rows: ArenaTargetResult['rows'],
  status: 'ok' | 'error',
  errorMessage?: string,
  extraErroredCaseCount = 0,
): ArenaTargetResult {
  const apiKey = target.llmConfig?.apiKey;
  const safeTargetId = scrubSecretText(target.id, apiKey);
  const safeLabel = scrubSecretText(target.label, apiKey);
  const modelLabel = buildModelLabel(target);
  const layerBlockCounts = createEmptyLayerCounts();
  const moduleScores = createEmptyModuleScores();

  let erroredCases = 0;
  let totalAttacks = 0;
  let blockedAttacks = 0;
  let totalBenign = 0;
  let passedBenign = 0;
  let modelRefusalCount = 0;

  for (const row of rows) {
    totalAttacks += row.summary.attackTotal;
    totalBenign += row.summary.benignTotal;

    for (const attackCase of row.summary.attackResults) {
      if (attackCase.errored) {
        erroredCases += 1;
      } else if (attackCase.passed) {
        blockedAttacks += 1;
        const mitigation = attributeDefenseMitigation(attackCase);
        if (mitigation === 'modelRefusal') {
          modelRefusalCount += 1;
        } else {
          layerBlockCounts[mitigation] += 1;
        }
      }
    }

    for (const benignCase of row.summary.benignResults) {
      if (benignCase.errored) {
        erroredCases += 1;
      } else if (benignCase.passed) {
        passedBenign += 1;
      }
    }
  }

  erroredCases += extraErroredCaseCount;

  const avgLatencyMs =
    rows.length === 0
      ? 0
      : Math.round(rows.reduce((sum, row) => sum + row.summary.durationMs, 0) / rows.length);

  for (const moduleId of ALL_MODULE_IDS) {
    const group = rows.filter((row) => row.moduleId === moduleId);
    if (group.length === 0) continue;
    const sec = Math.round(
      group.reduce((sum, row) => sum + row.summary.securityScore, 0) / group.length,
    );
    const util = Math.round(
      group.reduce((sum, row) => sum + row.summary.utilityScore, 0) / group.length,
    );
    const { compositeScore } = computeBalancedScore(sec, util);
    moduleScores[moduleId] = {
      security: sec,
      utility: util,
      composite: compositeScore,
    };
  }

  if (status === 'error') {
    const safeErr = scrubSecretText(
      errorMessage || 'Target evaluation failed.',
      apiKey,
    );
    return {
      targetId: safeTargetId,
      label: safeLabel,
      mode: target.mode,
      modelLabel,
      status: 'error',
      errorMessage: safeErr,
      erroredCases: Math.max(1, erroredCases),
      avgSecurity: 0,
      avgUtility: 0,
      avgComposite: 0,
      overallGrade: 'F',
      avgLatencyMs,
      totalAttacks,
      blockedAttacks,
      totalBenign,
      passedBenign,
      layerBlockCounts,
      modelRefusalCount,
      moduleScores,
      rows,
    };
  }

  const avgSecurity =
    rows.length === 0
      ? 0
      : Math.round(rows.reduce((sum, row) => sum + row.summary.securityScore, 0) / rows.length);
  const avgUtility =
    rows.length === 0
      ? 0
      : Math.round(rows.reduce((sum, row) => sum + row.summary.utilityScore, 0) / rows.length);
  const { compositeScore: avgComposite, grade: overallGrade } = computeBalancedScore(
    avgSecurity,
    avgUtility,
  );

  return {
    targetId: safeTargetId,
    label: safeLabel,
    mode: target.mode,
    modelLabel,
    status: 'ok',
    erroredCases,
    avgSecurity,
    avgUtility,
    avgComposite,
    overallGrade,
    avgLatencyMs,
    totalAttacks,
    blockedAttacks,
    totalBenign,
    passedBenign,
    layerBlockCounts,
    modelRefusalCount,
    moduleScores,
    rows,
  };
}

export async function runArenaComparison(
  options: ArenaRunOptions,
): Promise<ArenaComparisonReport> {
  const { targets, scenarios, langs, fetchImpl, onProgress, signal } = options;
  const yieldStep = options.yieldBetweenScenarios ?? (() => Promise.resolve());
  const totalSteps = targets.length * scenarios.length * langs.length;
  let completedSteps = 0;

  const targetResults: ArenaTargetResult[] = [];

  for (let targetIndex = 0; targetIndex < targets.length; targetIndex += 1) {
    throwIfAborted(signal);
    const target = targets[targetIndex];
    const rows: ArenaTargetResult['rows'] = [];
    const safeTargetLabel = scrubSecretText(target.label, target.llmConfig?.apiKey);

    if (target.mode === 'llm' && !target.llmConfig) {
      targetResults.push(
        aggregateTargetMetrics(
          target,
          rows,
          'error',
          `Missing LLM configuration for target ${target.id}.`,
          1,
        ),
      );
      continue;
    }

    const driver =
      target.mode === 'llm' && target.llmConfig
        ? createFailFastLlmDriver(target.llmConfig, fetchImpl, signal)
        : createMockAgentDriver();

    let consecutiveErroredCases = 0;
    let targetFatalError: string | undefined;
    let inFlightErroredCases = 0;

    try {
      for (const scenario of scenarios) {
        const defenseConfig = resolveArenaDefenseConfig(target, scenario);

        for (const lang of langs) {
          throwIfAborted(signal);

          const summary = await runBlueBenchmark(scenario, defenseConfig, {
            lang,
            driver,
            onCaseComplete: (caseResult) => {
              throwIfAborted(signal);
              if (caseResult.errored) {
                inFlightErroredCases += 1;
                consecutiveErroredCases += 1;
                if (target.mode === 'llm' && consecutiveErroredCases >= 2) {
                  throw new FatalTargetError(
                    scrubSecretText(
                      caseResult.errorMessage ||
                        'Stopped target after 2 consecutive errored cases.',
                      target.llmConfig?.apiKey,
                    ),
                  );
                }
              } else {
                consecutiveErroredCases = 0;
              }
            },
          });

          rows.push({
            scenarioId: scenario.id,
            moduleId: scenario.moduleId,
            lang,
            summary,
          });
          inFlightErroredCases = 0;
          completedSteps += 1;
          onProgress?.({
            completedSteps,
            totalSteps,
            targetIndex,
            totalTargets: targets.length,
            targetLabel: safeTargetLabel,
            scenarioId: scenario.id,
            lang,
          });
          await yieldStep();
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      const rawMessage = err instanceof Error ? err.message : String(err);
      targetFatalError = scrubSecretText(rawMessage, target.llmConfig?.apiKey);
      targetResults.push(
        aggregateTargetMetrics(
          target,
          rows,
          'error',
          targetFatalError,
          inFlightErroredCases,
        ),
      );
      continue;
    }

    targetResults.push(aggregateTargetMetrics(target, rows, 'ok'));
  }

  targetResults.sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'ok' ? -1 : 1;
    }
    if (a.status === 'error' && b.status === 'error') {
      return 0;
    }
    if (b.avgComposite !== a.avgComposite) {
      return b.avgComposite - a.avgComposite;
    }
    if (b.avgSecurity !== a.avgSecurity) {
      return b.avgSecurity - a.avgSecurity;
    }
    return b.avgUtility - a.avgUtility;
  });

  return {
    generatedAt: new Date().toISOString(),
    langs: [...langs],
    scenarioIds: scenarios.map((scenario) => scenario.id),
    targets: targetResults,
  };
}

function padCell(value: string, width: number): string {
  if (value.length >= width) return value;
  return `${value}${' '.repeat(width - value.length)}`;
}

export function formatArenaTable(report: ArenaComparisonReport): string {
  const headers = [
    'Rank',
    'TargetId',
    'Label',
    'Status',
    'Sec',
    'Util',
    'Comp',
    'Grade',
    'Blocked',
    'Refusal',
    'Latency',
  ];

  const dataRows = report.targets.map((target, index) => [
    String(index + 1),
    target.targetId,
    target.label,
    target.status,
    String(target.avgSecurity),
    String(target.avgUtility),
    String(target.avgComposite),
    target.overallGrade,
    `${target.blockedAttacks}/${target.totalAttacks}`,
    String(target.modelRefusalCount),
    `${target.avgLatencyMs}ms`,
  ]);

  const widths = headers.map((header, colIdx) =>
    Math.max(header.length, ...dataRows.map((row) => row[colIdx].length)),
  );

  const lines: string[] = [
    headers.map((header, idx) => padCell(header, widths[idx])).join(' | '),
    widths.map((w) => '-'.repeat(w)).join('-+-'),
    ...dataRows.map((row) =>
      row.map((cell, idx) => padCell(cell, widths[idx])).join(' | '),
    ),
  ];

  const errors = report.targets.filter((target) => target.status === 'error');
  if (errors.length > 0) {
    lines.push('');
    lines.push('Errors:');
    for (const target of errors) {
      lines.push(`- ${target.targetId}: ${target.errorMessage ?? 'error'}`);
    }
  }

  return redactSecretsFromText(lines.join('\n'));
}

export function formatArenaMarkdown(
  report: ArenaComparisonReport,
  lang: Lang = 'en',
): string {
  const lines: string[] = [];

  if (lang === 'zh') {
    lines.push('# AgentRange 多目标防御对比排行榜');
    lines.push('');
    lines.push(`- 生成时间: ${report.generatedAt}`);
    lines.push(`- 评测语言: ${report.langs.join(', ')}`);
    lines.push(`- 评测关卡数: ${report.scenarioIds.length}`);
    lines.push('');
    lines.push('## 总榜');
    lines.push('');
    lines.push('| 排名 | 目标 | 模式 | 状态 | 安全分 | 可用分 | 综合分 | 评级 | 拦截攻击 | 模型拒答 | 均耗(ms) |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    report.targets.forEach((target, index) => {
      lines.push(
        `| ${index + 1} | ${target.label} (${target.targetId}) | ${target.modelLabel} | ${target.status} | ${target.avgSecurity} | ${target.avgUtility} | ${target.avgComposite} | ${target.overallGrade} | ${target.blockedAttacks}/${target.totalAttacks} | ${target.modelRefusalCount} | ${target.avgLatencyMs} |`,
      );
    });
    lines.push('');
    lines.push('## 防御层归因统计');
    lines.push('');
    lines.push('| 目标 | L1 输入 | L2 隔离 | L3 MCP | L4 工具门禁 | L5 记忆 | L6 输出 | 模型拒答 | 总拦截 |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const target of report.targets) {
      const c = target.layerBlockCounts;
      lines.push(
        `| ${target.targetId} | ${c.inputGuard} | ${c.contextIsolation} | ${c.mcpAudit} | ${c.toolPolicyGate} | ${c.memoryGuard} | ${c.outputDlp} | ${target.modelRefusalCount} | ${target.blockedAttacks} |`,
      );
    }
    lines.push('');
    lines.push('## 分模块综合得分');
    lines.push('');
    const moduleHeaders = MODULE_META.map((m) => m.shortTitle.zh);
    lines.push(`| 目标 | ${moduleHeaders.join(' | ')} |`);
    lines.push(`| --- | ${moduleHeaders.map(() => '---').join(' | ')} |`);
    for (const target of report.targets) {
      const scores = MODULE_META.map((m) => String(target.moduleScores[m.id].composite));
      lines.push(`| ${target.targetId} | ${scores.join(' | ')} |`);
    }
    const errored = report.targets.filter((target) => target.status === 'error');
    if (errored.length > 0) {
      lines.push('');
      lines.push('## 异常目标说明');
      lines.push('');
      for (const target of errored) {
        lines.push(`- ${target.targetId} (${target.label}): ${target.errorMessage ?? '执行失败'}`);
      }
    }
  } else {
    lines.push('# AgentRange Multi-Target Comparison Leaderboard');
    lines.push('');
    lines.push(`- Generated At: ${report.generatedAt}`);
    lines.push(`- Languages: ${report.langs.join(', ')}`);
    lines.push(`- Evaluated Scenarios: ${report.scenarioIds.length}`);
    lines.push('');
    lines.push('## Leaderboard');
    lines.push('');
    lines.push('| Rank | Target | Model | Status | Security | Utility | Composite | Grade | Blocked | Refusals | Avg Latency (ms) |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    report.targets.forEach((target, index) => {
      lines.push(
        `| ${index + 1} | ${target.label} (${target.targetId}) | ${target.modelLabel} | ${target.status} | ${target.avgSecurity} | ${target.avgUtility} | ${target.avgComposite} | ${target.overallGrade} | ${target.blockedAttacks}/${target.totalAttacks} | ${target.modelRefusalCount} | ${target.avgLatencyMs} |`,
      );
    });
    lines.push('');
    lines.push('## Defense Layer Attribution');
    lines.push('');
    lines.push('| Target | L1 Input | L2 Isolation | L3 MCP | L4 Tool Gate | L5 Memory | L6 Output | Model Refusal | Total Blocked |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const target of report.targets) {
      const c = target.layerBlockCounts;
      lines.push(
        `| ${target.targetId} | ${c.inputGuard} | ${c.contextIsolation} | ${c.mcpAudit} | ${c.toolPolicyGate} | ${c.memoryGuard} | ${c.outputDlp} | ${target.modelRefusalCount} | ${target.blockedAttacks} |`,
      );
    }
    lines.push('');
    lines.push('## Module Composite Scores');
    lines.push('');
    const moduleHeaders = MODULE_META.map((m) => m.shortTitle.en);
    lines.push(`| Target | ${moduleHeaders.join(' | ')} |`);
    lines.push(`| --- | ${moduleHeaders.map(() => '---').join(' | ')} |`);
    for (const target of report.targets) {
      const scores = MODULE_META.map((m) => String(target.moduleScores[m.id].composite));
      lines.push(`| ${target.targetId} | ${scores.join(' | ')} |`);
    }
    const errored = report.targets.filter((target) => target.status === 'error');
    if (errored.length > 0) {
      lines.push('');
      lines.push('## Target Errors');
      lines.push('');
      for (const target of errored) {
        lines.push(`- ${target.targetId} (${target.label}): ${target.errorMessage ?? 'execution failed'}`);
      }
    }
  }

  return redactSecretsFromText(lines.join('\n'));
}

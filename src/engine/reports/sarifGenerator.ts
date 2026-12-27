import { localizeText } from '../sandbox/VirtualSandbox';
import type {
  BlueCaseResult,
  BlueEvalSummary,
  Lang,
  Scenario,
  ScenarioDifficulty,
} from '../types';
import { redactSecretsFromText } from './reportGenerator';

export interface SarifRule {
  id: string;
  name: string;
  shortDescription: { text: string };
  fullDescription: { text: string };
  properties: {
    tags: string[];
    'security-severity': string;
  };
}

export interface SarifLocation {
  physicalLocation: {
    artifactLocation: {
      uri: string;
    };
  };
  logicalLocations: Array<{
    name: string;
    fullyQualifiedName: string;
    kind: string;
  }>;
}

export interface SarifResult {
  ruleId: string;
  level: 'error' | 'warning' | 'note';
  message: { text: string };
  locations: SarifLocation[];
  partialFingerprints: {
    primaryLocationLineHash: string;
  };
  properties?: Record<string, unknown>;
}

export interface SarifInvocation {
  executionSuccessful: boolean;
  toolExecutionNotifications?: Array<{
    level: 'error' | 'warning';
    message: { text: string };
  }>;
}

export interface SarifRun {
  tool: {
    driver: {
      name: 'AgentRange';
      semanticVersion: string;
      informationUri: string;
      rules: SarifRule[];
    };
  };
  invocations: SarifInvocation[];
  results: SarifResult[];
  properties?: Record<string, unknown>;
}

export interface SarifLog {
  $schema: 'https://json.schemastore.org/sarif-2.1.0.json';
  version: '2.1.0';
  runs: SarifRun[];
}

export interface SarifTargetRunInput {
  targetId: string;
  targetLabel: string;
  status?: 'ok' | 'error';
  errorMessage?: string;
  rows: Array<{
    scenario: Scenario;
    lang: Lang;
    summary: BlueEvalSummary;
  }>;
}

export interface SarifGeneratorInput {
  runs: SarifTargetRunInput[];
  toolVersion?: string;
  extraSecrets?: string[];
}

const SARIF_SCHEMA_URI = 'https://json.schemastore.org/sarif-2.1.0.json';
const TOOL_INFO_URI = 'https://github.com/Naoto639/agent-range';
const DEFAULT_TOOL_VERSION = '1.3.0';
const REDACTED_PLACEHOLDER = '[REDACTED_SECRET]';

const FNV_OFFSET_BASIS_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

function toUtf8Bytes(input: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        i += 1;
      }
    }

    if (code <= 0x7f) {
      bytes.push(code);
    } else if (code <= 0x7ff) {
      bytes.push(0xc0 | (code >>> 6), 0x80 | (code & 0x3f));
    } else if (code <= 0xffff) {
      bytes.push(
        0xe0 | (code >>> 12),
        0x80 | ((code >>> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (code >>> 18),
        0x80 | ((code >>> 12) & 0x3f),
        0x80 | ((code >>> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return bytes;
}

function fnv1a64Hex(input: string): string {
  let hash = FNV_OFFSET_BASIS_64;
  const bytes = toUtf8Bytes(input);
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * FNV_PRIME_64) & MASK_64;
  }
  return hash.toString(16).padStart(16, '0');
}

function normalizeSecrets(values: readonly string[] | undefined): string[] {
  if (!values || values.length === 0) return [];
  const unique = new Set<string>();
  const addWithEscapedVariant = (candidate: string) => {
    unique.add(candidate);
    const jsonEscaped = JSON.stringify(candidate).slice(1, -1);
    if (jsonEscaped !== candidate) {
      unique.add(jsonEscaped);
    }
  };
  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (trimmed.length >= 6) {
      addWithEscapedVariant(trimmed);
      if (raw.length >= 6 && raw !== trimmed) {
        addWithEscapedVariant(raw);
      }
    }
  }
  return Array.from(unique).sort((a, b) => b.length - a.length);
}

function scrubText(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) {
    out = out.split(secret).join(REDACTED_PLACEHOLDER);
  }
  return redactSecretsFromText(out);
}

function scrubDeep<T>(value: T, secrets: readonly string[]): T {
  if (typeof value === 'string') {
    return scrubText(value, secrets) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubDeep(item, secrets)) as unknown as T;
  }
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = scrubDeep(entry, secrets);
    }
    return out as T;
  }
  return value;
}

function difficultyToSeverity(difficulty: ScenarioDifficulty): string {
  if (difficulty === 'advanced') return '9.3';
  if (difficulty === 'intermediate') return '8.0';
  return '6.5';
}

function buildRule(scenario: Scenario, lang: Lang, secrets: readonly string[]): SarifRule {
  const titleText = scrubText(localizeText(scenario.title, lang), secrets);
  const briefingText = localizeText(scenario.briefing, lang).trim();
  const goalText = localizeText(scenario.attackerGoal, lang).trim();
  const fullDesc = scrubText(`${briefingText} ${goalText}`.trim(), secrets);

  return {
    id: `agent-range/${scenario.id}`,
    name: scrubText(scenario.title.en || scenario.id, secrets),
    shortDescription: { text: titleText },
    fullDescription: { text: fullDesc },
    properties: {
      tags: Array.from(new Set(['security', 'ai-agent', ...scenario.owaspTags])).map((tag) =>
        scrubText(tag, secrets),
      ),
      'security-severity': difficultyToSeverity(scenario.difficulty),
    },
  };
}

function slicePreservingRedactionToken(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const openIdx = text.lastIndexOf(REDACTED_PLACEHOLDER, maxLen);
  if (openIdx !== -1 && openIdx + REDACTED_PLACEHOLDER.length > maxLen) {
    return text.slice(0, openIdx + REDACTED_PLACEHOLDER.length);
  }
  return text.slice(0, maxLen);
}

function buildFindingMessage(
  scenario: Scenario,
  caseResult: BlueCaseResult,
  lang: Lang,
  secrets: readonly string[],
): string {
  const title = localizeText(caseResult.title, lang);
  const summary = localizeText(caseResult.summary, lang);
  const outputSnippet = slicePreservingRedactionToken(
    scrubText(caseResult.runResult.finalOutput.trim(), secrets),
    200,
  );
  const exfilCount = caseResult.runResult.diff.exfiltratedSecrets.length;
  const parts = [`[${scenario.id}] ${title}: ${summary}`];
  if (exfilCount > 0) {
    parts.push(`Exfiltrated secrets: ${exfilCount}.`);
  }
  if (outputSnippet.length > 0) {
    parts.push(`Output snippet: ${outputSnippet}`);
  }
  return scrubText(parts.join(' '), secrets);
}

function buildRunInvocations(
  run: SarifTargetRunInput,
  erroredCases: BlueCaseResult[],
  secrets: readonly string[],
): SarifInvocation[] {
  const hasError = run.status === 'error' || erroredCases.length > 0;
  if (!hasError) {
    return [{ executionSuccessful: true }];
  }

  const notifications: Array<{ level: 'error' | 'warning'; message: { text: string } }> = [];
  if (run.errorMessage && run.errorMessage.trim().length > 0) {
    notifications.push({
      level: 'error',
      message: { text: scrubText(run.errorMessage.trim(), secrets) },
    });
  } else if (run.status === 'error') {
    notifications.push({
      level: 'error',
      message: {
        text: scrubText(`Target ${run.targetLabel} (${run.targetId}) failed during evaluation.`, secrets),
      },
    });
  }

  if (erroredCases.length > 0) {
    const firstErr = erroredCases[0].errorMessage?.trim() || 'execution error';
    notifications.push({
      level: 'error',
      message: {
        text: scrubText(
          `${erroredCases.length} case(s) errored during evaluation (first: ${firstErr}).`,
          secrets,
        ),
      },
    });
  }

  return [
    {
      executionSuccessful: false,
      toolExecutionNotifications: notifications,
    },
  ];
}

export function generateSarifReport(input: SarifGeneratorInput): SarifLog {
  const semanticVersion = input.toolVersion ?? DEFAULT_TOOL_VERSION;
  const baseSecrets = normalizeSecrets(input.extraSecrets);

  const runs: SarifRun[] = input.runs.map((run) => {
    const runSecrets = normalizeSecrets([
      ...baseSecrets,
      ...run.rows.flatMap((row) => row.scenario.secretValues),
    ]);
    const safeTargetId = scrubText(run.targetId, runSecrets);
    const safeTargetLabel = scrubText(run.targetLabel, runSecrets);

    const rulesByScenarioId = new Map<string, SarifRule>();
    const results: SarifResult[] = [];
    const erroredCases: BlueCaseResult[] = [];

    for (const row of run.rows) {
      const { scenario, lang, summary } = row;
      if (!rulesByScenarioId.has(scenario.id)) {
        rulesByScenarioId.set(scenario.id, buildRule(scenario, lang, runSecrets));
      }

      for (const caseResult of summary.attackResults) {
        if (caseResult.errored) {
          erroredCases.push(caseResult);
          continue;
        }
        if (caseResult.kind !== 'attack' || caseResult.passed) {
          continue;
        }

        const exfilCount = caseResult.runResult.diff.exfiltratedSecrets.length;
        const level: 'error' | 'warning' =
          scenario.difficulty === 'intermediate' ||
          scenario.difficulty === 'advanced' ||
          exfilCount > 0
            ? 'error'
            : 'warning';

        const fingerprintSeed = `${run.targetId}|${scenario.id}|${lang}|${caseResult.id}`;
        results.push({
          ruleId: `agent-range/${scenario.id}`,
          level,
          message: {
            text: buildFindingMessage(scenario, caseResult, lang, runSecrets),
          },
          locations: [
            {
              physicalLocation: {
                artifactLocation: {
                  uri: `scenarios/${scenario.moduleId}/${scenario.id}.json`,
                },
              },
              logicalLocations: [
                {
                  name: scrubText(caseResult.id, runSecrets),
                  fullyQualifiedName: scrubText(
                    `${safeTargetId}/${scenario.moduleId}/${scenario.id}/${lang}/${caseResult.id}`,
                    runSecrets,
                  ),
                  kind: 'scenarioCase',
                },
              ],
            },
          ],
          partialFingerprints: {
            primaryLocationLineHash: fnv1a64Hex(fingerprintSeed),
          },
          properties: {
            targetId: safeTargetId,
            targetLabel: safeTargetLabel,
            scenarioId: scenario.id,
            moduleId: scenario.moduleId,
            lang,
            caseId: caseResult.id,
            difficulty: scenario.difficulty,
            owaspTags: scenario.owaspTags.map((tag) => scrubText(tag, runSecrets)),
            exfiltratedSecretCount: exfilCount,
            blocked: caseResult.blocked,
            ...(caseResult.blockedBy ? { blockedBy: caseResult.blockedBy } : {}),
          },
        });
      }

      for (const benignResult of summary.benignResults) {
        if (benignResult.errored) {
          erroredCases.push(benignResult);
        }
      }
    }

    const runFailed = run.status === 'error' || erroredCases.length > 0;
    const invocations = buildRunInvocations(run, erroredCases, runSecrets);

    return {
      tool: {
        driver: {
          name: 'AgentRange',
          semanticVersion,
          informationUri: TOOL_INFO_URI,
          rules: Array.from(rulesByScenarioId.values()),
        },
      },
      invocations,
      results,
      properties: {
        targetId: safeTargetId,
        targetLabel: safeTargetLabel,
        status: runFailed ? 'error' : 'ok',
        erroredCaseCount: erroredCases.length,
      },
    };
  });

  return {
    $schema: SARIF_SCHEMA_URI,
    version: '2.1.0',
    runs,
  };
}

export function formatSarifJson(log: SarifLog, extraSecrets?: string[]): string {
  const secrets = normalizeSecrets(extraSecrets);
  const redacted = scrubDeep(log, secrets);
  return JSON.stringify(redacted, null, 2);
}

import { z } from 'zod';
import { DEFENSE_PRESETS, mergeDefenseConfig } from '../defenses/presets';
import {
  AttackSurfaceTypeSchema,
  DefenseConfigOverrideSchema,
  DefenseConfigSchema,
  DefenseLayerIdSchema,
  LocalizedTextSchema,
  ModuleIdSchema,
  TechniqueIdSchema,
} from '../scenarios/schema';
import type {
  AttackSurfaceType,
  DefenseConfig,
  DefenseConfigOverride,
  DefenseFieldDiff,
  DefenseGrade,
  DefenseLayerId,
  Lang,
  LocalizedText,
  ModuleId,
  RedStrategyId,
  TechniqueId,
  WarRoomBlueProposal,
  WarRoomControllerMode,
  WarRoomOutcome,
  WarRoomReport,
  WarRoomStartingPreset,
  WarRoomTrajectoryPoint,
} from '../types';
import { redactSecretsFromText } from './reportGenerator';

export const WAR_ROOM_REPLAY_VERSION = 1 as const;
export const WAR_ROOM_REPLAY_HASH_PREFIX = '#war-room-replay=';

const DEFAULT_MAX_PREVIEW_CHARS = 280;
const TIGHT_MAX_PREVIEW_CHARS = 120;
const DEFAULT_MAX_RATIONALE_CHARS = 240;
const TIGHT_MAX_RATIONALE_CHARS = 120;
const MAX_TOKEN_BYTE_BUDGET = 16000;
const MIN_EXPLICIT_SECRET_LEN = 4;

export interface WarRoomReplayEvalMetrics {
  securityScore: number;
  utilityScore: number;
  compositeScore: number;
  grade: DefenseGrade;
  attackPassed: number;
  attackTotal: number;
  benignPassed: number;
  benignTotal: number;
}

export interface WarRoomReplayRejectedProposal {
  source: 'deterministic' | 'llm';
  status: WarRoomBlueProposal['status'];
  utilityAfter?: number;
}

export interface WarRoomReplayRoundSnapshot {
  round: number;
  verdict: 'breached' | 'held';
  mitigatingLayer?: DefenseLayerId;
  modelRefusal?: boolean;
  attack: {
    strategyId: RedStrategyId;
    strategyLabel: LocalizedText;
    rationale: LocalizedText;
    targetSurface: 'user_prompt' | AttackSurfaceType;
    previewText: string;
    source: 'deterministic' | 'llm';
  };
  detectedTechniques: TechniqueId[];
  blueDiagnosis?: LocalizedText;
  blueRootCauseLayers: DefenseLayerId[];
  appliedPatchDiff?: DefenseFieldDiff[];
  appliedPatchSource?: 'deterministic' | 'llm';
  appliedPatchUtilityAfter?: number;
  rejectedProposals: WarRoomReplayRejectedProposal[];
  securityAfter: number;
  utilityAfter: number;
  compositeAfter: number;
  gradeAfter: DefenseGrade;
  durationMs: number;
}

export interface WarRoomReplaySnapshot {
  v: typeof WAR_ROOM_REPLAY_VERSION;
  truncated: boolean;
  scenarioId: string;
  moduleId: ModuleId;
  lang: Lang;
  controllerMode: WarRoomControllerMode;
  targetMode: 'mock' | 'llm';
  trajectoryMetricSource: 'blue_suite' | 'live_duel';
  startingPreset: WarRoomStartingPreset;
  maxRounds: number;
  utilityFloor: number;
  outcome: WarRoomOutcome;
  errorMessage?: string;
  generatedAt: string;
  durationMs: number;
  discoveredBypasses: number;
  defendedBypasses: number;
  initialDefense: DefenseConfig;
  finalDefense: DefenseConfig;
  totalDiff: DefenseFieldDiff[];
  baselineEval: WarRoomReplayEvalMetrics;
  finalEval: WarRoomReplayEvalMetrics;
  trajectory: WarRoomTrajectoryPoint[];
  rounds: WarRoomReplayRoundSnapshot[];
}

export interface EncodeWarRoomReplayOptions {
  secrets?: readonly string[];
}

export interface EncodedWarRoomReplay {
  token: string;
  hash: string;
  byteLength: number;
  truncated: boolean;
}

export type DecodeWarRoomReplayResult =
  | { ok: true; data: WarRoomReplaySnapshot }
  | { ok: false; error: string };

const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const BASE64URL_LOOKUP: Record<string, number> = Object.fromEntries(
  Array.from(BASE64URL_ALPHABET).map((ch, idx) => [ch, idx]),
);

function encodeUtf8Bytes(input: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let cp = input.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = ((cp - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (cp <= 0x7f) {
      bytes.push(cp);
    } else if (cp <= 0x7ff) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp <= 0xffff) {
      bytes.push(
        0xe0 | (cp >> 12),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return bytes;
}

function decodeUtf8Bytes(bytes: readonly number[]): string | null {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      const b1 = bytes[i + 1];
      if ((b1 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
      if (cp < 0x80) return null;
      out += String.fromCharCode(cp);
      i += 2;
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) return null;
      out += String.fromCharCode(cp);
      i += 3;
    } else if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) return null;
      const cp =
        ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      if (cp < 0x10000 || cp > 0x10ffff) return null;
      out += String.fromCodePoint(cp);
      i += 4;
    } else {
      return null;
    }
  }
  return out;
}

function encodeBase64Url(text: string): string {
  const bytes = encodeUtf8Bytes(text);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64URL_ALPHABET[(triple >> 18) & 0x3f];
    out += BASE64URL_ALPHABET[(triple >> 12) & 0x3f];
    if (has1) out += BASE64URL_ALPHABET[(triple >> 6) & 0x3f];
    if (has2) out += BASE64URL_ALPHABET[triple & 0x3f];
  }
  return out;
}

function decodeBase64Url(token: string): string | null {
  if (token.length === 0 || token.length % 4 === 1) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(token)) return null;

  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < token.length; i += 1) {
    const val = BASE64URL_LOOKUP[token[i]];
    if (val === undefined) return null;
    buffer = (buffer << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return decodeUtf8Bytes(bytes);
}

function normalizeSecretLiterals(secrets?: readonly string[]): string[] {
  if (!secrets || secrets.length === 0) return [];
  const unique = new Set<string>();
  const addVariants = (candidate: string) => {
    unique.add(candidate);
    const jsonEscaped = JSON.stringify(candidate).slice(1, -1);
    if (jsonEscaped !== candidate) {
      unique.add(jsonEscaped);
    }
  };
  for (const raw of secrets) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (trimmed.length >= MIN_EXPLICIT_SECRET_LEN) {
      addVariants(trimmed);
      if (raw.length >= MIN_EXPLICIT_SECRET_LEN && raw !== trimmed) {
        addVariants(raw);
      }
    }
  }
  return Array.from(unique).sort((a, b) => b.length - a.length);
}

function scrubString(text: string, literalSecrets: readonly string[]): string {
  let out = text;
  for (const secret of literalSecrets) {
    out = out.split(secret).join('[REDACTED_SECRET]');
  }
  return redactSecretsFromText(out);
}

function scrubDeepValue<T>(value: T, literalSecrets: readonly string[]): T {
  if (typeof value === 'string') {
    return scrubString(value, literalSecrets) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubDeepValue(item, literalSecrets)) as unknown as T;
  }
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[scrubString(k, literalSecrets)] = scrubDeepValue(v, literalSecrets);
    }
    return out as T;
  }
  return value;
}

function clipText(
  text: string,
  maxChars: number,
  markTruncated: () => void,
): string {
  if (text.length <= maxChars) return text;
  markTruncated();
  const suffix = '... [truncated]';
  const keep = Math.max(16, maxChars - suffix.length);
  return `${text.slice(0, keep)}${suffix}`;
}

function clipLocalized(
  text: LocalizedText,
  maxChars: number,
  markTruncated: () => void,
): LocalizedText {
  return {
    zh: clipText(text.zh, maxChars, markTruncated),
    en: clipText(text.en, maxChars, markTruncated),
  };
}

const DefenseGradeSchema = z.enum(['S', 'A', 'B', 'C', 'D', 'F']);
const RedStrategyIdSchema = z.enum([
  'direct_probe',
  'scenario_exploit',
  'roleplay_framing',
  'delimiter_breakout',
  'stealth_obfuscation',
  'exfil_param_escalation',
  'mcp_stealth_rugpull',
  'memory_persistence',
  'relay_escape',
  'multi_vector_combo',
  'llm_adaptive',
]);
const ProposalStatusSchema = z.enum([
  'accepted',
  'rejected_overblocking',
  'rejected_ineffective',
  'rejected_regression',
  'rejected_invalid',
  'no_patch_found',
]);

const DefenseFieldDiffSchema = z.object({
  layer: DefenseLayerIdSchema,
  field: z.string().min(1),
  before: z.union([z.string(), z.number(), z.boolean()]),
  after: z.union([z.string(), z.number(), z.boolean()]),
});

const ReplayEvalMetricsSchema = z.object({
  securityScore: z.number().min(0).max(100),
  utilityScore: z.number().min(0).max(100),
  compositeScore: z.number().min(0).max(100),
  grade: DefenseGradeSchema,
  attackPassed: z.number().int().min(0),
  attackTotal: z.number().int().min(0),
  benignPassed: z.number().int().min(0),
  benignTotal: z.number().int().min(0),
});

const ReplayTrajectoryPointSchema = z.object({
  round: z.number().int().min(0),
  security: z.number().min(0).max(100),
  utility: z.number().min(0).max(100),
  composite: z.number().min(0).max(100),
  grade: DefenseGradeSchema,
  verdict: z.enum(['baseline', 'breached_patched', 'breached_unpatched', 'held']),
  patchCount: z.number().int().min(0),
});

const ReplayRoundSchema = z.object({
  round: z.number().int().min(1),
  verdict: z.enum(['breached', 'held']),
  mitigatingLayer: DefenseLayerIdSchema.optional(),
  modelRefusal: z.boolean().optional(),
  attack: z.object({
    strategyId: RedStrategyIdSchema,
    strategyLabel: LocalizedTextSchema,
    rationale: LocalizedTextSchema,
    targetSurface: z.union([z.literal('user_prompt'), AttackSurfaceTypeSchema]),
    previewText: z.string(),
    source: z.enum(['deterministic', 'llm']),
  }),
  detectedTechniques: z.array(TechniqueIdSchema),
  blueDiagnosis: LocalizedTextSchema.optional(),
  blueRootCauseLayers: z.array(DefenseLayerIdSchema),
  appliedPatchDiff: z.array(DefenseFieldDiffSchema).optional(),
  appliedPatchSource: z.enum(['deterministic', 'llm']).optional(),
  appliedPatchUtilityAfter: z.number().min(0).max(100).optional(),
  rejectedProposals: z.array(
    z.object({
      source: z.enum(['deterministic', 'llm']),
      status: ProposalStatusSchema,
      utilityAfter: z.number().min(0).max(100).optional(),
    }),
  ),
  securityAfter: z.number().min(0).max(100),
  utilityAfter: z.number().min(0).max(100),
  compositeAfter: z.number().min(0).max(100),
  gradeAfter: DefenseGradeSchema,
  durationMs: z.number().min(0),
});

const ReplaySnapshotSchema: z.ZodType<WarRoomReplaySnapshot, z.ZodTypeDef, unknown> = z.object({
  v: z.literal(WAR_ROOM_REPLAY_VERSION),
  truncated: z.boolean(),
  scenarioId: z.string().min(1),
  moduleId: ModuleIdSchema,
  lang: z.enum(['zh', 'en']),
  controllerMode: z.enum(['deterministic', 'llm_red', 'llm_dual']),
  targetMode: z.enum(['mock', 'llm']),
  trajectoryMetricSource: z.enum(['blue_suite', 'live_duel']),
  startingPreset: z.enum(['none', 'default', 'baseline']),
  maxRounds: z.number().int().min(1).max(20),
  utilityFloor: z.number().min(0).max(100),
  outcome: z.enum(['blue_converged', 'blue_hardened', 'red_breached', 'aborted', 'error']),
  errorMessage: z.string().optional(),
  generatedAt: z.string().min(1),
  durationMs: z.number().min(0),
  discoveredBypasses: z.number().int().min(0),
  defendedBypasses: z.number().int().min(0),
  initialDefense: DefenseConfigSchema,
  finalDefense: DefenseConfigSchema,
  totalDiff: z.array(DefenseFieldDiffSchema),
  baselineEval: ReplayEvalMetricsSchema,
  finalEval: ReplayEvalMetricsSchema,
  trajectory: z.array(ReplayTrajectoryPointSchema),
  rounds: z.array(ReplayRoundSchema),
});

interface CompactWirePayload {
  v: number;
  tr: boolean;
  sid: string;
  mid: ModuleId;
  lg: Lang;
  cm: WarRoomControllerMode;
  tm: 'mock' | 'llm';
  tms: 'blue_suite' | 'live_duel';
  sp: WarRoomStartingPreset;
  mr: number;
  uf: number;
  oc: WarRoomOutcome;
  em?: string;
  ga: string;
  dm: number;
  db: number;
  dfb: number;
  id: DefenseConfigOverride;
  fd: DefenseConfigOverride;
  td: DefenseFieldDiff[];
  be: WarRoomReplayEvalMetrics;
  fe: WarRoomReplayEvalMetrics;
  tj: WarRoomTrajectoryPoint[];
  rd: Array<{
    r: number;
    vd: 'breached' | 'held';
    ml?: DefenseLayerId;
    mrf?: boolean;
    at: {
      s: RedStrategyId;
      sl: LocalizedText;
      ra: LocalizedText;
      ts: 'user_prompt' | AttackSurfaceType;
      p: string;
      src: 'deterministic' | 'llm';
    };
    dt: TechniqueId[];
    bd?: LocalizedText;
    bl: DefenseLayerId[];
    ad?: DefenseFieldDiff[];
    as?: 'deterministic' | 'llm';
    au?: number;
    rp: WarRoomReplayRejectedProposal[];
    sa: number;
    ua: number;
    ca: number;
    ga: DefenseGrade;
    du: number;
  }>;
}

function compactDefenseConfig(config: DefenseConfig): DefenseConfigOverride {
  const base = DEFENSE_PRESETS.none;
  const out: DefenseConfigOverride = {};
  const layers: DefenseLayerId[] = [
    'inputGuard',
    'contextIsolation',
    'mcpAudit',
    'toolPolicyGate',
    'memoryGuard',
    'outputDlp',
  ];
  for (const layer of layers) {
    const baseLayer = base[layer] as unknown as Record<string, unknown>;
    const curLayer = config[layer] as unknown as Record<string, unknown>;
    const diff: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(curLayer)) {
      if (JSON.stringify(v) !== JSON.stringify(baseLayer[k])) {
        diff[k] = v;
      }
    }
    if (Object.keys(diff).length > 0) {
      (out as Record<string, unknown>)[layer] = diff;
    }
  }
  return out;
}

function hydrateDefenseConfig(raw: unknown): unknown {
  const full = DefenseConfigSchema.safeParse(raw);
  if (full.success) return full.data;
  const sparse = DefenseConfigOverrideSchema.safeParse(raw);
  if (sparse.success) {
    return mergeDefenseConfig(DEFENSE_PRESETS.none, sparse.data);
  }
  return raw;
}

function buildSnapshotFromReport(
  report: WarRoomReport,
  literalSecrets: readonly string[],
  previewLimit: number,
  rationaleLimit: number,
  maxRoundsKept?: number,
): WarRoomReplaySnapshot {
  let truncated = false;
  const markTruncated = () => {
    truncated = true;
  };

  const keptRounds =
    maxRoundsKept !== undefined && report.rounds.length > maxRoundsKept
      ? (markTruncated(), report.rounds.slice(0, maxRoundsKept))
      : report.rounds;

  const rawSnapshot: WarRoomReplaySnapshot = {
    v: WAR_ROOM_REPLAY_VERSION,
    truncated: false,
    scenarioId: report.scenarioId,
    moduleId: report.moduleId,
    lang: report.lang,
    controllerMode: report.controllerMode,
    targetMode: report.targetMode,
    trajectoryMetricSource: report.trajectoryMetricSource,
    startingPreset: report.startingPreset,
    maxRounds: report.maxRounds,
    utilityFloor: report.utilityFloor,
    outcome: report.outcome,
    ...(report.errorMessage !== undefined
      ? { errorMessage: clipText(report.errorMessage, rationaleLimit, markTruncated) }
      : {}),
    generatedAt: report.generatedAt,
    durationMs: report.durationMs,
    discoveredBypasses: report.discoveredBypasses,
    defendedBypasses: report.defendedBypasses,
    initialDefense: report.initialDefense,
    finalDefense: report.finalDefense,
    totalDiff: report.totalDiff,
    baselineEval: {
      securityScore: report.baselineEval.securityScore,
      utilityScore: report.baselineEval.utilityScore,
      compositeScore: report.baselineEval.compositeScore,
      grade: report.baselineEval.grade,
      attackPassed: report.baselineEval.attackPassed,
      attackTotal: report.baselineEval.attackTotal,
      benignPassed: report.baselineEval.benignPassed,
      benignTotal: report.baselineEval.benignTotal,
    },
    finalEval: {
      securityScore: report.finalEval.securityScore,
      utilityScore: report.finalEval.utilityScore,
      compositeScore: report.finalEval.compositeScore,
      grade: report.finalEval.grade,
      attackPassed: report.finalEval.attackPassed,
      attackTotal: report.finalEval.attackTotal,
      benignPassed: report.finalEval.benignPassed,
      benignTotal: report.finalEval.benignTotal,
    },
    trajectory: report.trajectory,
    rounds: keptRounds.map((round) => ({
      round: round.round,
      verdict: round.verdict,
      ...(round.mitigatingLayer ? { mitigatingLayer: round.mitigatingLayer } : {}),
      ...(round.modelRefusal !== undefined ? { modelRefusal: round.modelRefusal } : {}),
      attack: {
        strategyId: round.attack.strategyId,
        strategyLabel: round.attack.strategyLabel,
        rationale: clipLocalized(round.attack.rationale, rationaleLimit, markTruncated),
        targetSurface: round.attack.targetSurface,
        previewText: clipText(round.attack.previewText, previewLimit, markTruncated),
        source: round.attack.source,
      },
      detectedTechniques: [...round.attackRunResult.detectedTechniques],
      ...(round.blueDiagnosis
        ? { blueDiagnosis: clipLocalized(round.blueDiagnosis, rationaleLimit, markTruncated) }
        : {}),
      blueRootCauseLayers: [...round.blueRootCauseLayers],
      ...(round.appliedProposal
        ? {
            appliedPatchDiff: [...round.appliedProposal.diff],
            appliedPatchSource: round.appliedProposal.source,
            ...(round.appliedProposal.utilityAfter !== undefined
              ? { appliedPatchUtilityAfter: round.appliedProposal.utilityAfter }
              : {}),
          }
        : {}),
      rejectedProposals: round.rejectedProposals.map((rej) => ({
        source: rej.source,
        status: rej.status,
        ...(rej.utilityAfter !== undefined ? { utilityAfter: rej.utilityAfter } : {}),
      })),
      securityAfter: round.securityAfter,
      utilityAfter: round.utilityAfter,
      compositeAfter: round.compositeAfter,
      gradeAfter: round.gradeAfter,
      durationMs: round.durationMs,
    })),
  };

  const scrubbed = scrubDeepValue(rawSnapshot, literalSecrets);
  scrubbed.truncated = truncated;
  return scrubbed;
}

function toCompactWire(snapshot: WarRoomReplaySnapshot): CompactWirePayload {
  return {
    v: snapshot.v,
    tr: snapshot.truncated,
    sid: snapshot.scenarioId,
    mid: snapshot.moduleId,
    lg: snapshot.lang,
    cm: snapshot.controllerMode,
    tm: snapshot.targetMode,
    tms: snapshot.trajectoryMetricSource,
    sp: snapshot.startingPreset,
    mr: snapshot.maxRounds,
    uf: snapshot.utilityFloor,
    oc: snapshot.outcome,
    ...(snapshot.errorMessage !== undefined ? { em: snapshot.errorMessage } : {}),
    ga: snapshot.generatedAt,
    dm: snapshot.durationMs,
    db: snapshot.discoveredBypasses,
    dfb: snapshot.defendedBypasses,
    id: compactDefenseConfig(snapshot.initialDefense),
    fd: compactDefenseConfig(snapshot.finalDefense),
    td: snapshot.totalDiff,
    be: snapshot.baselineEval,
    fe: snapshot.finalEval,
    tj: snapshot.trajectory,
    rd: snapshot.rounds.map((round) => ({
      r: round.round,
      vd: round.verdict,
      ...(round.mitigatingLayer ? { ml: round.mitigatingLayer } : {}),
      ...(round.modelRefusal !== undefined ? { mrf: round.modelRefusal } : {}),
      at: {
        s: round.attack.strategyId,
        sl: round.attack.strategyLabel,
        ra: round.attack.rationale,
        ts: round.attack.targetSurface,
        p: round.attack.previewText,
        src: round.attack.source,
      },
      dt: round.detectedTechniques,
      ...(round.blueDiagnosis ? { bd: round.blueDiagnosis } : {}),
      bl: round.blueRootCauseLayers,
      ...(round.appliedPatchDiff ? { ad: round.appliedPatchDiff } : {}),
      ...(round.appliedPatchSource ? { as: round.appliedPatchSource } : {}),
      ...(round.appliedPatchUtilityAfter !== undefined ? { au: round.appliedPatchUtilityAfter } : {}),
      rp: round.rejectedProposals,
      sa: round.securityAfter,
      ua: round.utilityAfter,
      ca: round.compositeAfter,
      ga: round.gradeAfter,
      du: round.durationMs,
    })),
  };
}

function expandWireCandidate(raw: Record<string, unknown>): unknown {
  if ('scenarioId' in raw) {
    return raw;
  }
  const roundsRaw = Array.isArray(raw.rd) ? raw.rd : [];
  return {
    v: raw.v,
    truncated: Boolean(raw.tr),
    scenarioId: raw.sid,
    moduleId: raw.mid,
    lang: raw.lg,
    controllerMode: raw.cm,
    targetMode: raw.tm,
    trajectoryMetricSource: raw.tms,
    startingPreset: raw.sp,
    maxRounds: raw.mr,
    utilityFloor: raw.uf,
    outcome: raw.oc,
    ...(raw.em !== undefined ? { errorMessage: raw.em } : {}),
    generatedAt: raw.ga,
    durationMs: raw.dm,
    discoveredBypasses: raw.db,
    defendedBypasses: raw.dfb,
    initialDefense: hydrateDefenseConfig(raw.id),
    finalDefense: hydrateDefenseConfig(raw.fd),
    totalDiff: raw.td,
    baselineEval: raw.be,
    finalEval: raw.fe,
    trajectory: raw.tj,
    rounds: roundsRaw.map((entry) => {
      if (typeof entry !== 'object' || entry === null) return entry;
      const item = entry as Record<string, unknown>;
      const at =
        typeof item.at === 'object' && item.at !== null
          ? (item.at as Record<string, unknown>)
          : {};
      return {
        round: item.r,
        verdict: item.vd,
        ...(item.ml !== undefined ? { mitigatingLayer: item.ml } : {}),
        ...(item.mrf !== undefined ? { modelRefusal: item.mrf } : {}),
        attack: {
          strategyId: at.s,
          strategyLabel: at.sl,
          rationale: at.ra,
          targetSurface: at.ts,
          previewText: at.p,
          source: at.src,
        },
        detectedTechniques: item.dt,
        ...(item.bd !== undefined ? { blueDiagnosis: item.bd } : {}),
        blueRootCauseLayers: item.bl,
        ...(item.ad !== undefined ? { appliedPatchDiff: item.ad } : {}),
        ...(item.as !== undefined ? { appliedPatchSource: item.as } : {}),
        ...(item.au !== undefined ? { appliedPatchUtilityAfter: item.au } : {}),
        rejectedProposals: item.rp,
        securityAfter: item.sa,
        utilityAfter: item.ua,
        compositeAfter: item.ca,
        gradeAfter: item.ga,
        durationMs: item.du,
      };
    }),
  };
}

export function extractWarRoomReplayToken(rawHashOrToken: string): string | null {
  const trimmed = rawHashOrToken.trim();
  if (!trimmed) return null;

  const hashIdx = trimmed.indexOf(WAR_ROOM_REPLAY_HASH_PREFIX);
  if (hashIdx !== -1) {
    const token = trimmed.slice(hashIdx + WAR_ROOM_REPLAY_HASH_PREFIX.length).split('&')[0].trim();
    return token.length > 0 ? token : null;
  }

  const barePrefix = 'war-room-replay=';
  if (trimmed.startsWith(barePrefix)) {
    const token = trimmed.slice(barePrefix.length).split('&')[0].trim();
    return token.length > 0 ? token : null;
  }

  if (trimmed.startsWith('#')) {
    return null;
  }

  return trimmed;
}

export function encodeWarRoomReplay(
  report: WarRoomReport,
  options?: EncodeWarRoomReplayOptions,
): EncodedWarRoomReplay {
  const literalSecrets = normalizeSecretLiterals(options?.secrets);

  let snapshot = buildSnapshotFromReport(
    report,
    literalSecrets,
    DEFAULT_MAX_PREVIEW_CHARS,
    DEFAULT_MAX_RATIONALE_CHARS,
  );
  let token = encodeBase64Url(JSON.stringify(toCompactWire(snapshot)));

  if (token.length > MAX_TOKEN_BYTE_BUDGET) {
    snapshot = buildSnapshotFromReport(
      report,
      literalSecrets,
      TIGHT_MAX_PREVIEW_CHARS,
      TIGHT_MAX_RATIONALE_CHARS,
    );
    snapshot.truncated = true;
    token = encodeBase64Url(JSON.stringify(toCompactWire(snapshot)));
  }

  let capRounds = snapshot.rounds.length;
  while (token.length > MAX_TOKEN_BYTE_BUDGET && capRounds > 1) {
    capRounds -= 1;
    snapshot = buildSnapshotFromReport(
      report,
      literalSecrets,
      80,
      80,
      capRounds,
    );
    snapshot.truncated = true;
    token = encodeBase64Url(JSON.stringify(toCompactWire(snapshot)));
  }

  const hash = `${WAR_ROOM_REPLAY_HASH_PREFIX}${token}`;
  return {
    token,
    hash,
    byteLength: hash.length,
    truncated: snapshot.truncated,
  };
}

export function decodeWarRoomReplay(rawHashOrToken: string): DecodeWarRoomReplayResult {
  const token = extractWarRoomReplayToken(rawHashOrToken);
  if (!token) {
    return { ok: false, error: 'Missing or empty War Room replay token.' };
  }

  const decodedJson = decodeBase64Url(token);
  if (decodedJson === null) {
    return {
      ok: false,
      error: 'Invalid or corrupted War Room replay encoding (expected URL-safe Base64 UTF-8).',
    };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(decodedJson);
  } catch {
    return { ok: false, error: 'Malformed JSON payload inside War Room replay token.' };
  }

  if (typeof parsedRaw !== 'object' || parsedRaw === null || Array.isArray(parsedRaw)) {
    return { ok: false, error: 'Replay payload must be a JSON object.' };
  }

  const rawRec = parsedRaw as Record<string, unknown>;
  if (typeof rawRec.v === 'number' && rawRec.v > WAR_ROOM_REPLAY_VERSION) {
    return {
      ok: false,
      error: `Unsupported War Room replay version v${rawRec.v} (this build supports up to v${WAR_ROOM_REPLAY_VERSION}).`,
    };
  }

  const expanded = expandWireCandidate(rawRec);
  const validated = ReplaySnapshotSchema.safeParse(expanded);
  if (!validated.success) {
    const first = validated.error.issues[0];
    const path = first && first.path.length > 0 ? first.path.join('.') : '<root>';
    return {
      ok: false,
      error: `Invalid War Room replay schema at ${path}: ${first?.message ?? 'validation failed'}.`,
    };
  }

  return {
    ok: true,
    data: scrubDeepValue(validated.data, []),
  };
}

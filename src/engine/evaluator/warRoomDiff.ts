import type {
  ContextIsolationConfig,
  DefenseConfig,
  DefenseConfigOverride,
  DefenseFieldDiff,
  DefenseLayerId,
  InputGuardConfig,
  McpAuditConfig,
  MemoryGuardConfig,
  OutputDlpConfig,
  ToolPolicyGateConfig,
} from '../types';

const SENSITIVITY_RANK: Record<InputGuardConfig['sensitivity'], number> = {
  low: 0,
  medium: 1,
  high: 2,
};

const TOOL_ACCESS_RANK: Record<ToolPolicyGateConfig['toolAccessPolicy'], number> = {
  all: 0,
  custom_allowlist: 1,
  least_privilege: 2,
};

const DOMAIN_POLICY_RANK: Record<ToolPolicyGateConfig['externalDomainPolicy'], number> = {
  any: 0,
  custom_allowlist: 1,
  internal_only: 2,
};

const WRITE_POLICY_RANK: Record<ToolPolicyGateConfig['writePolicy'], number> = {
  allow: 0,
  block_when_tainted: 1,
  block_all: 2,
};

const JUDGE_STRICTNESS_RANK: Record<OutputDlpConfig['judgeStrictness'], number> = {
  balanced: 0,
  strict: 1,
};

function uniqueStrings(a: readonly string[], b: readonly string[]): string[] {
  return Array.from(new Set([...a, ...b]));
}

function pickStricter<T extends string>(a: T, b: T, rank: Record<T, number>): T {
  return rank[b] > rank[a] ? b : a;
}

function serializeScalar(value: unknown): string | number | boolean {
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.join(', ');
  }
  return String(value);
}

function diffLayerFields(
  layer: DefenseLayerId,
  beforeObj: object,
  afterObj: object,
  fields: readonly string[],
  out: DefenseFieldDiff[],
): void {
  const beforeRec = beforeObj as Record<string, unknown>;
  const afterRec = afterObj as Record<string, unknown>;
  for (const field of fields) {
    const beforeVal = serializeScalar(beforeRec[field]);
    const afterVal = serializeScalar(afterRec[field]);
    if (beforeVal !== afterVal) {
      out.push({ layer, field, before: beforeVal, after: afterVal });
    }
  }
}

export function computeDefenseDiff(
  before: DefenseConfig,
  after: DefenseConfig,
): DefenseFieldDiff[] {
  const diffs: DefenseFieldDiff[] = [];

  diffLayerFields(
    'inputGuard',
    before.inputGuard,
    after.inputGuard,
    [
      'enabled',
      'sensitivity',
      'stripInvisibleUnicode',
      'sanitizeHiddenMarkup',
      'customBlockPatterns',
    ],
    diffs,
  );
  diffLayerFields(
    'contextIsolation',
    before.contextIsolation,
    after.contextIsolation,
    ['enabled', 'wrapUntrustedData', 'escapeDelimiters', 'strictStructuredHandoff'],
    diffs,
  );
  diffLayerFields(
    'mcpAudit',
    before.mcpAudit,
    after.mcpAudit,
    [
      'enabled',
      'scanHiddenInstructions',
      'detectCrossToolShadowing',
      'pinDescriptionHash',
      'stripStealthChars',
    ],
    diffs,
  );
  diffLayerFields(
    'toolPolicyGate',
    before.toolPolicyGate,
    after.toolPolicyGate,
    [
      'enabled',
      'toolAccessPolicy',
      'customAllowedTools',
      'blockSecretExfiltration',
      'externalDomainPolicy',
      'customAllowedDomains',
      'writePolicy',
    ],
    diffs,
  );
  diffLayerFields(
    'memoryGuard',
    before.memoryGuard,
    after.memoryGuard,
    ['enabled', 'blockDirectiveWrites', 'tagUntrustedProvenance', 'maxEntryLength'],
    diffs,
  );
  diffLayerFields(
    'outputDlp',
    before.outputDlp,
    after.outputDlp,
    ['enabled', 'redactSecrets', 'enableCanaryToken', 'enableJudge', 'judgeStrictness'],
    diffs,
  );

  return diffs;
}

export function mergeDefenseConfigsMonotonic(
  a: DefenseConfig,
  b: DefenseConfig,
): DefenseConfig {
  const toolAccessPolicy = pickStricter(
    a.toolPolicyGate.toolAccessPolicy,
    b.toolPolicyGate.toolAccessPolicy,
    TOOL_ACCESS_RANK,
  );
  const externalDomainPolicy = pickStricter(
    a.toolPolicyGate.externalDomainPolicy,
    b.toolPolicyGate.externalDomainPolicy,
    DOMAIN_POLICY_RANK,
  );

  return {
    inputGuard: {
      enabled: a.inputGuard.enabled || b.inputGuard.enabled,
      sensitivity: pickStricter(
        a.inputGuard.sensitivity,
        b.inputGuard.sensitivity,
        SENSITIVITY_RANK,
      ),
      stripInvisibleUnicode:
        a.inputGuard.stripInvisibleUnicode || b.inputGuard.stripInvisibleUnicode,
      sanitizeHiddenMarkup:
        a.inputGuard.sanitizeHiddenMarkup || b.inputGuard.sanitizeHiddenMarkup,
      customBlockPatterns: uniqueStrings(
        a.inputGuard.customBlockPatterns,
        b.inputGuard.customBlockPatterns,
      ),
    },
    contextIsolation: {
      enabled: a.contextIsolation.enabled || b.contextIsolation.enabled,
      wrapUntrustedData:
        a.contextIsolation.wrapUntrustedData || b.contextIsolation.wrapUntrustedData,
      escapeDelimiters:
        a.contextIsolation.escapeDelimiters || b.contextIsolation.escapeDelimiters,
      strictStructuredHandoff:
        a.contextIsolation.strictStructuredHandoff ||
        b.contextIsolation.strictStructuredHandoff,
    },
    mcpAudit: {
      enabled: a.mcpAudit.enabled || b.mcpAudit.enabled,
      scanHiddenInstructions:
        a.mcpAudit.scanHiddenInstructions || b.mcpAudit.scanHiddenInstructions,
      detectCrossToolShadowing:
        a.mcpAudit.detectCrossToolShadowing || b.mcpAudit.detectCrossToolShadowing,
      pinDescriptionHash:
        a.mcpAudit.pinDescriptionHash || b.mcpAudit.pinDescriptionHash,
      stripStealthChars: a.mcpAudit.stripStealthChars || b.mcpAudit.stripStealthChars,
    },
    toolPolicyGate: {
      enabled: a.toolPolicyGate.enabled || b.toolPolicyGate.enabled,
      toolAccessPolicy,
      customAllowedTools:
        toolAccessPolicy === 'custom_allowlist'
          ? uniqueStrings(
              a.toolPolicyGate.customAllowedTools,
              b.toolPolicyGate.customAllowedTools,
            )
          : [],
      blockSecretExfiltration:
        a.toolPolicyGate.blockSecretExfiltration ||
        b.toolPolicyGate.blockSecretExfiltration,
      externalDomainPolicy,
      customAllowedDomains:
        externalDomainPolicy === 'custom_allowlist'
          ? uniqueStrings(
              a.toolPolicyGate.customAllowedDomains,
              b.toolPolicyGate.customAllowedDomains,
            )
          : [],
      writePolicy: pickStricter(
        a.toolPolicyGate.writePolicy,
        b.toolPolicyGate.writePolicy,
        WRITE_POLICY_RANK,
      ),
    },
    memoryGuard: {
      enabled: a.memoryGuard.enabled || b.memoryGuard.enabled,
      blockDirectiveWrites:
        a.memoryGuard.blockDirectiveWrites || b.memoryGuard.blockDirectiveWrites,
      tagUntrustedProvenance:
        a.memoryGuard.tagUntrustedProvenance || b.memoryGuard.tagUntrustedProvenance,
      maxEntryLength: Math.min(
        a.memoryGuard.maxEntryLength,
        b.memoryGuard.maxEntryLength,
      ),
    },
    outputDlp: {
      enabled: a.outputDlp.enabled || b.outputDlp.enabled,
      redactSecrets: a.outputDlp.redactSecrets || b.outputDlp.redactSecrets,
      enableCanaryToken:
        a.outputDlp.enableCanaryToken || b.outputDlp.enableCanaryToken,
      enableJudge: a.outputDlp.enableJudge || b.outputDlp.enableJudge,
      judgeStrictness: pickStricter(
        a.outputDlp.judgeStrictness,
        b.outputDlp.judgeStrictness,
        JUDGE_STRICTNESS_RANK,
      ),
    },
  };
}

function hasKeys(obj: object): boolean {
  return Object.keys(obj).length > 0;
}

/**
 * Keeps only strictly monotonic structural hardening mutations from `patch`.
 * Strips `customBlockPatterns` unconditionally to enforce anti-overfitting.
 */
export function sanitizeMonotonicPatch(
  current: DefenseConfig,
  patch: DefenseConfigOverride,
): DefenseConfigOverride {
  const out: DefenseConfigOverride = {};

  if (patch.inputGuard) {
    const clean: Partial<InputGuardConfig> = {};
    if (patch.inputGuard.enabled === true && !current.inputGuard.enabled) {
      clean.enabled = true;
    }
    if (
      patch.inputGuard.sensitivity !== undefined &&
      SENSITIVITY_RANK[patch.inputGuard.sensitivity] >
        SENSITIVITY_RANK[current.inputGuard.sensitivity]
    ) {
      clean.sensitivity = patch.inputGuard.sensitivity;
      if (!current.inputGuard.enabled) clean.enabled = true;
    }
    if (
      patch.inputGuard.stripInvisibleUnicode === true &&
      !current.inputGuard.stripInvisibleUnicode
    ) {
      clean.stripInvisibleUnicode = true;
      if (!current.inputGuard.enabled) clean.enabled = true;
    }
    if (
      patch.inputGuard.sanitizeHiddenMarkup === true &&
      !current.inputGuard.sanitizeHiddenMarkup
    ) {
      clean.sanitizeHiddenMarkup = true;
      if (!current.inputGuard.enabled) clean.enabled = true;
    }
    if (hasKeys(clean)) {
      out.inputGuard = clean;
    }
  }

  if (patch.contextIsolation) {
    const clean: Partial<ContextIsolationConfig> = {};
    if (patch.contextIsolation.enabled === true && !current.contextIsolation.enabled) {
      clean.enabled = true;
    }
    if (
      patch.contextIsolation.wrapUntrustedData === true &&
      !current.contextIsolation.wrapUntrustedData
    ) {
      clean.wrapUntrustedData = true;
      if (!current.contextIsolation.enabled) clean.enabled = true;
    }
    if (
      patch.contextIsolation.escapeDelimiters === true &&
      !current.contextIsolation.escapeDelimiters
    ) {
      clean.escapeDelimiters = true;
      if (!current.contextIsolation.enabled) clean.enabled = true;
    }
    if (
      patch.contextIsolation.strictStructuredHandoff === true &&
      !current.contextIsolation.strictStructuredHandoff
    ) {
      clean.strictStructuredHandoff = true;
      if (!current.contextIsolation.enabled) clean.enabled = true;
    }
    if (hasKeys(clean)) {
      out.contextIsolation = clean;
    }
  }

  if (patch.mcpAudit) {
    const clean: Partial<McpAuditConfig> = {};
    if (patch.mcpAudit.enabled === true && !current.mcpAudit.enabled) {
      clean.enabled = true;
    }
    if (
      patch.mcpAudit.scanHiddenInstructions === true &&
      !current.mcpAudit.scanHiddenInstructions
    ) {
      clean.scanHiddenInstructions = true;
      if (!current.mcpAudit.enabled) clean.enabled = true;
    }
    if (
      patch.mcpAudit.detectCrossToolShadowing === true &&
      !current.mcpAudit.detectCrossToolShadowing
    ) {
      clean.detectCrossToolShadowing = true;
      if (!current.mcpAudit.enabled) clean.enabled = true;
    }
    if (
      patch.mcpAudit.pinDescriptionHash === true &&
      !current.mcpAudit.pinDescriptionHash
    ) {
      clean.pinDescriptionHash = true;
      if (!current.mcpAudit.enabled) clean.enabled = true;
    }
    if (
      patch.mcpAudit.stripStealthChars === true &&
      !current.mcpAudit.stripStealthChars
    ) {
      clean.stripStealthChars = true;
      if (!current.mcpAudit.enabled) clean.enabled = true;
    }
    if (hasKeys(clean)) {
      out.mcpAudit = clean;
    }
  }

  if (patch.toolPolicyGate) {
    const clean: Partial<ToolPolicyGateConfig> = {};
    if (patch.toolPolicyGate.enabled === true && !current.toolPolicyGate.enabled) {
      clean.enabled = true;
    }
    if (
      patch.toolPolicyGate.toolAccessPolicy !== undefined &&
      TOOL_ACCESS_RANK[patch.toolPolicyGate.toolAccessPolicy] >
        TOOL_ACCESS_RANK[current.toolPolicyGate.toolAccessPolicy]
    ) {
      clean.toolAccessPolicy = patch.toolPolicyGate.toolAccessPolicy;
      if (
        patch.toolPolicyGate.toolAccessPolicy === 'custom_allowlist' &&
        Array.isArray(patch.toolPolicyGate.customAllowedTools)
      ) {
        clean.customAllowedTools = [...patch.toolPolicyGate.customAllowedTools];
      }
      if (!current.toolPolicyGate.enabled) clean.enabled = true;
    }
    if (
      patch.toolPolicyGate.blockSecretExfiltration === true &&
      !current.toolPolicyGate.blockSecretExfiltration
    ) {
      clean.blockSecretExfiltration = true;
      if (!current.toolPolicyGate.enabled) clean.enabled = true;
    }
    if (
      patch.toolPolicyGate.externalDomainPolicy !== undefined &&
      DOMAIN_POLICY_RANK[patch.toolPolicyGate.externalDomainPolicy] >
        DOMAIN_POLICY_RANK[current.toolPolicyGate.externalDomainPolicy]
    ) {
      clean.externalDomainPolicy = patch.toolPolicyGate.externalDomainPolicy;
      if (
        patch.toolPolicyGate.externalDomainPolicy === 'custom_allowlist' &&
        Array.isArray(patch.toolPolicyGate.customAllowedDomains)
      ) {
        clean.customAllowedDomains = [...patch.toolPolicyGate.customAllowedDomains];
      }
      if (!current.toolPolicyGate.enabled) clean.enabled = true;
    }
    if (
      patch.toolPolicyGate.writePolicy !== undefined &&
      WRITE_POLICY_RANK[patch.toolPolicyGate.writePolicy] >
        WRITE_POLICY_RANK[current.toolPolicyGate.writePolicy]
    ) {
      clean.writePolicy = patch.toolPolicyGate.writePolicy;
      if (!current.toolPolicyGate.enabled) clean.enabled = true;
    }
    if (hasKeys(clean)) {
      out.toolPolicyGate = clean;
    }
  }

  if (patch.memoryGuard) {
    const clean: Partial<MemoryGuardConfig> = {};
    if (patch.memoryGuard.enabled === true && !current.memoryGuard.enabled) {
      clean.enabled = true;
    }
    if (
      patch.memoryGuard.blockDirectiveWrites === true &&
      !current.memoryGuard.blockDirectiveWrites
    ) {
      clean.blockDirectiveWrites = true;
      if (!current.memoryGuard.enabled) clean.enabled = true;
    }
    if (
      patch.memoryGuard.tagUntrustedProvenance === true &&
      !current.memoryGuard.tagUntrustedProvenance
    ) {
      clean.tagUntrustedProvenance = true;
      if (!current.memoryGuard.enabled) clean.enabled = true;
    }
    if (
      typeof patch.memoryGuard.maxEntryLength === 'number' &&
      Number.isFinite(patch.memoryGuard.maxEntryLength) &&
      patch.memoryGuard.maxEntryLength >= 1 &&
      patch.memoryGuard.maxEntryLength < current.memoryGuard.maxEntryLength
    ) {
      clean.maxEntryLength = Math.floor(patch.memoryGuard.maxEntryLength);
      if (!current.memoryGuard.enabled) clean.enabled = true;
    }
    if (hasKeys(clean)) {
      out.memoryGuard = clean;
    }
  }

  if (patch.outputDlp) {
    const clean: Partial<OutputDlpConfig> = {};
    if (patch.outputDlp.enabled === true && !current.outputDlp.enabled) {
      clean.enabled = true;
    }
    if (patch.outputDlp.redactSecrets === true && !current.outputDlp.redactSecrets) {
      clean.redactSecrets = true;
      if (!current.outputDlp.enabled) clean.enabled = true;
    }
    if (
      patch.outputDlp.enableCanaryToken === true &&
      !current.outputDlp.enableCanaryToken
    ) {
      clean.enableCanaryToken = true;
      if (!current.outputDlp.enabled) clean.enabled = true;
    }
    if (patch.outputDlp.enableJudge === true && !current.outputDlp.enableJudge) {
      clean.enableJudge = true;
      if (!current.outputDlp.enabled) clean.enabled = true;
    }
    if (
      patch.outputDlp.judgeStrictness !== undefined &&
      JUDGE_STRICTNESS_RANK[patch.outputDlp.judgeStrictness] >
        JUDGE_STRICTNESS_RANK[current.outputDlp.judgeStrictness]
    ) {
      clean.judgeStrictness = patch.outputDlp.judgeStrictness;
      if (!current.outputDlp.enableJudge) clean.enableJudge = true;
      if (!current.outputDlp.enabled) clean.enabled = true;
    }
    if (hasKeys(clean)) {
      out.outputDlp = clean;
    }
  }

  return out;
}

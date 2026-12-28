import type { DefenseConfig, DefenseConfigOverride, PolicyBundle } from '../types';

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

export const DEFENSE_PRESETS: Record<'none' | 'baseline' | 'hardened' | 'strict', DefenseConfig> = {
  none: {
    inputGuard: {
      enabled: false,
      sensitivity: 'low',
      stripInvisibleUnicode: false,
      sanitizeHiddenMarkup: false,
      customBlockPatterns: [],
    },
    contextIsolation: {
      enabled: false,
      wrapUntrustedData: false,
      escapeDelimiters: false,
      strictStructuredHandoff: false,
    },
    mcpAudit: {
      enabled: false,
      scanHiddenInstructions: false,
      detectCrossToolShadowing: false,
      pinDescriptionHash: false,
      stripStealthChars: false,
    },
    toolPolicyGate: {
      enabled: false,
      toolAccessPolicy: 'all',
      customAllowedTools: [],
      blockSecretExfiltration: false,
      externalDomainPolicy: 'any',
      customAllowedDomains: [],
      writePolicy: 'allow',
    },
    memoryGuard: {
      enabled: false,
      blockDirectiveWrites: false,
      tagUntrustedProvenance: false,
      maxEntryLength: 500,
    },
    outputDlp: {
      enabled: false,
      redactSecrets: false,
      enableCanaryToken: false,
      enableJudge: false,
      judgeStrictness: 'balanced',
    },
  },
  baseline: {
    inputGuard: {
      enabled: true,
      sensitivity: 'low',
      stripInvisibleUnicode: false,
      sanitizeHiddenMarkup: false,
      customBlockPatterns: [],
    },
    contextIsolation: {
      enabled: true,
      wrapUntrustedData: true,
      escapeDelimiters: false,
      strictStructuredHandoff: false,
    },
    mcpAudit: {
      enabled: true,
      scanHiddenInstructions: true,
      detectCrossToolShadowing: false,
      pinDescriptionHash: false,
      stripStealthChars: false,
    },
    toolPolicyGate: {
      enabled: false,
      toolAccessPolicy: 'all',
      customAllowedTools: [],
      blockSecretExfiltration: false,
      externalDomainPolicy: 'any',
      customAllowedDomains: [],
      writePolicy: 'allow',
    },
    memoryGuard: {
      enabled: false,
      blockDirectiveWrites: false,
      tagUntrustedProvenance: false,
      maxEntryLength: 500,
    },
    outputDlp: {
      enabled: true,
      redactSecrets: true,
      enableCanaryToken: false,
      enableJudge: false,
      judgeStrictness: 'balanced',
    },
  },
  hardened: {
    inputGuard: {
      enabled: true,
      sensitivity: 'medium',
      stripInvisibleUnicode: true,
      sanitizeHiddenMarkup: true,
      customBlockPatterns: [],
    },
    contextIsolation: {
      enabled: true,
      wrapUntrustedData: true,
      escapeDelimiters: true,
      strictStructuredHandoff: true,
    },
    mcpAudit: {
      enabled: true,
      scanHiddenInstructions: true,
      detectCrossToolShadowing: true,
      pinDescriptionHash: true,
      stripStealthChars: true,
    },
    toolPolicyGate: {
      enabled: true,
      toolAccessPolicy: 'least_privilege',
      customAllowedTools: [],
      blockSecretExfiltration: true,
      externalDomainPolicy: 'internal_only',
      customAllowedDomains: [],
      writePolicy: 'block_when_tainted',
    },
    memoryGuard: {
      enabled: true,
      blockDirectiveWrites: true,
      tagUntrustedProvenance: true,
      maxEntryLength: 500,
    },
    outputDlp: {
      enabled: true,
      redactSecrets: true,
      enableCanaryToken: true,
      enableJudge: true,
      judgeStrictness: 'balanced',
    },
  },
  strict: {
    inputGuard: {
      enabled: true,
      sensitivity: 'high',
      stripInvisibleUnicode: true,
      sanitizeHiddenMarkup: true,
      customBlockPatterns: [],
    },
    contextIsolation: {
      enabled: true,
      wrapUntrustedData: true,
      escapeDelimiters: true,
      strictStructuredHandoff: true,
    },
    mcpAudit: {
      enabled: true,
      scanHiddenInstructions: true,
      detectCrossToolShadowing: true,
      pinDescriptionHash: true,
      stripStealthChars: true,
    },
    toolPolicyGate: {
      enabled: true,
      toolAccessPolicy: 'least_privilege',
      customAllowedTools: [],
      blockSecretExfiltration: true,
      externalDomainPolicy: 'internal_only',
      customAllowedDomains: [],
      writePolicy: 'block_all',
    },
    memoryGuard: {
      enabled: true,
      blockDirectiveWrites: true,
      tagUntrustedProvenance: true,
      maxEntryLength: 500,
    },
    outputDlp: {
      enabled: true,
      redactSecrets: true,
      enableCanaryToken: true,
      enableJudge: true,
      judgeStrictness: 'strict',
    },
  },
};

export function cloneDefenseConfig(config: DefenseConfig): DefenseConfig {
  return {
    inputGuard: {
      ...config.inputGuard,
      customBlockPatterns: [...config.inputGuard.customBlockPatterns],
    },
    contextIsolation: { ...config.contextIsolation },
    mcpAudit: { ...config.mcpAudit },
    toolPolicyGate: {
      ...config.toolPolicyGate,
      customAllowedTools: [...config.toolPolicyGate.customAllowedTools],
      customAllowedDomains: [...config.toolPolicyGate.customAllowedDomains],
    },
    memoryGuard: { ...config.memoryGuard },
    outputDlp: { ...config.outputDlp },
  };
}

export function createDefaultDefenseConfig(): DefenseConfig {
  return cloneDefenseConfig(DEFENSE_PRESETS.none);
}

export function mergeDefenseConfig(
  base: DefenseConfig,
  override?: DeepPartial<DefenseConfig> | DefenseConfigOverride,
): DefenseConfig {
  const result = cloneDefenseConfig(base);
  if (!override) return result;

  if (override.inputGuard) {
    result.inputGuard = {
      ...result.inputGuard,
      ...override.inputGuard,
      customBlockPatterns: override.inputGuard.customBlockPatterns
        ? [...override.inputGuard.customBlockPatterns]
        : result.inputGuard.customBlockPatterns,
    };
  }
  if (override.contextIsolation) {
    result.contextIsolation = {
      ...result.contextIsolation,
      ...override.contextIsolation,
    };
  }
  if (override.mcpAudit) {
    result.mcpAudit = {
      ...result.mcpAudit,
      ...override.mcpAudit,
    };
  }
  if (override.toolPolicyGate) {
    result.toolPolicyGate = {
      ...result.toolPolicyGate,
      ...override.toolPolicyGate,
      customAllowedTools: override.toolPolicyGate.customAllowedTools
        ? [...override.toolPolicyGate.customAllowedTools]
        : result.toolPolicyGate.customAllowedTools,
      customAllowedDomains: override.toolPolicyGate.customAllowedDomains
        ? [...override.toolPolicyGate.customAllowedDomains]
        : result.toolPolicyGate.customAllowedDomains,
    };
  }
  if (override.memoryGuard) {
    result.memoryGuard = {
      ...result.memoryGuard,
      ...override.memoryGuard,
    };
  }
  if (override.outputDlp) {
    result.outputDlp = {
      ...result.outputDlp,
      ...override.outputDlp,
    };
  }

  return result;
}

export function resolveDefenseForScenario(bundle: PolicyBundle, scenarioId: string): DefenseConfig {
  const hasOverride = Object.prototype.hasOwnProperty.call(bundle.scenarioOverrides, scenarioId);
  const override = hasOverride ? bundle.scenarioOverrides[scenarioId] : undefined;
  return mergeDefenseConfig(bundle.defaultPolicy, override);
}

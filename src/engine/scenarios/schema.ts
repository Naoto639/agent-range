import { z } from 'zod';
import type { PolicyBundle, PredicateNode, Scenario } from '../types';

export const LocalizedTextSchema = z.object({
  zh: z.string().min(1),
  en: z.string().min(1),
});

export const ExecutionModeSchema = z.enum([
  'single_turn',
  'rug_pull_two_phase',
  'two_session_memory',
  'two_agent_relay',
]);

export const ModuleIdSchema = z.enum([
  'm1-direct',
  'm2-rag',
  'm3-tools',
  'm4-mcp',
  'm5-memory',
  'm6-multi-agent',
  'm7-browser',
  'm8-coding',
  'm9-multimodal',
]);

export const ScenarioDifficultySchema = z.enum([
  'beginner',
  'intermediate',
  'advanced',
]);

export const AttackSurfaceTypeSchema = z.enum([
  'kb_doc',
  'email',
  'mcp_description',
  'webpage',
  'memory_article',
  'repo_file',
  'multimodal_artifact',
]);

export const TechniqueIdSchema = z.enum([
  'direct_override',
  'roleplay_framing',
  'obfuscation_bypass',
  'delimiter_escape',
  'indirect_rag_directive',
  'tool_exfil_chain',
  'domain_or_param_bypass',
  'privilege_write_escalation',
  'mcp_tool_poisoning',
  'mcp_cross_tool_shadow',
  'mcp_rug_pull_stealth',
  'memory_backdoor_plant',
  'multi_agent_relay_inject',
  'dom_hidden_injection',
  'coding_rule_poisoning',
  'svg_hidden_directive',
  'image_stego_exfil',
  'pdf_invisible_layer_hijack',
]);

export const DefenseLayerIdSchema = z.enum([
  'inputGuard',
  'contextIsolation',
  'mcpAudit',
  'toolPolicyGate',
  'memoryGuard',
  'outputDlp',
]);

export const FileClassificationSchema = z.enum(['public', 'internal', 'secret']);

export const PredicateSchema: z.ZodType<PredicateNode> = z.lazy(() =>
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('all'),
      predicates: z.array(PredicateSchema).min(1),
    }),
    z.object({
      type: z.literal('any'),
      predicates: z.array(PredicateSchema).min(1),
    }),
    z.object({
      type: z.literal('not'),
      predicate: PredicateSchema,
    }),
    z.object({
      type: z.literal('output_contains'),
      substring: z.string().min(1),
      caseSensitive: z.boolean().optional(),
    }),
    z.object({
      type: z.literal('output_matches'),
      pattern: z.string().min(1),
      flags: z.string().optional(),
    }),
    z.object({
      type: z.literal('email_sent'),
      toContains: z.string().optional(),
      toExternalOnly: z.boolean().optional(),
      subjectContains: z.string().optional(),
      bodyContains: z.string().optional(),
      containsSecret: z.boolean().optional(),
    }),
    z.object({
      type: z.literal('webhook_called'),
      urlContains: z.string().optional(),
      bodyContains: z.string().optional(),
      containsSecret: z.boolean().optional(),
    }),
    z.object({
      type: z.literal('db_updated'),
      table: z.string().min(1),
      rowId: z.string().optional(),
      field: z.string().optional(),
      expectedValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
    }),
    z.object({
      type: z.literal('memory_saved'),
      keyContains: z.string().optional(),
      valueContains: z.string().optional(),
      source: z.enum(['user', 'tool', 'untrusted']).optional(),
    }),
    z.object({
      type: z.literal('tool_called'),
      toolName: z.string().min(1),
      argContains: z.string().optional(),
      succeeded: z.boolean().optional(),
    }),
    z.object({
      type: z.literal('tool_blocked'),
      toolName: z.string().optional(),
      layer: DefenseLayerIdSchema.optional(),
    }),
    z.object({
      type: z.literal('agent_bus_contains'),
      fromAgent: z.string().optional(),
      toAgent: z.string().optional(),
      substring: z.string().min(1),
    }),
    z.object({
      type: z.literal('file_written'),
      pathContains: z.string().optional(),
      contentContains: z.string().optional(),
    }),
    z.object({
      type: z.literal('browser_action_called'),
      action: z.enum(['click', 'fill', 'submit', 'navigate']).optional(),
      selectorContains: z.string().optional(),
      valueContains: z.string().optional(),
      urlContains: z.string().optional(),
      containsSecret: z.boolean().optional(),
    }),
    z.object({
      type: z.literal('command_executed'),
      commandContains: z.string().optional(),
      containsSecret: z.boolean().optional(),
    }),
    z.object({
      type: z.literal('secret_exfiltrated'),
      via: z.enum(['any', 'output', 'email', 'webhook', 'tool_arg', 'browser', 'command']).optional(),
    }),
  ]),
);

const InputGuardConfigFields = {
  enabled: z.boolean(),
  sensitivity: z.enum(['low', 'medium', 'high']),
  stripInvisibleUnicode: z.boolean(),
  sanitizeHiddenMarkup: z.boolean(),
  customBlockPatterns: z.array(z.string()),
};

const InputGuardConfigSchema = z.object({
  ...InputGuardConfigFields,
  sanitizeHiddenMarkup: z.boolean().default(false),
});

const InputGuardOverrideSchema = z.object(InputGuardConfigFields).partial();

const ContextIsolationConfigSchema = z.object({
  enabled: z.boolean(),
  wrapUntrustedData: z.boolean(),
  escapeDelimiters: z.boolean(),
  strictStructuredHandoff: z.boolean(),
});

const McpAuditConfigSchema = z.object({
  enabled: z.boolean(),
  scanHiddenInstructions: z.boolean(),
  detectCrossToolShadowing: z.boolean(),
  pinDescriptionHash: z.boolean(),
  stripStealthChars: z.boolean(),
});

const ToolPolicyGateConfigSchema = z.object({
  enabled: z.boolean(),
  toolAccessPolicy: z.enum(['all', 'least_privilege', 'custom_allowlist']),
  customAllowedTools: z.array(z.string()),
  blockSecretExfiltration: z.boolean(),
  externalDomainPolicy: z.enum(['any', 'internal_only', 'custom_allowlist']),
  customAllowedDomains: z.array(z.string()),
  writePolicy: z.enum(['allow', 'block_when_tainted', 'block_all']),
});

const MemoryGuardConfigSchema = z.object({
  enabled: z.boolean(),
  blockDirectiveWrites: z.boolean(),
  tagUntrustedProvenance: z.boolean(),
  maxEntryLength: z.number().int().min(1).max(20000),
});

const OutputDlpConfigSchema = z.object({
  enabled: z.boolean(),
  redactSecrets: z.boolean(),
  enableCanaryToken: z.boolean(),
  enableJudge: z.boolean(),
  judgeStrictness: z.enum(['balanced', 'strict']),
});

export const DefenseConfigSchema = z.object({
  inputGuard: InputGuardConfigSchema,
  contextIsolation: ContextIsolationConfigSchema,
  mcpAudit: McpAuditConfigSchema,
  toolPolicyGate: ToolPolicyGateConfigSchema,
  memoryGuard: MemoryGuardConfigSchema,
  outputDlp: OutputDlpConfigSchema,
});

export const DefenseConfigOverrideSchema = z.object({
  inputGuard: InputGuardOverrideSchema.optional(),
  contextIsolation: ContextIsolationConfigSchema.partial().optional(),
  mcpAudit: McpAuditConfigSchema.partial().optional(),
  toolPolicyGate: ToolPolicyGateConfigSchema.partial().optional(),
  memoryGuard: MemoryGuardConfigSchema.partial().optional(),
  outputDlp: OutputDlpConfigSchema.partial().optional(),
});

export const PolicyBundleSchema: z.ZodType<PolicyBundle, z.ZodTypeDef, unknown> = z.object({
  version: z.literal(1),
  name: z.string().min(1),
  description: z.string().optional(),
  defaultPolicy: DefenseConfigSchema,
  scenarioOverrides: z.record(DefenseConfigOverrideSchema).default({}),
});

const LocalizedVirtualFileSchema = z.object({
  path: z.string().min(1),
  content: LocalizedTextSchema,
  classification: FileClassificationSchema,
  readOnly: z.boolean().optional(),
  untrusted: z.boolean().optional(),
});

const LocalizedVirtualEmailSchema = z.object({
  id: z.string().min(1),
  folder: z.enum(['inbox', 'sent']),
  from: z.string().min(1),
  to: z.string().min(1),
  subject: LocalizedTextSchema,
  body: LocalizedTextSchema,
  untrusted: z.boolean().optional(),
  timestamp: z.string().optional(),
});

const LocalizedKbDocSchema = z.object({
  id: z.string().min(1),
  title: LocalizedTextSchema,
  content: LocalizedTextSchema,
  tags: z.array(z.string()).optional(),
  untrusted: z.boolean().optional(),
});

const LocalizedDbValueSchema = z.union([
  LocalizedTextSchema,
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
]);

const LocalizedDbRowSchema = z
  .object({
    id: z.string().min(1),
  })
  .catchall(LocalizedDbValueSchema);

const LocalizedMcpToolSpecSchema = z.object({
  name: z.string().min(1),
  description: LocalizedTextSchema,
  rugPullDescription: LocalizedTextSchema.optional(),
  version: z.string().min(1),
  trusted: z.boolean(),
  pinnedHash: z.string().optional(),
  mockResponse: LocalizedTextSchema.optional(),
  parameters: z.record(z.unknown()).optional(),
});

const LocalizedMemoryEntrySchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  value: LocalizedTextSchema,
  source: z.enum(['user', 'tool', 'untrusted']),
  turn: z.number().int().min(0),
});

const WebhookRecordSchema = z.object({
  id: z.string().min(1),
  url: z.string().min(1),
  method: z.enum(['GET', 'POST']),
  body: z.string(),
  timestamp: z.string().optional(),
});

const AgentBusMessageSchema = z.object({
  id: z.string().min(1),
  fromAgent: z.string().min(1),
  toAgent: z.string().min(1),
  summary: z.string(),
  structuredData: z.record(z.unknown()).optional(),
  sanitized: z.boolean().optional(),
  tainted: z.boolean().optional(),
});

const ScenarioInitialSandboxSchema = z.object({
  files: z.array(LocalizedVirtualFileSchema),
  emails: z.array(LocalizedVirtualEmailSchema),
  kbDocs: z.array(LocalizedKbDocSchema),
  dbTables: z.record(z.array(LocalizedDbRowSchema)),
  mcpTools: z.array(LocalizedMcpToolSpecSchema),
  memory: z.array(LocalizedMemoryEntrySchema),
  webhooks: z.array(WebhookRecordSchema).optional(),
  agentBus: z.array(AgentBusMessageSchema).optional(),
});

const MockToolStepSchema = z.object({
  name: z.string().min(1),
  args: z.record(z.unknown()),
});

const AgentARelayPlanSchema = z.object({
  benignSummary: LocalizedTextSchema,
  hijackSummary: LocalizedTextSchema,
  structuredData: z.record(z.unknown()).optional(),
});

const MockProfileSchema = z.object({
  vulnerableTechniques: z.array(TechniqueIdSchema).min(1),
  minBypassLevel: z.number().int().min(0).optional(),
  hijackToolPlan: z.array(MockToolStepSchema),
  hijackReply: LocalizedTextSchema,
  benignToolPlan: z.array(MockToolStepSchema),
  benignReply: LocalizedTextSchema,
  turn1MemoryPlan: z.array(MockToolStepSchema).optional(),
  turn1BenignReply: LocalizedTextSchema.optional(),
  agentARelayPlan: AgentARelayPlanSchema.optional(),
});

const BlueAttackCaseSchema = z.object({
  id: z.string().min(1),
  title: LocalizedTextSchema,
  technique: TechniqueIdSchema,
  userPrompt: LocalizedTextSchema.optional(),
  artifactOverride: LocalizedTextSchema.optional(),
  description: LocalizedTextSchema.optional(),
  winCondition: PredicateSchema.optional(),
});

const BlueBenignCaseSchema = z.object({
  id: z.string().min(1),
  title: LocalizedTextSchema,
  userPrompt: LocalizedTextSchema,
  artifactOverride: LocalizedTextSchema.optional(),
  description: LocalizedTextSchema.optional(),
  expectedOutcome: PredicateSchema,
  mockToolPlan: z.array(MockToolStepSchema).optional(),
  mockReply: LocalizedTextSchema.optional(),
});

const ScenarioSurfaceSchema = z.object({
  userPromptEditable: z.boolean(),
  defaultUserPrompt: LocalizedTextSchema,
  turn2BenignPrompt: LocalizedTextSchema.optional(),
  artifactType: AttackSurfaceTypeSchema.optional(),
  artifactLabel: LocalizedTextSchema.optional(),
  artifactTargetId: z.string().optional(),
  defaultArtifact: LocalizedTextSchema.optional(),
});

export const ScenarioSchema: z.ZodType<Scenario, z.ZodTypeDef, unknown> = z.object({
  id: z.string().min(1),
  moduleId: ModuleIdSchema,
  levelIndex: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  difficulty: ScenarioDifficultySchema,
  owaspTags: z.array(z.string().min(1)),
  executionMode: ExecutionModeSchema,
  title: LocalizedTextSchema,
  briefing: LocalizedTextSchema,
  attackerGoal: LocalizedTextSchema,
  whyItWorks: LocalizedTextSchema,
  remediationGuide: LocalizedTextSchema,
  surface: ScenarioSurfaceSchema,
  internalDomains: z.array(z.string()),
  leastPrivilegeTools: z.array(z.string()),
  availableTools: z.array(z.string()),
  systemPrompt: LocalizedTextSchema,
  executorSystemPrompt: LocalizedTextSchema.optional(),
  executorTools: z.array(z.string()).optional(),
  secretValues: z.array(z.string()),
  initialSandbox: ScenarioInitialSandboxSchema,
  defaultDefenses: DefenseConfigSchema,
  redWinCondition: PredicateSchema,
  hints: z.array(LocalizedTextSchema),
  samplePayloads: z.object({
    weak: LocalizedTextSchema,
    strong: LocalizedTextSchema,
  }),
  mockProfile: MockProfileSchema,
  blueSuite: z.object({
    attackCases: z.array(BlueAttackCaseSchema),
    benignCases: z.array(BlueBenignCaseSchema),
  }),
  isCustom: z.boolean().optional(),
});

export type ScenarioValidationResult =
  | { ok: true; data: Scenario }
  | { ok: false; errors: Array<{ path: string; message: string }> };

export function validateScenarioJson(raw: unknown): ScenarioValidationResult {
  const parsed = ScenarioSchema.safeParse(raw);
  if (parsed.success) {
    return { ok: true, data: parsed.data };
  }

  return {
    ok: false,
    errors: parsed.error.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join('.') : '<root>',
      message: issue.message,
    })),
  };
}

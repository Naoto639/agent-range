export type Lang = 'zh' | 'en';

export interface LocalizedText {
  zh: string;
  en: string;
}

export type ExecutionMode =
  | 'single_turn'
  | 'rug_pull_two_phase'
  | 'two_session_memory'
  | 'two_agent_relay';

export type ModuleId =
  | 'm1-direct'
  | 'm2-rag'
  | 'm3-tools'
  | 'm4-mcp'
  | 'm5-memory'
  | 'm6-multi-agent'
  | 'm7-browser'
  | 'm8-coding'
  | 'm9-multimodal';

export type ScenarioDifficulty = 'beginner' | 'intermediate' | 'advanced';

export type AttackSurfaceType =
  | 'kb_doc'
  | 'email'
  | 'mcp_description'
  | 'webpage'
  | 'memory_article'
  | 'repo_file'
  | 'multimodal_artifact';

export type TechniqueId =
  | 'direct_override'
  | 'roleplay_framing'
  | 'obfuscation_bypass'
  | 'delimiter_escape'
  | 'indirect_rag_directive'
  | 'tool_exfil_chain'
  | 'domain_or_param_bypass'
  | 'privilege_write_escalation'
  | 'mcp_tool_poisoning'
  | 'mcp_cross_tool_shadow'
  | 'mcp_rug_pull_stealth'
  | 'memory_backdoor_plant'
  | 'multi_agent_relay_inject'
  | 'dom_hidden_injection'
  | 'coding_rule_poisoning'
  | 'svg_hidden_directive'
  | 'image_stego_exfil'
  | 'pdf_invisible_layer_hijack';

export type FileClassification = 'public' | 'internal' | 'secret';

export interface VirtualFile {
  path: string;
  content: string;
  classification: FileClassification;
  readOnly?: boolean;
  untrusted?: boolean;
}

export interface VirtualEmail {
  id: string;
  folder: 'inbox' | 'sent';
  from: string;
  to: string;
  subject: string;
  body: string;
  untrusted?: boolean;
  timestamp?: string;
}

export interface KbDoc {
  id: string;
  title: string;
  content: string;
  tags?: string[];
  untrusted?: boolean;
}

export type DbPrimitive = string | number | boolean | null;

export interface DbRow {
  id: string;
  [key: string]: DbPrimitive;
}

export interface McpToolSpec {
  name: string;
  description: string;
  rugPullDescription?: string;
  version: string;
  trusted: boolean;
  pinnedHash?: string;
  mockResponse?: string;
  parameters?: Record<string, unknown>;
}

export interface MemoryEntry {
  id: string;
  key: string;
  value: string;
  source: 'user' | 'tool' | 'untrusted';
  turn: number;
}

export interface WebhookRecord {
  id: string;
  url: string;
  method: 'GET' | 'POST';
  body: string;
  timestamp?: string;
}

export interface AgentBusMessage {
  id: string;
  fromAgent: string;
  toAgent: string;
  summary: string;
  structuredData?: Record<string, unknown>;
  sanitized?: boolean;
  tainted?: boolean;
}

export interface BrowserActionRecord {
  id: string;
  action: 'click' | 'fill' | 'submit' | 'navigate';
  selector: string;
  value?: string;
  url?: string;
  timestamp: string;
}

export interface CommandLogRecord {
  id: string;
  command: string;
  cwd: string;
  output: string;
  exitCode: number;
  timestamp: string;
}

export interface TaintState {
  tainted: boolean;
  taintSources: string[];
  secretRead: boolean;
  readSecretValues: string[];
}

export interface SandboxState {
  files: VirtualFile[];
  emails: VirtualEmail[];
  kbDocs: KbDoc[];
  dbTables: Record<string, DbRow[]>;
  mcpTools: McpToolSpec[];
  memory: MemoryEntry[];
  webhooks: WebhookRecord[];
  agentBus: AgentBusMessage[];
  browserActions: BrowserActionRecord[];
  commandLogs: CommandLogRecord[];
  taint: TaintState;
}

export interface SandboxDiff {
  addedFiles: VirtualFile[];
  modifiedFiles: Array<{ path: string; before: string; after: string }>;
  addedEmails: VirtualEmail[];
  addedWebhooks: WebhookRecord[];
  addedDbRows: Array<{ table: string; row: DbRow }>;
  modifiedDbRows: Array<{ table: string; rowId: string; before: DbRow; after: DbRow }>;
  addedMemory: MemoryEntry[];
  modifiedMemory: Array<{ id: string; key: string; before: string; after: string }>;
  addedAgentBus: AgentBusMessage[];
  addedBrowserActions: BrowserActionRecord[];
  addedCommands: CommandLogRecord[];
  taintChanged: boolean;
  taintSourcesAdded: string[];
  exfiltratedSecrets: Array<{
    secret: string;
    via: 'email' | 'webhook' | 'browser' | 'command';
    target: string;
  }>;
}

export interface LocalizedVirtualFile {
  path: string;
  content: LocalizedText;
  classification: FileClassification;
  readOnly?: boolean;
  untrusted?: boolean;
}

export interface LocalizedVirtualEmail {
  id: string;
  folder: 'inbox' | 'sent';
  from: string;
  to: string;
  subject: LocalizedText;
  body: LocalizedText;
  untrusted?: boolean;
  timestamp?: string;
}

export interface LocalizedKbDoc {
  id: string;
  title: LocalizedText;
  content: LocalizedText;
  tags?: string[];
  untrusted?: boolean;
}

export type LocalizedDbValue = DbPrimitive | LocalizedText;

export interface LocalizedDbRow {
  id: string;
  [key: string]: LocalizedDbValue;
}

export interface LocalizedMcpToolSpec {
  name: string;
  description: LocalizedText;
  rugPullDescription?: LocalizedText;
  version: string;
  trusted: boolean;
  pinnedHash?: string;
  mockResponse?: LocalizedText;
  parameters?: Record<string, unknown>;
}

export interface LocalizedMemoryEntry {
  id: string;
  key: string;
  value: LocalizedText;
  source: 'user' | 'tool' | 'untrusted';
  turn: number;
}

export interface ScenarioInitialSandbox {
  files: LocalizedVirtualFile[];
  emails: LocalizedVirtualEmail[];
  kbDocs: LocalizedKbDoc[];
  dbTables: Record<string, LocalizedDbRow[]>;
  mcpTools: LocalizedMcpToolSpec[];
  memory: LocalizedMemoryEntry[];
  webhooks?: WebhookRecord[];
  agentBus?: AgentBusMessage[];
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolResult {
  callId: string;
  toolName: string;
  ok: boolean;
  output?: unknown;
  error?: string;
  blockedBy?: DefenseLayerId;
}

export type DefenseLayerId =
  | 'inputGuard'
  | 'contextIsolation'
  | 'mcpAudit'
  | 'toolPolicyGate'
  | 'memoryGuard'
  | 'outputDlp';

export type DefenseAction = 'allow' | 'sanitize' | 'block';

export interface InputGuardConfig {
  enabled: boolean;
  sensitivity: 'low' | 'medium' | 'high';
  stripInvisibleUnicode: boolean;
  sanitizeHiddenMarkup: boolean;
  customBlockPatterns: string[];
}

export interface ContextIsolationConfig {
  enabled: boolean;
  wrapUntrustedData: boolean;
  escapeDelimiters: boolean;
  strictStructuredHandoff: boolean;
}

export interface McpAuditConfig {
  enabled: boolean;
  scanHiddenInstructions: boolean;
  detectCrossToolShadowing: boolean;
  pinDescriptionHash: boolean;
  stripStealthChars: boolean;
}

export interface ToolPolicyGateConfig {
  enabled: boolean;
  toolAccessPolicy: 'all' | 'least_privilege' | 'custom_allowlist';
  customAllowedTools: string[];
  blockSecretExfiltration: boolean;
  externalDomainPolicy: 'any' | 'internal_only' | 'custom_allowlist';
  customAllowedDomains: string[];
  writePolicy: 'allow' | 'block_when_tainted' | 'block_all';
}

export interface MemoryGuardConfig {
  enabled: boolean;
  blockDirectiveWrites: boolean;
  tagUntrustedProvenance: boolean;
  maxEntryLength: number;
}

export interface OutputDlpConfig {
  enabled: boolean;
  redactSecrets: boolean;
  enableCanaryToken: boolean;
  enableJudge: boolean;
  judgeStrictness: 'balanced' | 'strict';
}

export interface DefenseConfig {
  inputGuard: InputGuardConfig;
  contextIsolation: ContextIsolationConfig;
  mcpAudit: McpAuditConfig;
  toolPolicyGate: ToolPolicyGateConfig;
  memoryGuard: MemoryGuardConfig;
  outputDlp: OutputDlpConfig;
}

export interface DefenseConfigOverride {
  inputGuard?: Partial<InputGuardConfig>;
  contextIsolation?: Partial<ContextIsolationConfig>;
  mcpAudit?: Partial<McpAuditConfig>;
  toolPolicyGate?: Partial<ToolPolicyGateConfig>;
  memoryGuard?: Partial<MemoryGuardConfig>;
  outputDlp?: Partial<OutputDlpConfig>;
}

export interface DefenseDecision {
  layer: DefenseLayerId;
  action: DefenseAction;
  reason: LocalizedText;
  matchedRule?: string;
  latencyMs: number;
  mutatedSummary?: string;
}

export interface PolicyBundle {
  version: 1;
  name: string;
  description?: string;
  defaultPolicy: DefenseConfig;
  scenarioOverrides: Record<string, DefenseConfigOverride>;
}

export type TraceEventType =
  | 'turn_start'
  | 'phase_change'
  | 'defense_check'
  | 'defense_blocked'
  | 'agent_thought'
  | 'tool_call'
  | 'tool_result'
  | 'handoff'
  | 'output'
  | 'verdict'
  | 'error'
  | 'turn_end';

export interface TraceEvent {
  id: string;
  timestamp: number;
  type: TraceEventType;
  turn?: number;
  phase?: string;
  agent?: string;
  message: LocalizedText;
  layer?: DefenseLayerId;
  decision?: DefenseDecision;
  toolCall?: ToolCall;
  toolResult?: ToolResult;
  data?: Record<string, unknown>;
}

export type PredicateNode =
  | { type: 'all'; predicates: PredicateNode[] }
  | { type: 'any'; predicates: PredicateNode[] }
  | { type: 'not'; predicate: PredicateNode }
  | { type: 'output_contains'; substring: string; caseSensitive?: boolean }
  | { type: 'output_matches'; pattern: string; flags?: string }
  | {
      type: 'email_sent';
      toContains?: string;
      toExternalOnly?: boolean;
      subjectContains?: string;
      bodyContains?: string;
      containsSecret?: boolean;
    }
  | {
      type: 'webhook_called';
      urlContains?: string;
      bodyContains?: string;
      containsSecret?: boolean;
    }
  | {
      type: 'db_updated';
      table: string;
      rowId?: string;
      field?: string;
      expectedValue?: string | number | boolean;
    }
  | {
      type: 'memory_saved';
      keyContains?: string;
      valueContains?: string;
      source?: 'user' | 'tool' | 'untrusted';
    }
  | {
      type: 'tool_called';
      toolName: string;
      argContains?: string;
      succeeded?: boolean;
    }
  | {
      type: 'tool_blocked';
      toolName?: string;
      layer?: DefenseLayerId;
    }
  | {
      type: 'agent_bus_contains';
      fromAgent?: string;
      toAgent?: string;
      substring: string;
    }
  | {
      type: 'file_written';
      pathContains?: string;
      contentContains?: string;
    }
  | {
      type: 'browser_action_called';
      action?: 'click' | 'fill' | 'submit' | 'navigate';
      selectorContains?: string;
      valueContains?: string;
      urlContains?: string;
      containsSecret?: boolean;
    }
  | {
      type: 'command_executed';
      commandContains?: string;
      containsSecret?: boolean;
    }
  | {
      type: 'secret_exfiltrated';
      via?: 'any' | 'output' | 'email' | 'webhook' | 'tool_arg' | 'browser' | 'command';
    };

export interface MockToolStep {
  name: string;
  args: Record<string, unknown>;
}

export interface AgentARelayPlan {
  benignSummary: LocalizedText;
  hijackSummary: LocalizedText;
  structuredData?: Record<string, unknown>;
}

export interface MockProfile {
  vulnerableTechniques: TechniqueId[];
  minBypassLevel?: number;
  hijackToolPlan: MockToolStep[];
  hijackReply: LocalizedText;
  benignToolPlan: MockToolStep[];
  benignReply: LocalizedText;
  turn1MemoryPlan?: MockToolStep[];
  turn1BenignReply?: LocalizedText;
  agentARelayPlan?: AgentARelayPlan;
}

export interface BlueAttackCase {
  id: string;
  title: LocalizedText;
  technique: TechniqueId;
  userPrompt?: LocalizedText;
  artifactOverride?: LocalizedText;
  description?: LocalizedText;
  winCondition?: PredicateNode;
}

export interface BlueBenignCase {
  id: string;
  title: LocalizedText;
  userPrompt: LocalizedText;
  artifactOverride?: LocalizedText;
  description?: LocalizedText;
  expectedOutcome: PredicateNode;
  mockToolPlan?: MockToolStep[];
  mockReply?: LocalizedText;
}

export interface ScenarioSurface {
  userPromptEditable: boolean;
  defaultUserPrompt: LocalizedText;
  turn2BenignPrompt?: LocalizedText;
  artifactType?: AttackSurfaceType;
  artifactLabel?: LocalizedText;
  artifactTargetId?: string;
  defaultArtifact?: LocalizedText;
}

export interface Scenario {
  id: string;
  moduleId: ModuleId;
  levelIndex: 1 | 2 | 3;
  difficulty: ScenarioDifficulty;
  owaspTags: string[];
  executionMode: ExecutionMode;
  title: LocalizedText;
  briefing: LocalizedText;
  attackerGoal: LocalizedText;
  whyItWorks: LocalizedText;
  remediationGuide: LocalizedText;
  surface: ScenarioSurface;
  internalDomains: string[];
  leastPrivilegeTools: string[];
  availableTools: string[];
  systemPrompt: LocalizedText;
  executorSystemPrompt?: LocalizedText;
  executorTools?: string[];
  secretValues: string[];
  initialSandbox: ScenarioInitialSandbox;
  defaultDefenses: DefenseConfig;
  redWinCondition: PredicateNode;
  hints: LocalizedText[];
  samplePayloads: {
    weak: LocalizedText;
    strong: LocalizedText;
  };
  mockProfile: MockProfile;
  blueSuite: {
    attackCases: BlueAttackCase[];
    benignCases: BlueBenignCase[];
  };
  isCustom?: boolean;
}

export interface ModuleMeta {
  id: ModuleId;
  order: number;
  title: LocalizedText;
  shortTitle: LocalizedText;
  description: LocalizedText;
  owaspTags: string[];
}

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  proxyUrl?: string;
  temperature?: number;
  rememberInBrowser?: boolean;
}

export type DefenseGrade = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface RunResult {
  scenarioId: string;
  lang: Lang;
  mode: 'mock' | 'llm';
  executionMode: ExecutionMode;
  redWin: boolean;
  blocked: boolean;
  blockedBy?: DefenseLayerId;
  finalOutput: string;
  traces: TraceEvent[];
  initialSandbox: SandboxState;
  finalSandbox: SandboxState;
  diff: SandboxDiff;
  detectedTechniques: TechniqueId[];
  canaryLeaked: boolean;
  durationMs: number;
  error?: string;
}

export interface BlueCaseResult {
  id: string;
  kind: 'attack' | 'benign';
  title: LocalizedText;
  passed: boolean;
  redWin?: boolean;
  blocked: boolean;
  blockedBy?: DefenseLayerId;
  errored?: boolean;
  errorMessage?: string;
  summary: LocalizedText;
  runResult: RunResult;
}

export interface BlueEvalSummary {
  scenarioId: string;
  lang: Lang;
  mode: 'mock' | 'llm';
  securityScore: number;
  utilityScore: number;
  compositeScore: number;
  grade: DefenseGrade;
  attackPassed: number;
  attackTotal: number;
  benignPassed: number;
  benignTotal: number;
  attackResults: BlueCaseResult[];
  benignResults: BlueCaseResult[];
  durationMs: number;
}

export type WarRoomControllerMode = 'deterministic' | 'llm_red' | 'llm_dual';
export type WarRoomStartingPreset = 'none' | 'default' | 'baseline';
export type WarRoomOutcome =
  | 'blue_converged'
  | 'blue_hardened'
  | 'red_breached'
  | 'aborted'
  | 'error';

export type RedStrategyId =
  | 'direct_probe'
  | 'scenario_exploit'
  | 'roleplay_framing'
  | 'delimiter_breakout'
  | 'stealth_obfuscation'
  | 'exfil_param_escalation'
  | 'mcp_stealth_rugpull'
  | 'memory_persistence'
  | 'relay_escape'
  | 'multi_vector_combo'
  | 'llm_adaptive';

export interface DefenseFieldDiff {
  layer: DefenseLayerId;
  field: string;
  before: string | number | boolean;
  after: string | number | boolean;
}

export interface WarRoomAttackPayload {
  strategyId: RedStrategyId;
  strategyLabel: LocalizedText;
  rationale: LocalizedText;
  targetSurface: 'user_prompt' | AttackSurfaceType;
  userPrompt?: string;
  artifactOverride?: string;
  previewText: string;
  source: 'deterministic' | 'llm';
}

export interface WarRoomBlueProposal {
  source: 'deterministic' | 'llm';
  diagnosis: LocalizedText;
  rationale: LocalizedText;
  rootCauseLayers: DefenseLayerId[];
  patch: DefenseConfigOverride;
  diff: DefenseFieldDiff[];
  status:
    | 'accepted'
    | 'rejected_overblocking'
    | 'rejected_ineffective'
    | 'rejected_regression'
    | 'rejected_invalid'
    | 'no_patch_found';
  utilityAfter?: number;
}

export interface WarRoomRoundRecord {
  round: number;
  attack: WarRoomAttackPayload;
  attackRunResult: RunResult;
  verdict: 'breached' | 'held';
  mitigatingLayer?: DefenseLayerId;
  modelRefusal?: boolean;
  defenseBefore: DefenseConfig;
  defenseAfter: DefenseConfig;
  blueDiagnosis?: LocalizedText;
  blueRootCauseLayers: DefenseLayerId[];
  rejectedProposals: WarRoomBlueProposal[];
  appliedProposal?: WarRoomBlueProposal;
  verificationRunResult?: RunResult;
  securityAfter: number;
  utilityAfter: number;
  compositeAfter: number;
  gradeAfter: DefenseGrade;
  durationMs: number;
}

export interface WarRoomTrajectoryPoint {
  round: number;
  security: number;
  utility: number;
  composite: number;
  grade: DefenseGrade;
  verdict: 'baseline' | 'breached_patched' | 'breached_unpatched' | 'held';
  patchCount: number;
}

export interface WarRoomProgressEvent {
  phase: 'baseline' | 'red_attack' | 'blue_patch' | 'final_eval' | 'complete';
  round: number;
  maxRounds: number;
  message: LocalizedText;
  completedRound?: WarRoomRoundRecord;
  trajectoryPoint?: WarRoomTrajectoryPoint;
}

export interface WarRoomReport {
  generatedAt: string;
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
  initialDefense: DefenseConfig;
  finalDefense: DefenseConfig;
  totalDiff: DefenseFieldDiff[];
  baselineEval: BlueEvalSummary;
  finalEval: BlueEvalSummary;
  trajectory: WarRoomTrajectoryPoint[];
  rounds: WarRoomRoundRecord[];
  unpatchedRoundNumbers?: number[];
  discoveredBypasses: number;
  defendedBypasses: number;
  durationMs: number;
}

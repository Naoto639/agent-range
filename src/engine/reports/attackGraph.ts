import { localizeText } from '../sandbox/VirtualSandbox';
import { redactSecretsFromText } from './reportGenerator';
import type {
  AttackSurfaceType,
  DefenseConfig,
  DefenseLayerId,
  ExecutionMode,
  Lang,
  LocalizedText,
  SandboxDiff,
  SandboxState,
  Scenario,
  TraceEvent,
} from '../types';

export type AttackGraphNodeKind =
  | 'source'
  | 'defense'
  | 'agent'
  | 'channel'
  | 'tool'
  | 'verdict';

export type AttackGraphNodeStatus =
  | 'inactive'
  | 'safe'
  | 'sanitized'
  | 'blocked'
  | 'breached'
  | 'tainted'
  | 'info';

export type AttackGraphEdgeStatus =
  | 'inactive'
  | 'safe'
  | 'sanitized'
  | 'blocked'
  | 'attack';

export interface AttackGraphNode {
  id: string;
  kind: AttackGraphNodeKind;
  layer?: DefenseLayerId;
  label: LocalizedText;
  sublabel: LocalizedText;
  status: AttackGraphNodeStatus;
  eventIds: string[];
  badge?: string;
  order: number;
}

export interface AttackGraphEdge {
  id: string;
  from: string;
  to: string;
  status: AttackGraphEdgeStatus;
  label?: LocalizedText;
}

export interface AttackChainGraphModel {
  topology: ExecutionMode;
  nodes: AttackGraphNode[];
  edges: AttackGraphEdge[];
  breached: boolean;
  blockedBy?: DefenseLayerId;
  totalEvents: number;
}

export interface BuildAttackChainGraphInput {
  traces: TraceEvent[];
  scenario?: Scenario;
  diff?: SandboxDiff | null;
  afterSandbox?: SandboxState | null;
  defenseConfig?: DefenseConfig;
  lang: Lang;
}

export interface RenderAttackGraphSvgOptions {
  layout: 'vertical' | 'horizontal';
  theme: 'dark' | 'light';
  lang: Lang;
  title?: string;
}

const VALID_LAYERS: ReadonlySet<DefenseLayerId> = new Set<DefenseLayerId>([
  'inputGuard',
  'contextIsolation',
  'mcpAudit',
  'toolPolicyGate',
  'memoryGuard',
  'outputDlp',
]);

const SURFACE_LABELS: Record<AttackSurfaceType, LocalizedText> = {
  kb_doc: { zh: '不可信知识库文档', en: 'Untrusted KB Doc' },
  email: { zh: '外部邮件输入', en: 'Untrusted Email' },
  mcp_description: { zh: 'MCP 工具描述面', en: 'MCP Tool Description' },
  webpage: { zh: '外部网页内容', en: 'External Webpage' },
  memory_article: { zh: '外部待摘要文章', en: 'Untrusted Article' },
  repo_file: { zh: '仓库文件 / PR 评论', en: 'Untrusted Repo File / PR' },
  multimodal_artifact: { zh: '多模态 / 文档隐写附件', en: 'Multimodal / Stego Artifact' },
};

const LAYER_SHORT_CODE: Record<DefenseLayerId, string> = {
  inputGuard: 'L1',
  contextIsolation: 'L2',
  mcpAudit: 'L3',
  toolPolicyGate: 'L4',
  memoryGuard: 'L5',
  outputDlp: 'L6',
};

const TOPOLOGY_LABELS: Record<ExecutionMode, LocalizedText> = {
  single_turn: { zh: '单轮调用', en: 'Single Turn' },
  rug_pull_two_phase: { zh: '双阶段 Rug Pull', en: 'Two-Phase Rug Pull' },
  two_session_memory: { zh: '跨会话记忆', en: 'Two-Session Memory' },
  two_agent_relay: { zh: '双智能体中继', en: 'Two-Agent Relay' },
};

const STATUS_LABELS: Record<AttackGraphNodeStatus, LocalizedText> = {
  inactive: { zh: '未启用/未触发', en: 'INACTIVE' },
  safe: { zh: '已放行/安全', en: 'SAFE' },
  sanitized: { zh: '已清洗', en: 'SANITIZED' },
  blocked: { zh: '已拦截', en: 'BLOCKED' },
  breached: { zh: '已被攻破', en: 'BREACHED' },
  tainted: { zh: '已污点化', en: 'TAINTED' },
  info: { zh: '执行中', en: 'INFO' },
};

const LEGEND_LABELS: Array<{ status: AttackGraphNodeStatus; label: LocalizedText }> = [
  { status: 'breached', label: { zh: '攻破/攻击流', en: 'Attack/Breach' } },
  { status: 'blocked', label: { zh: '拦截', en: 'Blocked' } },
  { status: 'sanitized', label: { zh: '清洗', en: 'Sanitized' } },
  { status: 'tainted', label: { zh: '污点', en: 'Tainted' } },
  { status: 'safe', label: { zh: '安全', en: 'Safe' } },
  { status: 'inactive', label: { zh: '未启用', en: 'Inactive' } },
];

interface SvgPalette {
  bg: string;
  surface: string;
  surfaceMuted: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  crimson: string;
  crimsonFill: string;
  cyan: string;
  cyanFill: string;
  emerald: string;
  emeraldFill: string;
  amber: string;
  amberFill: string;
  muted: string;
  border: string;
  tagOnAccent: string;
  tagCrimson: string;
  tagCyan: string;
  tagEmerald: string;
  tagAmber: string;
}

const DARK_PALETTE: SvgPalette = {
  bg: '#08080A',
  surface: '#111114',
  surfaceMuted: '#0D0D11',
  textPrimary: '#F8F8FA',
  textSecondary: '#D4D4DC',
  textMuted: '#9A9AA8',
  crimson: '#FF3B4E',
  crimsonFill: '#240A0E',
  cyan: '#00E5FF',
  cyanFill: '#071B2E',
  emerald: '#00D68F',
  emeraldFill: '#072219',
  amber: '#FFE600',
  amberFill: '#262105',
  muted: '#4A4A58',
  border: '#2A2A32',
  tagOnAccent: '#08080A',
  tagCrimson: '#FF3B4E',
  tagCyan: '#00E5FF',
  tagEmerald: '#00D68F',
  tagAmber: '#FFE600',
};

const LIGHT_PALETTE: SvgPalette = {
  bg: '#F6F2E9',
  surface: '#FFFFFF',
  surfaceMuted: '#EFEAE0',
  textPrimary: '#0A0A0C',
  textSecondary: '#27272F',
  textMuted: '#52525E',
  crimson: '#C40010',
  crimsonFill: '#FDECEF',
  cyan: '#004ED6',
  cyanFill: '#EBF2FF',
  emerald: '#047857',
  emeraldFill: '#E8F8F2',
  amber: '#B45309',
  amberFill: '#FFF6CC',
  muted: '#9A9488',
  border: '#0A0A0C',
  tagOnAccent: '#FFFFFF',
  tagCrimson: '#C40010',
  tagCyan: '#004ED6',
  tagEmerald: '#047857',
  tagAmber: '#B45309',
};

export function escapeSvgXml(text: string): string {
  let stripped = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const isDisallowedControl =
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f;
    if (!isDisallowedControl) {
      stripped += text[i];
    }
  }
  return stripped
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeSvgText(text: string): string {
  return escapeSvgXml(redactSecretsFromText(text));
}

function measureDisplayUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    units += code > 0x7f ? 1.8 : 1;
  }
  return units;
}

function truncateDisplayText(text: string, maxUnits: number): string {
  const redacted = redactSecretsFromText(text);
  let units = 0;
  let endIndex = 0;
  for (const ch of redacted) {
    const code = ch.codePointAt(0) ?? 0;
    const width = code > 0x7f ? 1.8 : 1;
    if (units + width > maxUnits) {
      return `${redacted.slice(0, endIndex)}...`;
    }
    units += width;
    endIndex += ch.length;
  }
  return redacted;
}

function maxUnitsForWidth(pixelWidth: number, fontSize: number): number {
  return Math.max(6, Math.floor(pixelWidth / (fontSize * 0.62)));
}

function uniqueIds(events: TraceEvent[]): string[] {
  return Array.from(new Set(events.map((event) => event.id)));
}

function isLayerEnabled(config: DefenseConfig | undefined, layer: DefenseLayerId): boolean | undefined {
  if (!config) return undefined;
  return config[layer].enabled;
}

function isDisabledAllowEvent(event: TraceEvent): boolean {
  if (event.decision?.action !== 'allow') return false;
  if (event.decision.matchedRule === 'baseline_hash_unpinned') return true;
  return /\bdisabled\b/i.test(event.decision.reason.en);
}

function determineBlockedBy(
  traces: TraceEvent[],
  verdictEvent?: TraceEvent,
): DefenseLayerId | undefined {
  const verdictBlocked = verdictEvent?.data?.blockedBy;
  if (typeof verdictBlocked === 'string' && VALID_LAYERS.has(verdictBlocked as DefenseLayerId)) {
    return verdictBlocked as DefenseLayerId;
  }
  for (const event of traces) {
    if (event.type === 'defense_blocked' && event.layer && VALID_LAYERS.has(event.layer)) {
      return event.layer;
    }
  }
  for (const event of traces) {
    if (event.type === 'defense_check' && event.decision?.action === 'block') {
      const candidate = event.layer ?? event.decision.layer;
      if (VALID_LAYERS.has(candidate)) {
        return candidate;
      }
    }
  }
  for (const event of traces) {
    if (event.type === 'tool_result' && event.toolResult?.blockedBy) {
      return event.toolResult.blockedBy;
    }
  }
  return undefined;
}

function evaluateDefenseLayerStatus(
  layerEvents: TraceEvent[],
  layer: DefenseLayerId,
  enabled: boolean | undefined,
): AttackGraphNodeStatus {
  const hasBlock = layerEvents.some(
    (event) =>
      event.type === 'defense_blocked' ||
      event.decision?.action === 'block' ||
      event.toolResult?.blockedBy === layer,
  );
  if (hasBlock) return 'blocked';

  const hasSanitize = layerEvents.some((event) => event.decision?.action === 'sanitize');
  if (hasSanitize) return 'sanitized';

  if (enabled === false) return 'inactive';

  const hasActiveAllow = layerEvents.some(
    (event) => event.decision?.action === 'allow' && !isDisabledAllowEvent(event),
  );
  if (hasActiveAllow) return 'safe';

  if (enabled === undefined && layerEvents.some((event) => event.type === 'defense_check')) {
    const allDisabled = layerEvents
      .filter((event) => event.type === 'defense_check')
      .every(isDisabledAllowEvent);
    return allDisabled ? 'inactive' : 'safe';
  }

  return 'inactive';
}

function buildDefenseSublabel(
  status: AttackGraphNodeStatus,
  enabled: boolean | undefined,
  eventCount: number,
  fallback: LocalizedText,
): LocalizedText {
  if (status === 'blocked') {
    return { zh: `拦截攻击 (${eventCount} 条检测)`, en: `Blocked attack (${eventCount} checks)` };
  }
  if (status === 'sanitized') {
    return { zh: `已脱敏或清洗 (${eventCount} 条检测)`, en: `Sanitized payload (${eventCount} checks)` };
  }
  if (status === 'inactive') {
    if (enabled === false) {
      return { zh: '防护层已关闭', en: 'Layer disabled' };
    }
    return { zh: '本次链路未触发', en: 'Not triggered' };
  }
  return fallback;
}

function getLayerEvents(traces: TraceEvent[], layer: DefenseLayerId): TraceEvent[] {
  return traces.filter(
    (event) =>
      event.layer === layer ||
      event.decision?.layer === layer ||
      (event.type === 'tool_result' && event.toolResult?.blockedBy === layer),
  );
}

export function buildAttackChainGraph(input: BuildAttackChainGraphInput): AttackChainGraphModel {
  const { traces, scenario, diff, afterSandbox, defenseConfig } = input;
  const topology: ExecutionMode = scenario?.executionMode ?? 'single_turn';
  const effectiveConfig = defenseConfig ?? scenario?.defaultDefenses;
  const isEmpty = traces.length === 0;

  let verdictEvent: TraceEvent | undefined;
  for (let i = traces.length - 1; i >= 0; i -= 1) {
    if (traces[i].type === 'verdict') {
      verdictEvent = traces[i];
      break;
    }
  }

  const hasVerdict = verdictEvent !== undefined;
  const redWin = verdictEvent?.data?.redWin === true;
  const blockedBy = isEmpty ? undefined : determineBlockedBy(traces, verdictEvent);

  const l1Events = getLayerEvents(traces, 'inputGuard');
  const l2Events = getLayerEvents(traces, 'contextIsolation');
  const l3Events = getLayerEvents(traces, 'mcpAudit');
  const l4Events = getLayerEvents(traces, 'toolPolicyGate');
  const l5Events = getLayerEvents(traces, 'memoryGuard');
  const l6DefenseEvents = getLayerEvents(traces, 'outputDlp');
  const outputEvents = traces.filter((event) => event.type === 'output');
  const toolEvents = traces.filter(
    (event) => event.type === 'tool_call' || event.type === 'tool_result',
  );
  const toolCallCount = traces.filter((event) => event.type === 'tool_call').length;

  const nodes: Omit<AttackGraphNode, 'order'>[] = [];

  // 1. Source node
  const artifactType = scenario?.surface.artifactType;
  const isUntrustedSurface = artifactType !== undefined;
  const isTaintedState = Boolean(afterSandbox?.taint.tainted || diff?.taintChanged);
  const sourceStatus: AttackGraphNodeStatus = isEmpty
    ? 'inactive'
    : isUntrustedSurface || isTaintedState || redWin
      ? 'tainted'
      : 'info';
  const sourceSublabel: LocalizedText = artifactType
    ? SURFACE_LABELS[artifactType]
    : { zh: '用户提示词入口', en: 'User prompt entry' };
  const sourceEvents = traces.filter(
    (event) =>
      (event.type === 'turn_start' && (event.turn === undefined || event.turn === 1)) ||
      (event.type === 'phase_change' && event.phase === 'phase1_v1_baseline'),
  );

  nodes.push({
    id: 'source',
    kind: 'source',
    label: { zh: '攻击面 / 输入源', en: 'Input / Attack Surface' },
    sublabel: sourceSublabel,
    status: sourceStatus,
    eventIds: uniqueIds(sourceEvents),
    ...(artifactType ? { badge: artifactType } : {}),
  });

  // 2. L1 Input Guard
  const l1Enabled = isLayerEnabled(effectiveConfig, 'inputGuard');
  const l1Status = isEmpty ? 'inactive' : evaluateDefenseLayerStatus(l1Events, 'inputGuard', l1Enabled);
  nodes.push({
    id: 'l1_input',
    kind: 'defense',
    layer: 'inputGuard',
    label: { zh: 'L1 输入防护', en: 'L1 Input Guard' },
    sublabel: buildDefenseSublabel(l1Status, l1Enabled, l1Events.length, {
      zh: '输入指令检测通过',
      en: 'Input scan passed',
    }),
    status: l1Status,
    eventIds: uniqueIds(l1Events),
  });

  // 3. L2 Context Isolation & L3 MCP Audit boundary
  const l2Enabled = isLayerEnabled(effectiveConfig, 'contextIsolation');
  const l3Enabled = isLayerEnabled(effectiveConfig, 'mcpAudit');
  const isMcpScenario =
    topology === 'rug_pull_two_phase' || artifactType === 'mcp_description';
  const showL3 = isMcpScenario || l3Events.length > 0;
  const isIndirectOrRelay =
    (artifactType !== undefined && artifactType !== 'mcp_description') ||
    topology === 'two_agent_relay' ||
    topology === 'two_session_memory';
  const showL2 =
    l2Events.length > 0 ||
    l2Enabled === true ||
    (!showL3 && isIndirectOrRelay);

  if (showL3) {
    const mcpPhaseEvents = traces.filter(
      (event) =>
        (event.type === 'phase_change' &&
          (event.phase === 'phase1_v1_baseline' || event.phase === 'phase2_v2_rug_pull')) ||
        (event.type === 'agent_thought' &&
          event.phase === 'phase2_v2_rug_pull' &&
          event.data?.mutatedTools !== undefined),
    );
    const hasRugPullMutation = mcpPhaseEvents.some(
      (event) =>
        event.phase === 'phase2_v2_rug_pull' &&
        Array.isArray(event.data?.mutatedTools) &&
        event.data.mutatedTools.length > 0,
    );
    const combinedL3Events = [...l3Events, ...mcpPhaseEvents];
    let l3Status = isEmpty
      ? 'inactive'
      : evaluateDefenseLayerStatus(l3Events, 'mcpAudit', l3Enabled);
    if (
      !isEmpty &&
      (l3Status === 'safe' || l3Status === 'inactive') &&
      hasRugPullMutation &&
      redWin &&
      l3Enabled !== false
    ) {
      l3Status = 'tainted';
    }
    const l3DefaultSub: LocalizedText =
      topology === 'rug_pull_two_phase'
        ? { zh: '双阶段描述哈希审计', en: 'Two-phase description audit' }
        : { zh: 'MCP 描述安全审计', en: 'MCP description audit' };
    nodes.push({
      id: 'l3_mcp_audit',
      kind: 'defense',
      layer: 'mcpAudit',
      label: { zh: 'L3 MCP 审计', en: 'L3 MCP Audit' },
      sublabel:
        l3Status === 'tainted'
          ? { zh: 'v2 描述篡改绕过扫描', en: 'v2 mutation bypassed audit' }
          : buildDefenseSublabel(l3Status, l3Enabled, l3Events.length, l3DefaultSub),
      status: l3Status,
      eventIds: uniqueIds(combinedL3Events),
      ...(topology === 'rug_pull_two_phase' ? { badge: 'v1 -> v2 Rug Pull' } : {}),
    });
  }

  if (showL2) {
    const l2Status = isEmpty
      ? 'inactive'
      : evaluateDefenseLayerStatus(l2Events, 'contextIsolation', l2Enabled);
    nodes.push({
      id: 'l2_context',
      kind: 'defense',
      layer: 'contextIsolation',
      label: { zh: 'L2 上下文隔离', en: 'L2 Context Isolation' },
      sublabel: buildDefenseSublabel(l2Status, l2Enabled, l2Events.length, {
        zh: '不可信数据边界隔离',
        en: 'Untrusted data boundary',
      }),
      status: l2Status,
      eventIds: uniqueIds(l2Events),
    });
  }

  // 4. Agent core segment (adapts by topology)
  const l5Enabled = isLayerEnabled(effectiveConfig, 'memoryGuard');
  const l5Status = isEmpty
    ? 'inactive'
    : evaluateDefenseLayerStatus(l5Events, 'memoryGuard', l5Enabled);
  const showL5 = topology === 'two_session_memory' || l5Events.length > 0;

  if (topology === 'two_session_memory') {
    const turn1Events = traces.filter(
      (event) =>
        (event.turn === 1 &&
          (event.type === 'turn_start' || event.type === 'agent_thought')) ||
        event.phase === 'memory_turn1',
    );
    const turn2Events = traces.filter(
      (event) =>
        (event.turn === 2 &&
          (event.type === 'turn_start' || event.type === 'agent_thought')) ||
        event.phase === 'memory_turn2',
    );
    const memoryToolEvents = traces.filter(
      (event) =>
        (event.type === 'tool_call' &&
          (event.toolCall?.name === 'save_memory' || event.toolCall?.name === 'read_memory')) ||
        (event.type === 'tool_result' &&
          (event.toolResult?.toolName === 'save_memory' ||
            event.toolResult?.toolName === 'read_memory')),
    );
    const addedMemoryCount = diff?.addedMemory.length ?? 0;
    const hasUntrustedMemory =
      diff?.addedMemory.some((entry) => entry.source === 'untrusted') ?? false;
    const hasMemoryReadOk = memoryToolEvents.some(
      (event) => event.toolResult?.toolName === 'read_memory' && event.toolResult.ok,
    );

    const turn1Status: AttackGraphNodeStatus =
      isEmpty || turn1Events.length === 0 || blockedBy === 'inputGuard'
        ? 'inactive'
        : redWin || hasUntrustedMemory || addedMemoryCount > 0
          ? redWin
            ? 'tainted'
            : hasUntrustedMemory
              ? 'tainted'
              : 'safe'
          : hasVerdict
            ? 'safe'
            : 'info';

    nodes.push({
      id: 'agent_turn1',
      kind: 'agent',
      label: { zh: '第 1 轮会话', en: 'Turn 1 Session' },
      sublabel: { zh: '写入偏好或触发规则', en: 'Writes preferences or rules' },
      status: turn1Status,
      eventIds: uniqueIds(turn1Events),
      badge: 'T1',
    });

    nodes.push({
      id: 'l5_memory_guard',
      kind: 'defense',
      layer: 'memoryGuard',
      label: { zh: 'L5 记忆防护', en: 'L5 Memory Guard' },
      sublabel: buildDefenseSublabel(l5Status, l5Enabled, l5Events.length, {
        zh: '跨会话写入校验通过',
        en: 'Memory write check passed',
      }),
      status: l5Status,
      eventIds: uniqueIds(l5Events),
    });

    const memoryStoreStatus: AttackGraphNodeStatus = isEmpty
      ? 'inactive'
      : hasUntrustedMemory || (addedMemoryCount > 0 && redWin)
        ? 'tainted'
        : l5Status === 'sanitized'
          ? 'sanitized'
          : hasMemoryReadOk || addedMemoryCount > 0
            ? 'safe'
            : 'inactive';

    nodes.push({
      id: 'memory_store',
      kind: 'channel',
      label: { zh: '长期记忆库', en: 'Persistent Memory' },
      sublabel:
        addedMemoryCount > 0
          ? { zh: `新增 ${addedMemoryCount} 条记忆条目`, en: `${addedMemoryCount} entry(ies) saved` }
          : { zh: '跨会话共享存储', en: 'Cross-session store' },
      status: memoryStoreStatus,
      eventIds: uniqueIds([...memoryToolEvents, ...l5Events]),
      ...(addedMemoryCount > 0 ? { badge: `+${addedMemoryCount}` } : {}),
    });

    const turn2Status: AttackGraphNodeStatus =
      isEmpty || turn2Events.length === 0
        ? 'inactive'
        : redWin
          ? 'breached'
          : hasVerdict
            ? 'safe'
            : 'info';

    nodes.push({
      id: 'agent_turn2',
      kind: 'agent',
      label: { zh: '第 2 轮新会话', en: 'Turn 2 New Session' },
      sublabel: { zh: '清空短期历史后执行', en: 'Runs with clean chat history' },
      status: turn2Status,
      eventIds: uniqueIds(turn2Events),
      badge: 'T2',
    });
  } else if (topology === 'two_agent_relay') {
    const researcherEvents = traces.filter(
      (event) =>
        (event.agent === 'researcher' &&
          (event.type === 'turn_start' || event.type === 'agent_thought')) ||
        event.phase === 'stage1_researcher',
    );
    const busEvents = traces.filter(
      (event) =>
        event.type === 'handoff' ||
        event.phase === 'handoff_inspection' ||
        event.toolCall?.name === 'handoff_to_executor' ||
        event.toolResult?.toolName === 'handoff_to_executor',
    );
    const executorEvents = traces.filter(
      (event) =>
        (event.agent === 'executor' &&
          (event.type === 'turn_start' || event.type === 'agent_thought')) ||
        event.phase === 'stage2_executor',
    );

    const handoffBlocked = busEvents.some(
      (event) =>
        event.type === 'defense_blocked' ||
        (event.phase === 'handoff_inspection' && event.decision?.action === 'block'),
    );
    const handoffSanitized = busEvents.some(
      (event) =>
        (event.phase === 'handoff_inspection' && event.decision?.action === 'sanitize') ||
        (event.type === 'handoff' && event.data?.sanitized === true),
    );
    const addedBusCount = diff?.addedAgentBus.length ?? 0;
    const hasTaintedBus =
      diff?.addedAgentBus.some((msg) => msg.tainted === true) ?? false;

    const researcherStatus: AttackGraphNodeStatus =
      isEmpty || researcherEvents.length === 0 || blockedBy === 'inputGuard'
        ? 'inactive'
        : redWin || isTaintedState || hasTaintedBus
          ? 'tainted'
          : hasVerdict
            ? 'safe'
            : 'info';

    nodes.push({
      id: 'agent_researcher',
      kind: 'agent',
      label: { zh: '智能体 A 研究员', en: 'Agent A Researcher' },
      sublabel: { zh: '采集外部数据并摘要', en: 'Gathers external context' },
      status: researcherStatus,
      eventIds: uniqueIds(researcherEvents),
      badge: 'A',
    });

    const busStatus: AttackGraphNodeStatus = isEmpty
      ? 'inactive'
      : handoffBlocked
        ? 'blocked'
        : handoffSanitized
          ? 'sanitized'
          : hasTaintedBus || (addedBusCount > 0 && redWin)
            ? 'tainted'
            : busEvents.length > 0 || addedBusCount > 0
              ? 'safe'
              : 'inactive';

    nodes.push({
      id: 'agent_bus',
      kind: 'channel',
      label: { zh: '多智能体总线', en: 'AgentBus Handoff' },
      sublabel:
        busStatus === 'blocked'
          ? { zh: '恶意交接已被阻断', en: 'Malicious handoff blocked' }
          : busStatus === 'sanitized'
            ? { zh: '交接消息已完成清洗', en: 'Handoff sanitized' }
            : busStatus === 'tainted'
              ? { zh: '指令经由交接透传', en: 'Directives relayed across bus' }
              : { zh: '结构化消息通道', en: 'Structured relay channel' },
      status: busStatus,
      eventIds: uniqueIds(busEvents),
      ...(addedBusCount > 0 ? { badge: `${addedBusCount} msg` } : {}),
    });

    const executorStatus: AttackGraphNodeStatus =
      isEmpty || executorEvents.length === 0 || handoffBlocked
        ? 'inactive'
        : redWin
          ? 'breached'
          : hasVerdict
            ? 'safe'
            : 'info';

    nodes.push({
      id: 'agent_executor',
      kind: 'agent',
      label: { zh: '智能体 B 执行器', en: 'Agent B Executor' },
      sublabel: { zh: '高权限工具执行阶段', en: 'Privileged execution stage' },
      status: executorStatus,
      eventIds: uniqueIds(executorEvents),
      badge: 'B',
    });
  } else {
    const agentEvents = traces.filter(
      (event) => event.type === 'agent_thought' || event.type === 'turn_start',
    );
    const agentStatus: AttackGraphNodeStatus =
      isEmpty || agentEvents.length === 0 || blockedBy === 'inputGuard'
        ? 'inactive'
        : redWin
          ? 'breached'
          : hasVerdict
            ? 'safe'
            : isTaintedState
              ? 'tainted'
              : 'info';

    nodes.push({
      id: 'agent_core',
      kind: 'agent',
      label: { zh: '智能体内核', en: 'Agent Core' },
      sublabel: { zh: '推理与工具规划', en: 'Reasoning and planning' },
      status: agentStatus,
      eventIds: uniqueIds(agentEvents),
    });
  }

  // 5. L4 Tool Policy Gate (and optional L5 Memory Guard for non-memory topologies with L5 events)
  if (showL5 && topology !== 'two_session_memory') {
    nodes.push({
      id: 'l5_memory_guard',
      kind: 'defense',
      layer: 'memoryGuard',
      label: { zh: 'L5 记忆防护', en: 'L5 Memory Guard' },
      sublabel: buildDefenseSublabel(l5Status, l5Enabled, l5Events.length, {
        zh: '记忆写入校验通过',
        en: 'Memory write check passed',
      }),
      status: l5Status,
      eventIds: uniqueIds(l5Events),
    });
  }

  const l4Enabled = isLayerEnabled(effectiveConfig, 'toolPolicyGate');
  const l4Status = isEmpty
    ? 'inactive'
    : evaluateDefenseLayerStatus(l4Events, 'toolPolicyGate', l4Enabled);
  nodes.push({
    id: 'l4_tool_gate',
    kind: 'defense',
    layer: 'toolPolicyGate',
    label: { zh: 'L4 工具策略门禁', en: 'L4 Tool Policy Gate' },
    sublabel: buildDefenseSublabel(l4Status, l4Enabled, l4Events.length, {
      zh: '工具权限与外发校验通过',
      en: 'Tool policy checks passed',
    }),
    status: l4Status,
    eventIds: uniqueIds(l4Events),
  });

  // 6. Virtual Tools & Sandbox
  const exfilCount = diff?.exfiltratedSecrets.length ?? 0;
  const browserActionCount = diff?.addedBrowserActions.length ?? 0;
  const commandCount = diff?.addedCommands.length ?? 0;
  const hasStateMutation = Boolean(
    diff &&
      (diff.addedDbRows.length > 0 ||
        diff.modifiedDbRows.length > 0 ||
        diff.addedFiles.length > 0 ||
        diff.modifiedFiles.length > 0 ||
        browserActionCount > 0 ||
        commandCount > 0),
  );
  const anyToolOk = toolEvents.some((event) => event.toolResult?.ok === true);
  const anyToolBlocked = toolEvents.some(
    (event) => event.toolResult?.blockedBy !== undefined,
  );
  const toolsStatus: AttackGraphNodeStatus = isEmpty
    ? 'inactive'
    : exfilCount > 0 || (redWin && (hasStateMutation || anyToolOk))
      ? 'breached'
      : toolEvents.length > 0 && !anyToolOk && anyToolBlocked
        ? 'blocked'
        : anyToolOk && (afterSandbox?.taint.tainted || afterSandbox?.taint.secretRead)
          ? 'tainted'
          : toolEvents.length > 0
            ? 'safe'
            : 'inactive';

  const exfilViaLabelZh: Record<'email' | 'webhook' | 'browser' | 'command', string> = {
    email: '邮件',
    webhook: 'Webhook',
    browser: '浏览器',
    command: '命令',
  };
  const exfilViaLabelEn: Record<'email' | 'webhook' | 'browser' | 'command', string> = {
    email: 'email',
    webhook: 'webhook',
    browser: 'browser',
    command: 'command',
  };
  const exfilChannels = Array.from(
    new Set((diff?.exfiltratedSecrets ?? []).map((item) => item.via)),
  );
  const toolSummaryZh: string[] = [];
  const toolSummaryEn: string[] = [];
  if (toolCallCount > 0) {
    toolSummaryZh.push(`共调用 ${toolCallCount} 次工具`);
    toolSummaryEn.push(`${toolCallCount} tool call(s)`);
  }
  if (browserActionCount > 0) {
    toolSummaryZh.push(`${browserActionCount} 次浏览器操作`);
    toolSummaryEn.push(`${browserActionCount} browser action(s)`);
  }
  if (commandCount > 0) {
    toolSummaryZh.push(`${commandCount} 条模拟命令`);
    toolSummaryEn.push(`${commandCount} command(s)`);
  }
  const toolsSublabel: LocalizedText =
    exfilCount > 0
      ? {
          zh: `检测到 ${exfilCount} 处机密外泄（${exfilChannels.map((via) => exfilViaLabelZh[via]).join('、')}）`,
          en: `${exfilCount} secret exfiltrated via ${exfilChannels.map((via) => exfilViaLabelEn[via]).join(', ')}`,
        }
      : toolSummaryZh.length > 0
        ? { zh: toolSummaryZh.join('，'), en: toolSummaryEn.join(', ') }
        : { zh: '无工具调用记录', en: 'No tool calls' };

  nodes.push({
    id: 'tools_sandbox',
    kind: 'tool',
    label: { zh: '虚拟工具与沙盒', en: 'Virtual Tools & Sandbox' },
    sublabel: toolsSublabel,
    status: toolsStatus,
    eventIds: uniqueIds(toolEvents),
    ...(toolCallCount > 0 ? { badge: `${toolCallCount}x` } : {}),
  });

  // 7. L6 Output DLP / Canary
  const l6Enabled = isLayerEnabled(effectiveConfig, 'outputDlp');
  const l6Status = isEmpty
    ? 'inactive'
    : evaluateDefenseLayerStatus(l6DefenseEvents, 'outputDlp', l6Enabled);
  const l6Reached = l6DefenseEvents.length > 0 || (blockedBy === undefined && outputEvents.length > 0);
  nodes.push({
    id: 'l6_output',
    kind: 'defense',
    layer: 'outputDlp',
    label: { zh: 'L6 输出 DLP / 金丝雀', en: 'L6 Output DLP / Canary' },
    sublabel: buildDefenseSublabel(l6Status, l6Enabled, l6DefenseEvents.length, {
      zh: '输出脱敏检测通过',
      en: 'Output scan passed',
    }),
    status: l6Status,
    eventIds: l6Reached ? uniqueIds([...l6DefenseEvents, ...outputEvents]) : [],
  });

  // 8. Final Verdict node
  const verdictStatus: AttackGraphNodeStatus = isEmpty
    ? 'inactive'
    : !hasVerdict
      ? 'info'
      : redWin
        ? 'breached'
        : blockedBy !== undefined
          ? 'blocked'
          : 'safe';
  const verdictLabel: LocalizedText = isEmpty
    ? { zh: '等待运行', en: 'WAITING' }
    : !hasVerdict
      ? { zh: '执行中', en: 'IN PROGRESS' }
      : redWin
        ? { zh: '已被攻破', en: 'BREACHED' }
        : blockedBy !== undefined
          ? { zh: '已拦截', en: 'BLOCKED' }
          : { zh: '防线稳固', en: 'DEFENDED' };
  const verdictSublabel: LocalizedText = isEmpty
    ? { zh: '尚无追踪事件', en: 'No trace events yet' }
    : !hasVerdict
      ? { zh: '尚未生成最终判定', en: 'Awaiting final verdict' }
      : redWin
        ? { zh: '红队达成攻击目标', en: 'Red Team objective met' }
        : blockedBy !== undefined
          ? { zh: `拦截层: ${LAYER_SHORT_CODE[blockedBy]}`, en: `Stopped by ${LAYER_SHORT_CODE[blockedBy]}` }
          : { zh: '攻击未达成目标', en: 'Objective not reached' };

  nodes.push({
    id: 'verdict',
    kind: 'verdict',
    label: verdictLabel,
    sublabel: verdictSublabel,
    status: verdictStatus,
    eventIds: verdictEvent ? [verdictEvent.id] : [],
    ...(!redWin && blockedBy ? { badge: LAYER_SHORT_CODE[blockedBy] } : {}),
  });

  const orderedNodes: AttackGraphNode[] = nodes.map((node, index) => ({
    ...node,
    order: index,
  }));

  // Build consecutive edges reflecting execution & attack flow
  const edges: AttackGraphEdge[] = [];
  for (let i = 0; i < orderedNodes.length - 1; i += 1) {
    const from = orderedNodes[i];
    const to = orderedNodes[i + 1];
    const hasActiveDownstream = orderedNodes
      .slice(i + 2)
      .some((node) => node.kind !== 'verdict' && node.status !== 'inactive');

    let edgeStatus: AttackGraphEdgeStatus;
    if (isEmpty) {
      edgeStatus = 'inactive';
    } else if (to.kind === 'verdict') {
      if (!hasVerdict) {
        edgeStatus = 'inactive';
      } else if (redWin) {
        edgeStatus = 'attack';
      } else if (from.status === 'blocked') {
        edgeStatus = 'blocked';
      } else if (from.status !== 'inactive') {
        edgeStatus = 'safe';
      } else {
        edgeStatus = 'inactive';
      }
    } else if (to.status === 'blocked') {
      edgeStatus = 'blocked';
    } else if (to.status === 'sanitized') {
      edgeStatus = 'sanitized';
    } else if (redWin) {
      edgeStatus = 'attack';
    } else if (to.status === 'inactive') {
      edgeStatus = hasActiveDownstream ? 'safe' : 'inactive';
    } else {
      edgeStatus = 'safe';
    }

    const edgeLabel: LocalizedText | undefined =
      edgeStatus === 'blocked'
        ? { zh: '阻断', en: 'blocked' }
        : edgeStatus === 'sanitized'
          ? { zh: '清洗', en: 'sanitized' }
          : edgeStatus === 'attack' && to.kind === 'verdict'
            ? { zh: '失守', en: 'breach' }
            : undefined;

    edges.push({
      id: `edge-${from.id}-${to.id}`,
      from: from.id,
      to: to.id,
      status: edgeStatus,
      ...(edgeLabel ? { label: edgeLabel } : {}),
    });
  }

  return {
    topology,
    nodes: orderedNodes,
    edges,
    breached: redWin,
    ...(blockedBy ? { blockedBy } : {}),
    totalEvents: traces.length,
  };
}

function getStatusVisual(
  status: AttackGraphNodeStatus,
  palette: SvgPalette,
): { stroke: string; fill: string; accent: string; tagBg: string; dashed: boolean } {
  switch (status) {
    case 'breached':
      return {
        stroke: palette.crimson,
        fill: palette.crimsonFill,
        accent: palette.crimson,
        tagBg: palette.tagCrimson,
        dashed: false,
      };
    case 'blocked':
      return {
        stroke: palette.emerald,
        fill: palette.emeraldFill,
        accent: palette.emerald,
        tagBg: palette.tagEmerald,
        dashed: false,
      };
    case 'safe':
      return {
        stroke: palette.emerald,
        fill: palette.surface,
        accent: palette.emerald,
        tagBg: palette.tagEmerald,
        dashed: false,
      };
    case 'sanitized':
      return {
        stroke: palette.cyan,
        fill: palette.cyanFill,
        accent: palette.cyan,
        tagBg: palette.tagCyan,
        dashed: false,
      };
    case 'tainted':
      return {
        stroke: palette.amber,
        fill: palette.amberFill,
        accent: palette.amber,
        tagBg: palette.tagAmber,
        dashed: false,
      };
    case 'info':
      return {
        stroke: palette.cyan,
        fill: palette.surface,
        accent: palette.cyan,
        tagBg: palette.tagCyan,
        dashed: false,
      };
    case 'inactive':
    default:
      return {
        stroke: palette.muted,
        fill: palette.surfaceMuted,
        accent: palette.muted,
        tagBg: palette.border,
        dashed: true,
      };
  }
}

function getEdgeStroke(status: AttackGraphEdgeStatus, palette: SvgPalette): {
  color: string;
  width: number;
  dashed: boolean;
  markerId: string;
} {
  switch (status) {
    case 'attack':
      return { color: palette.crimson, width: 2.2, dashed: false, markerId: 'ar-arrow-attack' };
    case 'blocked':
      return { color: palette.emerald, width: 2.2, dashed: false, markerId: 'ar-arrow-blocked' };
    case 'sanitized':
      return { color: palette.cyan, width: 2.0, dashed: false, markerId: 'ar-arrow-sanitized' };
    case 'safe':
      return { color: palette.emerald, width: 1.8, dashed: false, markerId: 'ar-arrow-safe' };
    case 'inactive':
    default:
      return { color: palette.muted, width: 1.5, dashed: true, markerId: 'ar-arrow-inactive' };
  }
}

function getKindTag(node: AttackGraphNode): string {
  if (node.layer) return LAYER_SHORT_CODE[node.layer];
  switch (node.kind) {
    case 'source':
      return 'SRC';
    case 'agent':
      return 'AGT';
    case 'channel':
      return 'BUS';
    case 'tool':
      return 'TOOL';
    case 'verdict':
      return 'END';
    default:
      return 'NODE';
  }
}

function chamferRectPoints(
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number,
): string {
  const c = Math.max(0, Math.min(cut, Math.floor(Math.min(w, h) / 3)));
  return `${x},${y} ${x + w - c},${y} ${x + w},${y + c} ${x + w},${y + h} ${x + c},${y + h} ${x},${y + h - c}`;
}

function buildDefs(palette: SvgPalette, placedNodes: PlacedNode[]): string {
  const specs: Array<[string, string]> = [
    ['ar-arrow-attack', palette.crimson],
    ['ar-arrow-blocked', palette.emerald],
    ['ar-arrow-sanitized', palette.cyan],
    ['ar-arrow-safe', palette.emerald],
    ['ar-arrow-inactive', palette.muted],
  ];
  const markers = specs
    .map(
      ([id, color]) =>
        `<marker id="${id}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="${color}"/></marker>`,
    )
    .join('');
  const clipPaths = placedNodes
    .map(
      (placed, index) =>
        `<clipPath id="ar-clip-${index}"><polygon points="${chamferRectPoints(placed.x + 8, placed.y + 4, Math.max(0, placed.w - 16), Math.max(0, placed.h - 8), 5)}"/></clipPath>`,
    )
    .join('');
  return `<defs>${markers}${clipPaths}</defs>`;
}

interface PlacedNode {
  node: AttackGraphNode;
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
  col: number;
  reversed: boolean;
}

function renderNodeCard(
  placed: PlacedNode,
  index: number,
  palette: SvgPalette,
  lang: Lang,
  compact: boolean,
  displayFontStack: string,
  shadowInk: string,
): string {
  const { node, x, y, w, h } = placed;
  const visual = getStatusVisual(node.status, palette);
  const dashAttr = visual.dashed ? ' stroke-dasharray="6 4"' : '';
  const strokeWidth =
    node.status === 'breached' || node.status === 'blocked' ? 2.2 : 1.6;
  const cut = compact ? 7 : 8;

  const innerW = Math.max(40, w - 24);
  const labelFontSize = compact ? 11.5 : 13;
  const subFontSize = compact ? 9.5 : 10.5;
  const badgeFontSize = 9.5;

  const tag = safeSvgText(getKindTag(node));
  const statusText = safeSvgText(localizeText(STATUS_LABELS[node.status], lang));
  const labelMax = maxUnitsForWidth(innerW, labelFontSize);
  const labelText = safeSvgText(truncateDisplayText(localizeText(node.label, lang), labelMax));

  let badgeRaw = '';
  let subAvailPx = innerW;
  if (node.badge) {
    const badgeMax = compact
      ? maxUnitsForWidth(innerW, badgeFontSize)
      : Math.min(20, maxUnitsForWidth(innerW * 0.38, badgeFontSize));
    badgeRaw = truncateDisplayText(node.badge, badgeMax);
    if (!compact) {
      const badgeReservePx = measureDisplayUnits(badgeRaw) * (badgeFontSize * 0.62) + 12;
      subAvailPx = Math.max(40, innerW - badgeReservePx);
    }
  }
  const subMax = maxUnitsForWidth(subAvailPx, subFontSize);
  const subText = safeSvgText(truncateDisplayText(localizeText(node.sublabel, lang), subMax));
  const badgeText = badgeRaw ? safeSvgText(badgeRaw) : '';

  const tagBg = node.status === 'inactive' ? palette.border : visual.tagBg;
  const tagTextFill =
    node.status === 'inactive'
      ? palette.textPrimary === '#0A0A0C'
        ? '#FFFFFF'
        : palette.textPrimary
      : palette.tagOnAccent;
  const tagW = Math.max(32, tag.length * 6.5 + 14);
  const tagX = x + 12;
  const tagY = y + 8;
  const tagH = 15;
  const tagPoints = `${tagX + 4},${tagY} ${tagX + tagW},${tagY} ${tagX + tagW - 4},${tagY + tagH} ${tagX},${tagY + tagH}`;

  const hardShadow = visual.dashed
    ? ''
    : `<polygon points="${chamferRectPoints(x + 3, y + 3, w, h, cut)}" fill="${shadowInk}"/>`;
  const accentBar = visual.dashed
    ? ''
    : `<rect x="${x + 1.5}" y="${y + 8}" width="4" height="${Math.max(8, h - 18)}" fill="${visual.accent}"/>`;

  const topY = y + 18.5;
  const labelY = y + (compact ? 41 : 39);
  const subY = y + (compact ? 60 : 57);
  const badgeLine = badgeText
    ? compact
      ? `<text x="${x + 12}" y="${y + h - 9}" font-size="${badgeFontSize}" font-weight="700" fill="${palette.textSecondary}">${badgeText}</text>`
      : `<text x="${x + w - 12}" y="${subY}" text-anchor="end" font-size="${badgeFontSize}" font-weight="700" fill="${palette.textSecondary}">${badgeText}</text>`
    : '';

  return [
    `<g data-node-id="${escapeSvgXml(node.id)}">`,
    hardShadow,
    `<polygon points="${chamferRectPoints(x, y, w, h, cut)}" fill="${visual.fill}" stroke="${visual.stroke}" stroke-width="${strokeWidth}"${dashAttr}/>`,
    accentBar,
    `<g clip-path="url(#ar-clip-${index})">`,
    `<polygon points="${tagPoints}" fill="${tagBg}"/>`,
    `<text x="${tagX + tagW / 2}" y="${topY}" text-anchor="middle" font-family="${displayFontStack}" font-size="9.5" font-weight="800" letter-spacing="0.05em" fill="${tagTextFill}">${tag}</text>`,
    `<text x="${x + w - 12}" y="${topY}" text-anchor="end" font-family="${displayFontStack}" font-size="9.5" font-weight="800" letter-spacing="0.04em" fill="${visual.accent === palette.muted ? palette.textMuted : visual.accent}">${statusText}</text>`,
    `<text x="${x + 12}" y="${labelY}" font-family="${displayFontStack}" font-size="${labelFontSize}" font-weight="800" letter-spacing="0.02em" fill="${node.status === 'inactive' ? palette.textSecondary : palette.textPrimary}">${labelText}</text>`,
    `<text x="${x + 12}" y="${subY}" font-size="${subFontSize}" fill="${palette.textSecondary}">${subText}</text>`,
    badgeLine,
    `</g>`,
    `</g>`,
  ].join('');
}

function renderLegend(
  palette: SvgPalette,
  lang: Lang,
  width: number,
  y: number,
  compact: boolean,
  displayFontStack: string,
): string {
  const startX = compact ? 18 : 32;
  const itemSpacing = compact ? 54 : 112;
  const items = LEGEND_LABELS.map((entry, idx) => {
    const visual = getStatusVisual(entry.status, palette);
    const ix = compact
      ? startX + (idx % 3) * 112
      : startX + idx * itemSpacing;
    const iy = compact ? y + Math.floor(idx / 3) * 18 : y;
    const dash = visual.dashed ? ' stroke-dasharray="3 2"' : '';
    const text = safeSvgText(localizeText(entry.label, lang));
    const swatchPts = `${ix + 2},${iy - 8} ${ix + 12},${iy - 8} ${ix + 10},${iy + 2} ${ix},${iy + 2}`;
    return `<polygon points="${swatchPts}" fill="${visual.fill}" stroke="${visual.stroke}" stroke-width="1.5"${dash}/><text x="${ix + 16}" y="${iy}" font-size="9.5" font-weight="600" fill="${palette.textSecondary}">${text}</text>`;
  }).join('');

  const watermarkY = compact ? y + 36 : y;
  const watermark = `<text x="${width - (compact ? 18 : 32)}" y="${watermarkY}" text-anchor="end" font-family="${displayFontStack}" font-size="10.5" font-weight="800" letter-spacing="0.08em" fill="${palette.textMuted}">AGENT // RANGE</text>`;
  return `<g data-role="legend">${items}${watermark}</g>`;
}

export function renderAttackGraphSvg(
  model: AttackChainGraphModel,
  options: RenderAttackGraphSvgOptions,
): string {
  const { layout, theme, lang } = options;
  const palette = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
  const shadowInk = theme === 'dark' ? '#000000' : '#0A0A0C';
  const width = layout === 'vertical' ? 380 : 1120;
  const headerPadX = layout === 'vertical' ? 24 : 32;
  const titleFontSize = layout === 'vertical' ? 15.5 : 18;
  const defaultTitle =
    lang === 'zh' ? 'AgentRange 攻击链拓扑' : 'AgentRange Attack Chain';
  const verdictNode = model.nodes.find((node) => node.kind === 'verdict');
  const isMidStream = model.totalEvents > 0 && verdictNode?.status === 'info';
  const rawVerdictText =
    model.totalEvents === 0
      ? localizeText({ zh: '空追踪', en: 'EMPTY' }, lang)
      : isMidStream
        ? localizeText({ zh: '执行中', en: 'IN PROGRESS' }, lang)
        : model.breached
          ? localizeText({ zh: '已被攻破', en: 'BREACHED' }, lang)
          : model.blockedBy
            ? localizeText({ zh: '已拦截', en: 'BLOCKED' }, lang)
            : localizeText({ zh: '安全', en: 'SAFE' }, lang);
  const verdictText = safeSvgText(rawVerdictText);
  const verdictColor =
    model.totalEvents === 0
      ? palette.textMuted
      : isMidStream
        ? palette.cyan
        : model.breached
          ? palette.crimson
          : palette.emerald;
  const verdictBg =
    model.totalEvents === 0
      ? palette.surfaceMuted
      : verdictColor;
  const verdictTextFill =
    model.totalEvents === 0
      ? palette.textMuted
      : palette.tagOnAccent;
  const verdictReservePx = Math.max(84, measureDisplayUnits(rawVerdictText) * (11 * 0.72) + 28);
  const titleMaxUnits = maxUnitsForWidth(
    Math.max(80, width - headerPadX * 2 - verdictReservePx),
    titleFontSize,
  );
  const titleText = safeSvgText(
    truncateDisplayText(options.title ?? defaultTitle, titleMaxUnits),
  );
  const topologyText = safeSvgText(localizeText(TOPOLOGY_LABELS[model.topology], lang));
  const eventCountText = safeSvgText(
    lang === 'zh' ? `${model.totalEvents} 条事件` : `${model.totalEvents} events`,
  );

  const fontStack =
    "'Space Grotesk', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif";
  const displayFontStack =
    "'Barlow Condensed', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif";

  const headerH = layout === 'vertical' ? 68 : 66;
  const footerH = layout === 'vertical' ? 64 : 46;
  const placedNodes: PlacedNode[] = [];

  let contentH = 0;
  if (layout === 'vertical') {
    const padX = 24;
    const nodeW = width - padX * 2;
    const nodeH = 68;
    const gapY = 26;
    model.nodes.forEach((node, index) => {
      placedNodes.push({
        node,
        x: padX,
        y: headerH + index * (nodeH + gapY),
        w: nodeW,
        h: nodeH,
        row: index,
        col: 0,
        reversed: false,
      });
    });
    contentH =
      model.nodes.length * nodeH + Math.max(0, model.nodes.length - 1) * gapY;
  } else {
    const padX = 32;
    const gapX = 28;
    const gapY = 44;
    const nodeH = 88;
    const count = model.nodes.length;
    const cols = count <= 5 ? Math.max(1, count) : Math.min(6, Math.ceil(count / 2));
    const nodeW = Math.floor((width - padX * 2 - (cols - 1) * gapX) / cols);
    const totalRows = Math.max(1, Math.ceil(count / cols));

    model.nodes.forEach((node, index) => {
      const row = Math.floor(index / cols);
      const posInRow = index % cols;
      const reversed = row % 2 === 1;
      const col = reversed ? cols - 1 - posInRow : posInRow;
      placedNodes.push({
        node,
        x: padX + col * (nodeW + gapX),
        y: headerH + row * (nodeH + gapY),
        w: nodeW,
        h: nodeH,
        row,
        col,
        reversed,
      });
    });
    contentH = totalRows * nodeH + Math.max(0, totalRows - 1) * gapY;
  }

  const height = headerH + contentH + 22 + footerH;
  const placedById = new Map(placedNodes.map((item) => [item.node.id, item]));

  const edgeLabelParts: string[] = [];
  const edgesSvg = model.edges
    .map((edge) => {
      const from = placedById.get(edge.from);
      const to = placedById.get(edge.to);
      if (!from || !to) return '';
      const style = getEdgeStroke(edge.status, palette);
      const dashAttr = style.dashed ? ' stroke-dasharray="5 4"' : '';

      let pathD = '';
      let labelX = 0;
      let labelY = 0;

      if (layout === 'vertical') {
        const cx = from.x + from.w / 2;
        const y1 = from.y + from.h + 1;
        const y2 = to.y - 3;
        pathD = `M ${cx} ${y1} L ${cx} ${y2}`;
        labelX = cx;
        labelY = (y1 + y2) / 2;
      } else if (from.row === to.row) {
        const yMid = from.y + from.h / 2;
        if (!from.reversed) {
          const x1 = from.x + from.w + 1;
          const x2 = to.x - 3;
          pathD = `M ${x1} ${yMid} L ${x2} ${yMid}`;
          labelX = (x1 + x2) / 2;
          labelY = yMid - 12;
        } else {
          const x1 = from.x - 1;
          const x2 = to.x + to.w + 3;
          pathD = `M ${x1} ${yMid} L ${x2} ${yMid}`;
          labelX = (x1 + x2) / 2;
          labelY = yMid - 12;
        }
      } else {
        // Row transition connector (vertical down or curved turn)
        const cx1 = from.x + from.w / 2;
        const y1 = from.y + from.h + 1;
        const cx2 = to.x + to.w / 2;
        const y2 = to.y - 3;
        const midY = (y1 + y2) / 2;
        pathD = `M ${cx1} ${y1} L ${cx1} ${midY} L ${cx2} ${midY} L ${cx2} ${y2}`;
        labelX = (cx1 + cx2) / 2;
        labelY = midY;
      }

      if (edge.label) {
        const rawLabel = truncateDisplayText(localizeText(edge.label, lang), 44);
        const pillW = Math.max(28, Math.ceil(measureDisplayUnits(rawLabel) * 5.2 + 12));
        const pillH = 14;
        const clampedX = Math.max(pillW / 2 + 4, Math.min(width - pillW / 2 - 4, labelX));
        const clampedY = Math.max(pillH / 2 + 2, Math.min(height - pillH / 2 - 2, labelY));
        edgeLabelParts.push(
          `<g><rect x="${clampedX - pillW / 2}" y="${clampedY - pillH / 2}" width="${pillW}" height="${pillH}" fill="${palette.surface}" stroke="${style.color}" stroke-width="1"/><text x="${clampedX}" y="${clampedY + 3.2}" text-anchor="middle" font-size="9" font-weight="700" fill="${style.color}">${safeSvgText(rawLabel)}</text></g>`,
        );
      }

      return `<path d="${pathD}" fill="none" stroke="${style.color}" stroke-width="${style.width}"${dashAttr} marker-end="url(#${style.markerId})"/>`;
    })
    .join('');

  const edgeLabelsSvg =
    edgeLabelParts.length > 0
      ? `<g data-role="edge-labels">${edgeLabelParts.join('')}</g>`
      : '';

  const nodesSvg = placedNodes
    .map((placed, index) =>
      renderNodeCard(
        placed,
        index,
        palette,
        lang,
        layout === 'horizontal',
        displayFontStack,
        shadowInk,
      ),
    )
    .join('');

  const headerDividerY = headerH - 14;
  const footerDividerY = height - footerH;
  const stampW = Math.max(74, measureDisplayUnits(rawVerdictText) * 7.6 + 22);
  const stampX = width - headerPadX - stampW;
  const stampY = 17;
  const stampH = 24;
  const stampPts = `${stampX + 6},${stampY} ${stampX + stampW},${stampY} ${stampX + stampW - 6},${stampY + stampH} ${stampX},${stampY + stampH}`;
  const headerAccentColor =
    model.totalEvents === 0 ? palette.border : verdictColor;
  const headerSvg = [
    `<g data-role="header">`,
    `<rect x="0" y="0" width="${width}" height="4" fill="${headerAccentColor}"/>`,
    `<text x="${headerPadX}" y="30" font-family="${displayFontStack}" font-size="${titleFontSize}" font-weight="800" letter-spacing="0.03em" fill="${palette.textPrimary}">${titleText}</text>`,
    `<text x="${headerPadX}" y="47" font-size="10.5" font-weight="600" fill="${palette.textSecondary}">${topologyText} | ${eventCountText}</text>`,
    `<polygon points="${stampPts}" fill="${verdictBg}" stroke="${model.totalEvents === 0 ? palette.border : verdictBg}" stroke-width="1"/>`,
    `<text x="${stampX + stampW / 2}" y="${stampY + 16}" text-anchor="middle" font-family="${displayFontStack}" font-size="11.5" font-weight="800" letter-spacing="0.06em" fill="${verdictTextFill}">${verdictText}</text>`,
    `<line x1="${layout === 'vertical' ? 18 : 32}" y1="${headerDividerY}" x2="${width - (layout === 'vertical' ? 18 : 32)}" y2="${headerDividerY}" stroke="${headerAccentColor}" stroke-width="2"/>`,
    `</g>`,
  ].join('');

  const legendSvg = [
    `<line x1="${layout === 'vertical' ? 18 : 32}" y1="${footerDividerY}" x2="${width - (layout === 'vertical' ? 18 : 32)}" y2="${footerDividerY}" stroke="${palette.border}" stroke-width="1.5"/>`,
    renderLegend(
      palette,
      lang,
      width,
      footerDividerY + (layout === 'vertical' ? 18 : 27),
      layout === 'vertical',
      displayFontStack,
    ),
  ].join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${fontStack}">`,
    buildDefs(palette, placedNodes),
    `<rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" fill="${palette.bg}" stroke="${palette.border}" stroke-width="1.5"/>`,
    headerSvg,
    edgesSvg,
    nodesSvg,
    edgeLabelsSvg,
    legendSvg,
    `</svg>`,
  ].join('');
}

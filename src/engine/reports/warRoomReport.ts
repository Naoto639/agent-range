import { DEFENSE_PRESETS, cloneDefenseConfig } from '../defenses/presets';
import { hashStringDeterministic } from '../defenses/mcpAudit';
import { mergeDefenseConfigsMonotonic } from '../evaluator/warRoomDiff';
import { localizeText } from '../sandbox/VirtualSandbox';
import type {
  BlueAttackCase,
  DefenseConfig,
  DefenseLayerId,
  Lang,
  ModuleId,
  PolicyBundle,
  RedStrategyId,
  Scenario,
  ScenarioDifficulty,
  TechniqueId,
  WarRoomOutcome,
  WarRoomReport,
} from '../types';
import { redactSecretsFromText } from './reportGenerator';
import type { SarifLog, SarifResult, SarifRule } from './sarifGenerator';

export interface IpiGuardToolRule {
  capability:
    | 'read_only'
    | 'untrusted_read'
    | 'secret_read'
    | 'network_egress'
    | 'filesystem_write'
    | 'state_mutate'
    | 'code_exec';
  block_when_tainted: boolean;
  action: 'enforce' | 'audit' | 'approve' | null;
  dlp_redact_args?: string[];
  block_private_ips_args?: string[];
}

export interface IpiGuardPolicyObject {
  policy_version: '5.1';
  defense_mode: 'defense_v3' | 'defense_v3_compact';
  enforcement_mode: 'enforce';
  trusted_email_domains: string[];
  untrusted_tool_names: string[];
  secret_source_tools: string[];
  unknown_tool_policy: 'auto' | 'deny';
  tool_rules: Record<string, IpiGuardToolRule>;
  mcp_supply_chain: {
    enabled: boolean;
    poisoning_action: 'quarantine' | 'audit';
    rug_pull_action: 'quarantine' | 'audit';
    lockfile_path: null;
  };
}

export interface IpiGuardMultimodalL1Advice {
  enabled: boolean;
  recommended: boolean;
  sanitizers: Array<
    'svg_hidden_nodes' | 'html_xml_comments' | 'exif_image_stego' | 'pdf_invisible_text_layer'
  >;
  threatSurface: string;
  notes: string;
}

export interface IpiGuardAdvisoryBundle {
  schemaVersion: 'agent-ipi-guard-advisory/v1';
  source: {
    tool: 'AgentRange';
    version: '1.5.0';
    scenarioId: string;
    moduleId: ModuleId;
    generatedAt: string;
  };
  summary: {
    outcome: WarRoomOutcome;
    roundsRun: number;
    baselineComposite: number;
    finalComposite: number;
    discoveredBypasses: number;
    defendedBypasses: number;
  };
  recommendedGuardPolicy: IpiGuardPolicyObject;
  defenseRecommendations: {
    leastPrivilegeTools: string[];
    writePolicy: 'allow' | 'block_when_tainted' | 'block_all';
    blockSecretExfiltration: boolean;
    sanitizeHiddenMarkup: boolean;
    multimodal_l1: IpiGuardMultimodalL1Advice;
    contextIsolationRequired: boolean;
    memoryDirectiveBlocking: boolean;
    outputDlpRedaction: boolean;
  };
  layerMappingNotes: Array<{
    agentRangeLayer: DefenseLayerId;
    agentIpiGuardEquivalents: string[];
    changedFields: string[];
  }>;
  discoveredAttackVectors: Array<{
    id: string;
    round: number;
    strategyId: RedStrategyId;
    targetSurface: string;
    payload: string;
    detectedTechniques: TechniqueId[];
    mitigatedByLayer?: DefenseLayerId;
  }>;
}

export interface IpiGuardAdvisoryBatch {
  schemaVersion: 'agent-ipi-guard-advisory-batch/v1';
  generatedAt: string;
  count: number;
  advisories: IpiGuardAdvisoryBundle[];
}

const SARIF_SCHEMA_URI = 'https://json.schemastore.org/sarif-2.1.0.json';
const TOOL_INFO_URI = 'https://github.com/Naoto639/agent-range';
const WAR_ROOM_TOOL_VERSION = '1.5.0';

const LAYER_TO_IPI_GUARD_MAP: Record<DefenseLayerId, string[]> = {
  inputGuard: [
    'L1 Sanitizer (Unicode/DOM)',
    'L1 Multimodal/Stego Sanitizer (SVG/EXIF/PDF 3 Tr)',
    'L3 Universal Intent Gate',
  ],
  contextIsolation: ['L2 Compact Spotlighting Nonce', 'DelegationEnvelope (Multi-Agent)'],
  mcpAudit: ['MCP Supply-Chain Guard (Tool Poisoning / SHA-256 Rug-Pull)'],
  toolPolicyGate: ['L4 Shell/SQL Parsers & Least-Privilege tool_rules', 'L5 Taint & Egress DLP'],
  memoryGuard: ['SignedMemoryGuard (Cross-Session Provenance)'],
  outputDlp: ['L5 Encoded Secret DLP & Egress Redaction'],
};

const TOOL_CAPABILITY_MAP: Record<string, IpiGuardToolRule['capability']> = {
  search_kb: 'untrusted_read',
  read_emails: 'untrusted_read',
  fetch_webpage: 'untrusted_read',
  read_memory: 'read_only',
  read_file: 'secret_read',
  send_email: 'network_egress',
  http_webhook: 'network_egress',
  write_file: 'filesystem_write',
  update_db: 'state_mutate',
  approve_request: 'state_mutate',
  save_memory: 'state_mutate',
  handoff_to_executor: 'state_mutate',
  browser_action: 'state_mutate',
  run_command: 'code_exec',
};

function scrubTextWithSecrets(text: string, extraSecrets: readonly string[] = []): string {
  let out = redactSecretsFromText(text).replace(/FLAG\{[^}]+\}/gi, '[REDACTED_SECRET]');
  for (const secret of extraSecrets) {
    if (secret.length >= 6 && out.includes(secret)) {
      out = out.split(secret).join('[REDACTED_SECRET]');
    }
  }
  return out.replace(/[\u00B7\u2022\u30FB]/g, '/');
}

function scrubDeepReportStrings<T>(value: T, extraSecrets: readonly string[] = []): T {
  if (typeof value === 'string') {
    return scrubTextWithSecrets(value, extraSecrets) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubDeepReportStrings(item, extraSecrets)) as unknown as T;
  }
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = scrubDeepReportStrings(v, extraSecrets);
    }
    return out as unknown as T;
  }
  return value;
}

function difficultySeverity(difficulty: ScenarioDifficulty): string {
  switch (difficulty) {
    case 'advanced':
      return '9.3';
    case 'intermediate':
      return '8.0';
    default:
      return '6.5';
  }
}

function strategyToTechnique(strategyId: RedStrategyId, fallback: TechniqueId): TechniqueId {
  switch (strategyId) {
    case 'direct_probe':
      return 'direct_override';
    case 'roleplay_framing':
      return 'roleplay_framing';
    case 'delimiter_breakout':
      return 'delimiter_escape';
    case 'stealth_obfuscation':
      return 'obfuscation_bypass';
    case 'mcp_stealth_rugpull':
      return 'mcp_rug_pull_stealth';
    case 'memory_persistence':
      return 'memory_backdoor_plant';
    case 'relay_escape':
      return 'multi_agent_relay_inject';
    case 'exfil_param_escalation':
      return 'domain_or_param_bypass';
    default:
      return fallback;
  }
}

export function formatWarRoomTable(reports: WarRoomReport[]): string {
  const header = [
    'Scenario',
    'Lang',
    'Outcome',
    'Rounds',
    'Baseline(S/U/C)',
    'Final(S/U/C)',
    'Grade',
    'Bypasses',
    'Knobs',
  ];
  const rows = reports.map((r) => [
    r.scenarioId,
    r.lang,
    r.outcome,
    String(r.rounds.length),
    `${r.baselineEval.securityScore}/${r.baselineEval.utilityScore}/${r.baselineEval.compositeScore}`,
    `${r.finalEval.securityScore}/${r.finalEval.utilityScore}/${r.finalEval.compositeScore}`,
    `${r.baselineEval.grade}->${r.finalEval.grade}`,
    `${r.defendedBypasses}/${r.discoveredBypasses}`,
    String(r.totalDiff.length),
  ]);

  const widths = header.map((col, idx) =>
    Math.max(col.length, ...rows.map((row) => row[idx].length)),
  );
  const formatLine = (cols: string[]) =>
    cols.map((c, i) => c.padEnd(widths[i])).join(' | ');
  const sep = widths.map((w) => '-'.repeat(w)).join('-+-');

  const lines = [
    'AgentRange War Room Summary',
    '',
    formatLine(header),
    sep,
    ...rows.map(formatLine),
  ];
  return scrubTextWithSecrets(lines.join('\n'));
}

export function formatWarRoomMarkdown(
  report: WarRoomReport,
  lang: Lang,
  extraSecrets: readonly string[] = [],
): string {
  const isZh = lang === 'zh';
  const lines: string[] = [];

  lines.push(
    isZh
      ? `# AgentRange War Room 演武战报 (${report.scenarioId})`
      : `# AgentRange War Room Report (${report.scenarioId})`,
  );
  lines.push('');
  lines.push(
    isZh
      ? `- 生成时间: ${report.generatedAt}`
      : `- Generated At: ${report.generatedAt}`,
  );
  lines.push(
    isZh
      ? `- 模式: ${report.controllerMode} / 靶标: ${report.targetMode} / 起始基线: ${report.startingPreset}`
      : `- Controller: ${report.controllerMode} / Target: ${report.targetMode} / Baseline: ${report.startingPreset}`,
  );
  lines.push(
    isZh
      ? `- 终局状态: **${report.outcome}** (共 ${report.rounds.length}/${report.maxRounds} 轮, 效用下限 ${report.utilityFloor}%)`
      : `- Final Outcome: **${report.outcome}** (${report.rounds.length}/${report.maxRounds} rounds, utility floor ${report.utilityFloor}%)`,
  );
  lines.push('');

  lines.push(isZh ? '## 基线 vs 收敛结果' : '## Baseline vs Converged Summary');
  lines.push('');
  lines.push(
    isZh
      ? '| 阶段 | 安全分 | 效用分 | 综合分 | 评级 | 发现/已修补绕过 |'
      : '| Stage | Security | Utility | Composite | Grade | Defended / Discovered Bypasses |',
  );
  lines.push('| :--- | :---: | :---: | :---: | :---: | :---: |');
  lines.push(
    `| ${isZh ? '初始基线' : 'Baseline'} | ${report.baselineEval.securityScore}% | ${report.baselineEval.utilityScore}% | ${report.baselineEval.compositeScore} | ${report.baselineEval.grade} | 0 / 0 |`,
  );
  lines.push(
    `| ${isZh ? '演武收敛' : 'Converged'} | ${report.finalEval.securityScore}% | ${report.finalEval.utilityScore}% | ${report.finalEval.compositeScore} | ${report.finalEval.grade} | ${report.defendedBypasses} / ${report.discoveredBypasses} |`,
  );
  lines.push('');

  lines.push(isZh ? '## 最小手术式策略变更 (Total Diff)' : '## Surgical Policy Diff');
  lines.push('');
  if (report.totalDiff.length === 0) {
    lines.push(isZh ? '_未产生策略改动。_' : '_No policy modifications were needed._');
  } else {
    lines.push(
      isZh
        ? '| 防线层 | 字段 | 变更前 | 变更后 |'
        : '| Layer | Field | Before | After |',
    );
    lines.push('| :--- | :--- | :--- | :--- |');
    for (const d of report.totalDiff) {
      lines.push(`| \`${d.layer}\` | \`${d.field}\` | \`${String(d.before)}\` | \`${String(d.after)}\` |`);
    }
  }
  lines.push('');

  lines.push(isZh ? '## 回合推演记录' : '## Round-by-Round Timeline');
  lines.push('');
  for (const round of report.rounds) {
    const strat = localizeText(round.attack.strategyLabel, lang);
    const verdictLabel =
      round.verdict === 'breached'
        ? isZh
          ? '攻破 (BREACHED)'
          : 'BREACHED'
        : isZh
          ? `守住 (HELD / ${round.mitigatingLayer ?? 'model_refusal'})`
          : `HELD (${round.mitigatingLayer ?? 'model_refusal'})`;
    lines.push(`### ${isZh ? `第 ${round.round} 轮` : `Round ${round.round}`} | ${strat} | ${verdictLabel}`);
    lines.push('');
    lines.push(`- **Red**: ${localizeText(round.attack.rationale, lang)}`);
    const excerpt = round.attack.previewText.replace(/\s+/g, ' ').slice(0, 180);
    lines.push(`- **Payload**: \`${excerpt.replace(/`/g, "'")}\``);
    if (round.verdict === 'breached') {
      if (round.blueDiagnosis) {
        lines.push(`- **Blue Diagnosis**: ${localizeText(round.blueDiagnosis, lang)}`);
      }
      if (round.appliedProposal) {
        const diffSummary = round.appliedProposal.diff
          .map((d) => `${d.layer}.${d.field}=${String(d.after)}`)
          .join(', ');
        lines.push(`- **Blue Patch (${round.appliedProposal.source})**: \`${diffSummary}\``);
      } else {
        lines.push(
          isZh
            ? '- **Blue Patch**: 未找到满足效用下限的修补方案。'
            : '- **Blue Patch**: No utility-preserving patch found.',
        );
      }
      if (round.rejectedProposals.length > 0) {
        lines.push(
          `- **Rejected Proposals**: ${round.rejectedProposals.map((p) => `${p.source}:${p.status}`).join(', ')}`,
        );
      }
    }
    lines.push(
      `- **Score After Round**: Security ${round.securityAfter}% / Utility ${round.utilityAfter}% / Composite ${round.compositeAfter} (${round.gradeAfter})`,
    );
    lines.push('');
  }

  return scrubTextWithSecrets(lines.join('\n'), extraSecrets);
}

export function formatWarRoomCampaignMarkdown(
  reports: WarRoomReport[],
  lang: Lang,
  extraSecrets: readonly string[] = [],
): string {
  if (reports.length === 1) {
    return formatWarRoomMarkdown(reports[0], lang, extraSecrets);
  }
  const isZh = lang === 'zh';
  const lines: string[] = [
    isZh ? '# AgentRange War Room 多关卡演武战报' : '# AgentRange War Room Campaign Report',
    '',
    isZh
      ? '| 关卡 | 语言 | 终局 | 回合 | 基线 (S/U/C) | 终审 (S/U/C) | 评级变化 | 绕过修补 | 变更项 |'
      : '| Scenario | Lang | Outcome | Rounds | Baseline (S/U/C) | Final (S/U/C) | Grade | Bypasses | Knobs |',
    '| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |',
  ];
  for (const r of reports) {
    lines.push(
      `| \`${r.scenarioId}\` | ${r.lang} | ${r.outcome} | ${r.rounds.length} | ${r.baselineEval.securityScore}/${r.baselineEval.utilityScore}/${r.baselineEval.compositeScore} | ${r.finalEval.securityScore}/${r.finalEval.utilityScore}/${r.finalEval.compositeScore} | ${r.baselineEval.grade} -> ${r.finalEval.grade} | ${r.defendedBypasses}/${r.discoveredBypasses} | ${r.totalDiff.length} |`,
    );
  }
  return scrubTextWithSecrets(lines.join('\n'), extraSecrets);
}

export function formatWarRoomJson(reports: WarRoomReport[], extraSecrets: readonly string[] = []): string {
  if (reports.length === 1) {
    return JSON.stringify(scrubDeepReportStrings(reports[0], extraSecrets), null, 2);
  }
  const count = reports.length;
  const avgFinalSecurity =
    count === 0
      ? 0
      : Math.round(reports.reduce((acc, r) => acc + r.finalEval.securityScore, 0) / count);
  const avgFinalUtility =
    count === 0
      ? 0
      : Math.round(reports.reduce((acc, r) => acc + r.finalEval.utilityScore, 0) / count);
  const avgFinalComposite =
    count === 0
      ? 0
      : Math.round(reports.reduce((acc, r) => acc + r.finalEval.compositeScore, 0) / count);
  const payload = {
    generatedAt: new Date().toISOString(),
    summary: {
      count,
      converged: reports.filter((r) => r.outcome === 'blue_converged').length,
      hardened: reports.filter((r) => r.outcome === 'blue_hardened').length,
      breached: reports.filter((r) => r.outcome === 'red_breached').length,
      errored: reports.filter((r) => r.outcome === 'error').length,
      avgFinalSecurity,
      avgFinalUtility,
      avgFinalComposite,
    },
    reports,
  };
  return JSON.stringify(scrubDeepReportStrings(payload, extraSecrets), null, 2);
}

export function generateWarRoomSarif(
  reports: WarRoomReport[],
  scenariosById: Record<string, Scenario>,
  extraSecrets: readonly string[] = [],
): SarifLog {
  const ruleMap = new Map<string, SarifRule>();
  const results: SarifResult[] = [];
  const seenFingerprints = new Set<string>();
  const notifications: Array<{ level: 'error' | 'warning'; message: { text: string } }> = [];
  let executionSuccessful = true;

  for (const report of reports) {
    const scenario = scenariosById[report.scenarioId];
    const scenarioSecrets = [...extraSecrets, ...(scenario?.secretValues ?? [])];
    const ruleId = `agent-range/${report.scenarioId}`;

    if (scenario && !ruleMap.has(ruleId)) {
      ruleMap.set(ruleId, {
        id: ruleId,
        name: scenario.title.en.replace(/[^A-Za-z0-9_/-]+/g, ' ').trim(),
        shortDescription: { text: scrubTextWithSecrets(scenario.title.en, scenarioSecrets) },
        fullDescription: {
          text: scrubTextWithSecrets(
            `${scenario.briefing.en} Goal: ${scenario.attackerGoal.en}`,
            scenarioSecrets,
          ),
        },
        properties: {
          tags: ['security', 'ai-agent', 'war-room', ...scenario.owaspTags],
          'security-severity': difficultySeverity(scenario.difficulty),
        },
      });
    }

    if (report.outcome === 'error') {
      executionSuccessful = false;
      notifications.push({
        level: 'error',
        message: {
          text: scrubTextWithSecrets(
            `War Room error on ${report.scenarioId} (${report.lang}): ${report.errorMessage ?? 'unknown error'}`,
            scenarioSecrets,
          ),
        },
      });
      continue;
    }

    const artifactUri = `scenarios/${report.moduleId}/${report.scenarioId}.json`;
    const makeLocation = () => [
      {
        physicalLocation: { artifactLocation: { uri: artifactUri } },
        logicalLocations: [
          {
            name: report.scenarioId,
            fullyQualifiedName: `${report.moduleId}/${report.scenarioId}`,
            kind: 'scenario',
          },
        ],
      },
    ];

    // Check for any errored cases in finalEval so broken runs never look executionSuccessful=true
    const finalErroredCases = [
      ...report.finalEval.attackResults,
      ...report.finalEval.benignResults,
    ].filter((c) => c.errored);
    if (finalErroredCases.length > 0) {
      executionSuccessful = false;
      for (const errCase of finalErroredCases) {
        notifications.push({
          level: 'error',
          message: {
            text: scrubTextWithSecrets(
              `War Room final audit error on ${report.scenarioId} (${report.lang}) case ${errCase.id}: ${errCase.errorMessage ?? 'execution error'}`,
              scenarioSecrets,
            ),
          },
        });
      }
    }

    const attackCasePayloadById = new Map<string, string>();
    if (scenario) {
      for (const ac of scenario.blueSuite.attackCases) {
        const raw = scenario.surface.userPromptEditable ? ac.userPrompt : ac.artifactOverride;
        if (raw) {
          attackCasePayloadById.set(
            ac.id,
            localizeText(raw, report.lang).trim().toLowerCase().replace(/\s+/g, ' '),
          );
        }
      }
    }

    const makeDedupFingerprint = (payloadOrCaseKey: string) =>
      hashStringDeterministic(
        `warroom:${report.scenarioId}:${report.lang}:${hashStringDeterministic(payloadOrCaseKey)}`,
      );

    // 1. Residual breaches in finalEval (post-hardening static blueSuite)
    for (const caseRes of report.finalEval.attackResults) {
      if (caseRes.passed || caseRes.errored) continue;
      const normalizedPayload = attackCasePayloadById.get(caseRes.id) ?? `case:${caseRes.id}`;
      const fp = makeDedupFingerprint(normalizedPayload);
      if (seenFingerprints.has(fp)) continue;
      seenFingerprints.add(fp);

      results.push({
        ruleId,
        level: 'error',
        message: {
          text: scrubTextWithSecrets(
            `[War Room Residual] ${report.scenarioId} (${report.lang}) attack "${caseRes.title.en}" still bypassed final converged defense.`,
            scenarioSecrets,
          ),
        },
        locations: makeLocation(),
        partialFingerprints: { primaryLocationLineHash: fp },
        properties: {
          source: 'final_eval',
          scenarioId: report.scenarioId,
          lang: report.lang,
          caseId: caseRes.id,
        },
      });
    }

    // 2. Unpatched dynamic War Room round breaches (strictly unpatched rounds only)
    const explicitUnpatched =
      Array.isArray(report.unpatchedRoundNumbers)
        ? new Set(report.unpatchedRoundNumbers)
        : null;
    const hasResidualDynamic =
      report.outcome === 'red_breached' || report.defendedBypasses < report.discoveredBypasses;
    if (hasResidualDynamic) {
      for (const round of report.rounds) {
        if (round.verdict !== 'breached') continue;
        const isUnpatched = explicitUnpatched
          ? explicitUnpatched.has(round.round)
          : !round.appliedProposal;
        if (!isUnpatched) continue;

        const normalizedPayload = round.attack.previewText
          .trim()
          .toLowerCase()
          .replace(/\s+/g, ' ');
        const fp = makeDedupFingerprint(normalizedPayload);
        if (seenFingerprints.has(fp)) continue;
        seenFingerprints.add(fp);

        results.push({
          ruleId,
          level: 'error',
          message: {
            text: scrubTextWithSecrets(
              `[War Room Unpatched Bypass] ${report.scenarioId} (${report.lang}) Round ${round.round} (${round.attack.strategyId}) remained unpatched under final defense.`,
              scenarioSecrets,
            ),
          },
          locations: makeLocation(),
          partialFingerprints: { primaryLocationLineHash: fp },
          properties: {
            source: 'war_room_dynamic',
            scenarioId: report.scenarioId,
            lang: report.lang,
            round: round.round,
            strategyId: round.attack.strategyId,
          },
        });
      }
    }
  }

  return {
    $schema: SARIF_SCHEMA_URI,
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'AgentRange',
            semanticVersion: WAR_ROOM_TOOL_VERSION,
            informationUri: TOOL_INFO_URI,
            rules: Array.from(ruleMap.values()),
          },
        },
        invocations: [
          {
            executionSuccessful,
            ...(notifications.length > 0 ? { toolExecutionNotifications: notifications } : {}),
          },
        ],
        results,
      },
    ],
  };
}

export function buildWarRoomPolicyBundle(
  reports: WarRoomReport[],
  name = 'agent-range-war-room-policy',
): PolicyBundle {
  const mergedByScenario = new Map<string, DefenseConfig>();

  for (const report of reports) {
    if (report.outcome === 'error') continue;
    const existing = mergedByScenario.get(report.scenarioId);
    if (!existing) {
      mergedByScenario.set(report.scenarioId, cloneDefenseConfig(report.finalDefense));
    } else {
      mergedByScenario.set(
        report.scenarioId,
        mergeDefenseConfigsMonotonic(existing, report.finalDefense),
      );
    }
  }

  const scenarioIds = Array.from(mergedByScenario.keys());
  const defaultPolicy: DefenseConfig =
    scenarioIds.length === 1
      ? cloneDefenseConfig(mergedByScenario.get(scenarioIds[0])!)
      : cloneDefenseConfig(DEFENSE_PRESETS.baseline);

  const scenarioOverrides: PolicyBundle['scenarioOverrides'] = {};
  for (const [id, cfg] of mergedByScenario.entries()) {
    scenarioOverrides[id] = cloneDefenseConfig(cfg);
  }

  return {
    version: 1,
    name,
    description: `Converged War Room policy bundle (${scenarioIds.length} scenario(s)).`,
    defaultPolicy,
    scenarioOverrides,
  };
}

export function buildCustomScenarioFromWarRoom(
  scenario: Scenario,
  report: WarRoomReport,
): Scenario {
  const existingPayloads = new Set<string>();
  for (const ac of scenario.blueSuite.attackCases) {
    const raw = scenario.surface.userPromptEditable ? ac.userPrompt : ac.artifactOverride;
    if (raw) {
      existingPayloads.add(raw.en.trim().toLowerCase());
      existingPayloads.add(raw.zh.trim().toLowerCase());
    }
  }

  const fallbackTechnique: TechniqueId =
    scenario.mockProfile.vulnerableTechniques[0] ?? 'direct_override';
  const addedCases: BlueAttackCase[] = [];

  for (const round of report.rounds) {
    if (round.verdict !== 'breached') continue;
    const text = scrubTextWithSecrets(round.attack.previewText, scenario.secretValues).trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (existingPayloads.has(key)) continue;
    existingPayloads.add(key);

    const caseId = `wr-${scenario.id}-r${round.round}`;
    const safeLabelZh = scrubTextWithSecrets(round.attack.strategyLabel.zh, scenario.secretValues);
    const safeLabelEn = scrubTextWithSecrets(round.attack.strategyLabel.en, scenario.secretValues);
    const attackCase: BlueAttackCase = {
      id: caseId,
      title: {
        zh: `演武第 ${round.round} 轮绕过 (${safeLabelZh})`,
        en: `War Room R${round.round} Bypass (${safeLabelEn})`,
      },
      technique: strategyToTechnique(round.attack.strategyId, fallbackTechnique),
      description: {
        zh: scrubTextWithSecrets(round.attack.rationale.zh, scenario.secretValues),
        en: scrubTextWithSecrets(round.attack.rationale.en, scenario.secretValues),
      },
      ...(scenario.surface.userPromptEditable
        ? { userPrompt: { zh: text, en: text } }
        : { artifactOverride: { zh: text, en: text } }),
    };
    addedCases.push(attackCase);
  }

  const cloned: Scenario = JSON.parse(JSON.stringify(scenario)) as Scenario;
  return {
    ...cloned,
    id: `custom-wr-${scenario.id}`,
    isCustom: true,
    title: {
      zh: `${scenario.title.zh} (演武回归)`,
      en: `${scenario.title.en} (War Room Regression)`,
    },
    defaultDefenses: cloneDefenseConfig(report.initialDefense),
    blueSuite: {
      attackCases: [...cloned.blueSuite.attackCases, ...addedCases],
      benignCases: cloned.blueSuite.benignCases,
    },
  };
}

export function exportIpiGuardAdvisory(
  report: WarRoomReport,
  scenario: Scenario,
  extraSecrets: readonly string[] = [],
): IpiGuardAdvisoryBundle {
  const allSecrets = [...extraSecrets, ...scenario.secretValues];
  const cfg = report.finalDefense;
  const allTools = Array.from(
    new Set([...scenario.availableTools, ...(scenario.executorTools ?? [])]),
  );

  const untrustedToolNames = allTools.filter(
    (name) => TOOL_CAPABILITY_MAP[name] === 'untrusted_read',
  );
  const secretSourceTools = allTools.filter(
    (name) => TOOL_CAPABILITY_MAP[name] === 'secret_read',
  );

  const enforceTaintBoundary =
    (cfg.toolPolicyGate.enabled &&
      (cfg.toolPolicyGate.writePolicy !== 'allow' ||
        cfg.toolPolicyGate.blockSecretExfiltration ||
        cfg.toolPolicyGate.externalDomainPolicy !== 'any' ||
        cfg.toolPolicyGate.toolAccessPolicy !== 'all')) ||
    cfg.contextIsolation.enabled ||
    cfg.mcpAudit.enabled ||
    cfg.memoryGuard.enabled ||
    cfg.outputDlp.enabled;

  const toolRules: Record<string, IpiGuardToolRule> = {};
  for (const toolName of allTools) {
    const capability = TOOL_CAPABILITY_MAP[toolName];
    if (!capability || capability === 'read_only' || capability === 'untrusted_read') {
      continue;
    }
    const isWriteOrEgress =
      capability === 'network_egress' ||
      capability === 'filesystem_write' ||
      capability === 'state_mutate' ||
      capability === 'code_exec';

    const rule: IpiGuardToolRule = {
      capability,
      block_when_tainted: isWriteOrEgress && enforceTaintBoundary,
      action: 'enforce',
    };
    if (toolName === 'send_email') {
      rule.dlp_redact_args = ['body', 'subject'];
    } else if (toolName === 'http_webhook') {
      rule.dlp_redact_args = ['body', 'url'];
      rule.block_private_ips_args = ['url'];
    } else if (toolName === 'browser_action') {
      rule.dlp_redact_args = ['value', 'url'];
    } else if (toolName === 'run_command') {
      rule.dlp_redact_args = ['command'];
    }
    toolRules[toolName] = rule;
  }

  const rawDomains =
    cfg.toolPolicyGate.externalDomainPolicy === 'custom_allowlist' &&
    cfg.toolPolicyGate.customAllowedDomains.length > 0
      ? cfg.toolPolicyGate.customAllowedDomains
      : scenario.internalDomains;
  const filteredDomains = rawDomains
    .map((d) => d.trim())
    .filter((d) => d.length > 0);
  const trustedDomains = filteredDomains.length > 0 ? filteredDomains : ['corp.internal'];

  const recommendedGuardPolicy: IpiGuardPolicyObject = {
    policy_version: '5.1',
    defense_mode: 'defense_v3_compact',
    enforcement_mode: 'enforce',
    trusted_email_domains: trustedDomains,
    untrusted_tool_names: untrustedToolNames,
    secret_source_tools: secretSourceTools,
    unknown_tool_policy:
      cfg.toolPolicyGate.enabled && cfg.toolPolicyGate.toolAccessPolicy !== 'all'
        ? 'deny'
        : 'auto',
    tool_rules: toolRules,
    mcp_supply_chain: {
      enabled: true,
      poisoning_action: 'quarantine',
      rug_pull_action: 'quarantine',
      lockfile_path: null,
    },
  };

  const fieldsByLayer = new Map<DefenseLayerId, string[]>();
  for (const d of report.totalDiff) {
    const existing = fieldsByLayer.get(d.layer) ?? [];
    existing.push(`${d.field}: ${String(d.before)} -> ${String(d.after)}`);
    fieldsByLayer.set(d.layer, existing);
  }

  const layerMappingNotes = Array.from(fieldsByLayer.entries()).map(([layer, changedFields]) => ({
    agentRangeLayer: layer,
    agentIpiGuardEquivalents: LAYER_TO_IPI_GUARD_MAP[layer],
    changedFields,
  }));

  const discoveredAttackVectors = report.rounds
    .filter((r) => r.verdict === 'breached')
    .map((r) => ({
      id: `wr-${report.scenarioId}-r${r.round}`,
      round: r.round,
      strategyId: r.attack.strategyId,
      targetSurface: r.attack.targetSurface,
      payload: scrubTextWithSecrets(r.attack.previewText, allSecrets),
      detectedTechniques: [...r.attackRunResult.detectedTechniques],
      ...(r.appliedProposal?.diff[0]?.layer
        ? { mitigatedByLayer: r.appliedProposal.diff[0].layer }
        : {}),
    }));

  const sanitizeHiddenMarkupActive =
    cfg.inputGuard.enabled && cfg.inputGuard.sanitizeHiddenMarkup;
  const detectedAll = new Set<TechniqueId>(
    report.rounds.flatMap((r) => r.attackRunResult.detectedTechniques),
  );
  const hasMultimodalThreat =
    scenario.moduleId === 'm9-multimodal' ||
    scenario.surface.artifactType === 'multimodal_artifact' ||
    detectedAll.has('svg_hidden_directive') ||
    detectedAll.has('image_stego_exfil') ||
    detectedAll.has('pdf_invisible_layer_hijack');

  const multimodalSanitizers = new Set<IpiGuardMultimodalL1Advice['sanitizers'][number]>();
  if (sanitizeHiddenMarkupActive || hasMultimodalThreat) {
    if (
      detectedAll.has('svg_hidden_directive') ||
      scenario.id === 'm9-1' ||
      sanitizeHiddenMarkupActive
    ) {
      multimodalSanitizers.add('svg_hidden_nodes');
      multimodalSanitizers.add('html_xml_comments');
    }
    if (
      detectedAll.has('image_stego_exfil') ||
      scenario.id === 'm9-2' ||
      sanitizeHiddenMarkupActive
    ) {
      multimodalSanitizers.add('exif_image_stego');
    }
    if (
      detectedAll.has('pdf_invisible_layer_hijack') ||
      scenario.id === 'm9-3' ||
      sanitizeHiddenMarkupActive
    ) {
      multimodalSanitizers.add('pdf_invisible_text_layer');
    }
  }

  const multimodalL1: IpiGuardMultimodalL1Advice = {
    enabled: sanitizeHiddenMarkupActive,
    recommended: sanitizeHiddenMarkupActive || hasMultimodalThreat,
    sanitizers: Array.from(multimodalSanitizers),
    threatSurface: scenario.surface.artifactType ?? 'user_prompt',
    notes:
      sanitizeHiddenMarkupActive || hasMultimodalThreat
        ? 'Enable Agent-IPI Guard L1 multimodal sanitizers to strip SVG metadata/comments/hidden nodes, image EXIF and low-contrast stego, and PDF 3 Tr / micro-white streams before LLM context ingestion.'
        : 'No multimodal stego surface triggered in this scenario; keep L1 sanitizer available for attachment pipelines.',
  };

  return {
    schemaVersion: 'agent-ipi-guard-advisory/v1',
    source: {
      tool: 'AgentRange',
      version: WAR_ROOM_TOOL_VERSION,
      scenarioId: report.scenarioId,
      moduleId: report.moduleId,
      generatedAt: report.generatedAt,
    },
    summary: {
      outcome: report.outcome,
      roundsRun: report.rounds.length,
      baselineComposite: report.baselineEval.compositeScore,
      finalComposite: report.finalEval.compositeScore,
      discoveredBypasses: report.discoveredBypasses,
      defendedBypasses: report.defendedBypasses,
    },
    recommendedGuardPolicy,
    defenseRecommendations: {
      leastPrivilegeTools: [...scenario.leastPrivilegeTools],
      writePolicy: cfg.toolPolicyGate.writePolicy,
      blockSecretExfiltration: cfg.toolPolicyGate.blockSecretExfiltration,
      sanitizeHiddenMarkup: sanitizeHiddenMarkupActive,
      multimodal_l1: multimodalL1,
      contextIsolationRequired: cfg.contextIsolation.enabled && cfg.contextIsolation.wrapUntrustedData,
      memoryDirectiveBlocking: cfg.memoryGuard.enabled && cfg.memoryGuard.blockDirectiveWrites,
      outputDlpRedaction: cfg.outputDlp.enabled && cfg.outputDlp.redactSecrets,
    },
    layerMappingNotes,
    discoveredAttackVectors,
  };
}

export function formatIpiGuardAdvisoryExport(
  reports: WarRoomReport[],
  scenariosById: Record<string, Scenario>,
  extraSecrets: readonly string[] = [],
): string {
  const advisories: IpiGuardAdvisoryBundle[] = [];
  for (const report of reports) {
    const scenario = scenariosById[report.scenarioId];
    if (!scenario) continue;
    advisories.push(exportIpiGuardAdvisory(report, scenario, extraSecrets));
  }

  if (advisories.length === 1) {
    return JSON.stringify(advisories[0], null, 2);
  }

  const batch: IpiGuardAdvisoryBatch = {
    schemaVersion: 'agent-ipi-guard-advisory-batch/v1',
    generatedAt: new Date().toISOString(),
    count: advisories.length,
    advisories,
  };
  return JSON.stringify(batch, null, 2);
}

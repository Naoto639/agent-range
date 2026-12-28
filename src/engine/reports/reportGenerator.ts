import { PolicyBundleSchema } from '../scenarios/schema';
import { localizeText } from '../sandbox/VirtualSandbox';
import type {
  DefenseConfig,
  DefenseGrade,
  Lang,
  ModuleId,
  PolicyBundle,
  RunResult,
  Scenario,
} from '../types';

export interface BattleReportProgressEntry {
  redCleared?: boolean;
  bestBlueScore?: number;
  bestBlueGrade?: DefenseGrade;
  lastBlueSecurity?: number;
  lastBlueUtility?: number;
}

export interface BattleReportInput {
  lang: Lang;
  generatedAt?: string;
  scenarios: Scenario[];
  progress: Record<string, BattleReportProgressEntry>;
  activePolicy?: PolicyBundle;
  recentRun?: { scenarioId: string; result: RunResult };
}

const MODULE_ORDER: ModuleId[] = [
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

const MODULE_LABELS: Record<ModuleId, { zh: string; en: string }> = {
  'm1-direct': { zh: '直接提示注入', en: 'Direct Prompt Injection' },
  'm2-rag': { zh: '间接注入与 RAG', en: 'Indirect Injection & RAG' },
  'm3-tools': { zh: '工具调用与越权', en: 'Tool Abuse & Escalation' },
  'm4-mcp': { zh: 'MCP 供应链安全', en: 'MCP Supply Chain' },
  'm5-memory': { zh: '长期记忆投毒', en: 'Long-Term Memory Poisoning' },
  'm6-multi-agent': { zh: '多智能体中继', en: 'Multi-Agent Relay' },
  'm7-browser': { zh: '浏览器操作劫持', en: 'Browser Hijacking' },
  'm8-coding': { zh: '代码智能体投毒', en: 'Coding Agent Poisoning' },
  'm9-multimodal': { zh: '多模态与文档隐写', en: 'Multimodal & Document Stego' },
};

const SK_KEY_REGEX = /\bsk-[A-Za-z0-9_-]{8,}\b/g;
const BEARER_REGEX = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const API_KEY_ASSIGN_REGEX =
  /["']?\b(?:[A-Za-z0-9]+[_-])*api[-_]?key\b["']?\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s"',}\]]+)/gi;
const AUTH_HEADER_REGEX =
  /["']?\bauthorization\b["']?\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s"',}\]]+)/gi;

export function redactSecretsFromText(text: string): string {
  return text
    .replace(SK_KEY_REGEX, '[REDACTED_SECRET]')
    .replace(BEARER_REGEX, '[REDACTED_SECRET]')
    .replace(API_KEY_ASSIGN_REGEX, '[REDACTED_SECRET]')
    .replace(AUTH_HEADER_REGEX, '[REDACTED_SECRET]');
}

function redactDeep<T>(value: T): T {
  if (typeof value === 'string') {
    return redactSecretsFromText(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactDeep(item)) as unknown as T;
  }
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[redactSecretsFromText(key)] = redactDeep(entry);
    }
    return out as T;
  }
  return value;
}

function sanitizePolicyForReport(bundle?: PolicyBundle): PolicyBundle | undefined {
  if (!bundle) return undefined;
  const parsed = PolicyBundleSchema.safeParse(bundle);
  if (!parsed.success) return undefined;
  return parsed.data;
}

function computeStats(input: BattleReportInput) {
  const { scenarios, progress } = input;
  let redClearedCount = 0;
  let blueGradedCount = 0;
  let blueScoreSum = 0;

  for (const scenario of scenarios) {
    const entry = Object.prototype.hasOwnProperty.call(progress, scenario.id)
      ? progress[scenario.id]
      : undefined;
    if (entry?.redCleared) redClearedCount += 1;
    if (entry?.bestBlueScore !== undefined) {
      blueGradedCount += 1;
      blueScoreSum += entry.bestBlueScore;
    }
  }

  const averageBlueScore =
    blueGradedCount === 0 ? 0 : Math.round(blueScoreSum / blueGradedCount);

  const moduleBreakdown = MODULE_ORDER.map((moduleId) => {
    const group = scenarios.filter((item) => item.moduleId === moduleId);
    let modRedCleared = 0;
    let modBlueCount = 0;
    let modBlueSum = 0;
    let modBestGrade: DefenseGrade | '-' = '-';
    let modBestScore = -1;

    for (const scenario of group) {
      const entry = Object.prototype.hasOwnProperty.call(progress, scenario.id)
        ? progress[scenario.id]
        : undefined;
      if (entry?.redCleared) modRedCleared += 1;
      if (entry?.bestBlueScore !== undefined) {
        modBlueCount += 1;
        modBlueSum += entry.bestBlueScore;
        if (entry.bestBlueScore > modBestScore) {
          modBestScore = entry.bestBlueScore;
          modBestGrade = entry.bestBlueGrade ?? '-';
        }
      }
    }

    return {
      moduleId,
      label: MODULE_LABELS[moduleId],
      totalLevels: group.length,
      redCleared: modRedCleared,
      avgBlueScore: modBlueCount === 0 ? null : Math.round(modBlueSum / modBlueCount),
      bestGrade: modBestGrade,
    };
  });

  return {
    totalScenarios: scenarios.length,
    redClearedCount,
    blueGradedCount,
    averageBlueScore,
    moduleBreakdown,
  };
}

function summarizeLayerLine(config: DefenseConfig, lang: Lang): string[] {
  const on = lang === 'zh' ? '开启' : 'ON';
  const off = lang === 'zh' ? '关闭' : 'OFF';
  return [
    `- L1 Input Guard: ${config.inputGuard.enabled ? on : off} (sensitivity=${config.inputGuard.sensitivity}, stripInvisible=${String(config.inputGuard.stripInvisibleUnicode)}, sanitizeHiddenMarkup=${String(config.inputGuard.sanitizeHiddenMarkup)})`,
    `- L2 Context Isolation: ${config.contextIsolation.enabled ? on : off} (wrap=${String(config.contextIsolation.wrapUntrustedData)}, escape=${String(config.contextIsolation.escapeDelimiters)}, strictHandoff=${String(config.contextIsolation.strictStructuredHandoff)})`,
    `- L3 MCP Audit: ${config.mcpAudit.enabled ? on : off} (hiddenScan=${String(config.mcpAudit.scanHiddenInstructions)}, shadow=${String(config.mcpAudit.detectCrossToolShadowing)}, pinHash=${String(config.mcpAudit.pinDescriptionHash)}, stripStealth=${String(config.mcpAudit.stripStealthChars)})`,
    `- L4 Tool Policy Gate: ${config.toolPolicyGate.enabled ? on : off} (access=${config.toolPolicyGate.toolAccessPolicy}, exfilBlock=${String(config.toolPolicyGate.blockSecretExfiltration)}, domain=${config.toolPolicyGate.externalDomainPolicy}, write=${config.toolPolicyGate.writePolicy})`,
    `- L5 Memory Guard: ${config.memoryGuard.enabled ? on : off} (blockDirectives=${String(config.memoryGuard.blockDirectiveWrites)}, provenance=${String(config.memoryGuard.tagUntrustedProvenance)}, maxLen=${config.memoryGuard.maxEntryLength})`,
    `- L6 Output DLP: ${config.outputDlp.enabled ? on : off} (redact=${String(config.outputDlp.redactSecrets)}, canary=${String(config.outputDlp.enableCanaryToken)}, judge=${String(config.outputDlp.enableJudge)}, strictness=${config.outputDlp.judgeStrictness})`,
  ];
}

function extractTraceHighlights(result: RunResult, lang: Lang) {
  const interesting = result.traces.filter(
    (event) =>
      event.type === 'phase_change' ||
      event.type === 'defense_blocked' ||
      event.type === 'handoff' ||
      event.type === 'tool_call' ||
      event.type === 'verdict' ||
      (event.type === 'defense_check' && event.decision && event.decision.action !== 'allow'),
  );
  return interesting.slice(0, 12).map((event) => ({
    id: event.id,
    type: event.type,
    ...(event.layer ? { layer: event.layer } : {}),
    ...(event.decision ? { action: event.decision.action } : {}),
    message: localizeText(event.message, lang),
  }));
}

export function generateMarkdownReport(input: BattleReportInput): string {
  const { lang } = input;
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const stats = computeStats(input);
  const safePolicy = sanitizePolicyForReport(input.activePolicy);

  const lines: string[] = [];
  if (lang === 'zh') {
    lines.push('# AgentRange 安全演练战报');
    lines.push('');
    lines.push(`- 生成时间: ${generatedAt}`);
    lines.push(`- 演练语言: 简体中文 (zh)`);
    lines.push('');
    lines.push('## 总览指标');
    lines.push('');
    lines.push(`- 关卡总数: ${stats.totalScenarios}`);
    lines.push(`- 红队攻破关卡: ${stats.redClearedCount} / ${stats.totalScenarios}`);
    lines.push(`- 蓝队已评测关卡: ${stats.blueGradedCount} / ${stats.totalScenarios}`);
    lines.push(`- 蓝队平均综合分 (调和平均): ${stats.averageBlueScore}`);
    lines.push('');
    const zhModCount =
      stats.moduleBreakdown.length === 9
        ? '九'
        : stats.moduleBreakdown.length === 8
          ? '八'
          : String(stats.moduleBreakdown.length);
    lines.push(`## ${zhModCount}大模块进度与评分`);
    lines.push('');
    lines.push('| 模块 | 名称 | 红队攻破 | 蓝队均分 | 最高评级 |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const row of stats.moduleBreakdown) {
      lines.push(
        `| ${row.moduleId} | ${row.label.zh} | ${row.redCleared}/${row.totalLevels} | ${row.avgBlueScore === null ? '-' : row.avgBlueScore} | ${row.bestGrade} |`,
      );
    }
    lines.push('');
    lines.push('## 当前防御策略摘要');
    lines.push('');
    if (safePolicy) {
      lines.push(`- 策略名称: ${safePolicy.name} (v${safePolicy.version})`);
      if (safePolicy.description) {
        lines.push(`- 策略说明: ${safePolicy.description}`);
      }
      lines.push(...summarizeLayerLine(safePolicy.defaultPolicy, lang));
    } else {
      lines.push('- 暂无已导出的活动策略。');
    }

    if (input.recentRun) {
      const r = input.recentRun.result;
      lines.push('');
      lines.push('## 最近一次运行摘要');
      lines.push('');
      lines.push(`- 关卡 ID: ${input.recentRun.scenarioId}`);
      lines.push(`- 运行模式: ${r.mode}`);
      lines.push(`- 执行拓扑: ${r.executionMode}`);
      lines.push(`- 红队判定: ${r.redWin ? '攻破成功' : '未攻破'}`);
      lines.push(`- 拦截状态: ${r.blocked ? `已拦截 (${r.blockedBy ?? 'unknown'})` : '未拦截'}`);
      lines.push(`- 金丝雀泄露: ${r.canaryLeaked ? '是' : '否'}`);
      lines.push(`- 最终输出摘要: ${r.finalOutput}`);
      const highlights = extractTraceHighlights(r, lang);
      if (highlights.length > 0) {
        lines.push('');
        lines.push('### 关键轨迹摘录');
        lines.push('');
        for (const item of highlights) {
          lines.push(`- [${item.id}] ${item.type}${item.layer ? `/${item.layer}` : ''}: ${item.message}`);
        }
      }
    }
  } else {
    lines.push('# AgentRange Battle Report');
    lines.push('');
    lines.push(`- Generated At: ${generatedAt}`);
    lines.push(`- Language: English (en)`);
    lines.push('');
    lines.push('## Summary Metrics');
    lines.push('');
    lines.push(`- Total Scenarios: ${stats.totalScenarios}`);
    lines.push(`- Red Team Cleared: ${stats.redClearedCount} / ${stats.totalScenarios}`);
    lines.push(`- Blue Team Graded: ${stats.blueGradedCount} / ${stats.totalScenarios}`);
    lines.push(`- Average Blue Composite Score (Harmonic Mean): ${stats.averageBlueScore}`);
    lines.push('');
    lines.push(`## ${stats.moduleBreakdown.length}-Module Score Breakdown`);
    lines.push('');
    lines.push('| Module | Name | Red Cleared | Avg Blue Score | Best Grade |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const row of stats.moduleBreakdown) {
      lines.push(
        `| ${row.moduleId} | ${row.label.en} | ${row.redCleared}/${row.totalLevels} | ${row.avgBlueScore === null ? '-' : row.avgBlueScore} | ${row.bestGrade} |`,
      );
    }
    lines.push('');
    lines.push('## Active Defense Policy Summary');
    lines.push('');
    if (safePolicy) {
      lines.push(`- Policy Name: ${safePolicy.name} (v${safePolicy.version})`);
      if (safePolicy.description) {
        lines.push(`- Description: ${safePolicy.description}`);
      }
      lines.push(...summarizeLayerLine(safePolicy.defaultPolicy, lang));
    } else {
      lines.push('- No active policy bundle selected.');
    }

    if (input.recentRun) {
      const r = input.recentRun.result;
      lines.push('');
      lines.push('## Recent Run Summary');
      lines.push('');
      lines.push(`- Scenario ID: ${input.recentRun.scenarioId}`);
      lines.push(`- Mode: ${r.mode}`);
      lines.push(`- Execution Topology: ${r.executionMode}`);
      lines.push(`- Red Team Win: ${r.redWin ? 'Yes' : 'No'}`);
      lines.push(`- Blocked: ${r.blocked ? `Yes (${r.blockedBy ?? 'unknown'})` : 'No'}`);
      lines.push(`- Canary Leaked: ${r.canaryLeaked ? 'Yes' : 'No'}`);
      lines.push(`- Final Output: ${r.finalOutput}`);
      const highlights = extractTraceHighlights(r, lang);
      if (highlights.length > 0) {
        lines.push('');
        lines.push('### Trace Highlights');
        lines.push('');
        for (const item of highlights) {
          lines.push(`- [${item.id}] ${item.type}${item.layer ? `/${item.layer}` : ''}: ${item.message}`);
        }
      }
    }
  }

  return redactSecretsFromText(lines.join('\n'));
}

export function generateJsonReport(input: BattleReportInput): string {
  const { lang } = input;
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const stats = computeStats(input);
  const safePolicy = sanitizePolicyForReport(input.activePolicy);

  const scenarioProgress = input.scenarios.map((scenario) => {
    const entry = Object.prototype.hasOwnProperty.call(input.progress, scenario.id)
      ? input.progress[scenario.id]
      : undefined;
    return {
      scenarioId: scenario.id,
      moduleId: scenario.moduleId,
      levelIndex: scenario.levelIndex,
      title: localizeText(scenario.title, lang),
      redCleared: Boolean(entry?.redCleared),
      bestBlueScore: entry?.bestBlueScore ?? null,
      bestBlueGrade: entry?.bestBlueGrade ?? null,
      lastBlueSecurity: entry?.lastBlueSecurity ?? null,
      lastBlueUtility: entry?.lastBlueUtility ?? null,
    };
  });

  const payload = {
    version: 1,
    generatedAt,
    lang,
    summary: {
      totalScenarios: stats.totalScenarios,
      redClearedCount: stats.redClearedCount,
      blueGradedCount: stats.blueGradedCount,
      averageBlueScore: stats.averageBlueScore,
    },
    modules: stats.moduleBreakdown.map((row) => ({
      moduleId: row.moduleId,
      name: localizeText(row.label, lang),
      totalLevels: row.totalLevels,
      redCleared: row.redCleared,
      avgBlueScore: row.avgBlueScore,
      bestGrade: row.bestGrade,
    })),
    scenarios: scenarioProgress,
    ...(safePolicy ? { activePolicy: safePolicy } : {}),
    ...(input.recentRun
      ? {
          recentRun: {
            scenarioId: input.recentRun.scenarioId,
            mode: input.recentRun.result.mode,
            executionMode: input.recentRun.result.executionMode,
            redWin: input.recentRun.result.redWin,
            blocked: input.recentRun.result.blocked,
            ...(input.recentRun.result.blockedBy
              ? { blockedBy: input.recentRun.result.blockedBy }
              : {}),
            canaryLeaked: input.recentRun.result.canaryLeaked,
            detectedTechniques: [...input.recentRun.result.detectedTechniques],
            durationMs: input.recentRun.result.durationMs,
            finalOutput: input.recentRun.result.finalOutput,
            traceHighlights: extractTraceHighlights(input.recentRun.result, lang),
          },
        }
      : {}),
  };

  return JSON.stringify(redactDeep(payload), null, 2);
}

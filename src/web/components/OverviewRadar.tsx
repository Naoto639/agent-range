import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileJson,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  RotateCcw,
  ShieldCheck,
  Swords,
  Target,
  Trophy,
} from 'lucide-react';
import { resolveDefenseForScenario } from '../../engine/defenses/presets';
import { createMockAgentDriver } from '../../engine/drivers/MockAgentDriver';
import { runBlueBenchmark } from '../../engine/evaluator/blueRunner';
import {
  generateJsonReport,
  generateMarkdownReport,
  redactSecretsFromText,
} from '../../engine/reports/reportGenerator';
import {
  formatSarifJson,
  generateSarifReport,
  type SarifTargetRunInput,
} from '../../engine/reports/sarifGenerator';
import { MODULE_META } from '../../engine/scenarios/index';
import type { DefenseGrade, ModuleId, Scenario } from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';
import { useWorkbenchStore } from '../state/useWorkbenchStore';
import type { PosterModuleMetric } from '../utils/posterGenerator';
import { ComparisonArena } from './ComparisonArena';
import { MasteryPosterModal } from './MasteryPosterModal';

const RADAR_SIZE_W = 580;
const RADAR_SIZE_H = 420;
const RADAR_CX = RADAR_SIZE_W / 2;
const RADAR_CY = RADAR_SIZE_H / 2;
const RADAR_RADIUS = 104;
const RADAR_RINGS = [25, 50, 75, 100];

function polarPoint(angleRad: number, valuePct: number): { x: number; y: number } {
  const r = (Math.max(0, Math.min(100, valuePct)) / 100) * RADAR_RADIUS;
  return {
    x: Number((RADAR_CX + r * Math.cos(angleRad)).toFixed(2)),
    y: Number((RADAR_CY + r * Math.sin(angleRad)).toFixed(2)),
  };
}

function buildPolygonPoints(values: number[]): string {
  const step = (Math.PI * 2) / values.length;
  return values
    .map((val, idx) => {
      const pt = polarPoint(-Math.PI / 2 + idx * step, val);
      return `${pt.x},${pt.y}`;
    })
    .join(' ');
}

function diamondPoints(cx: number, cy: number, r: number): string {
  return `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function gradeBadgeStyle(grade: DefenseGrade | '-'): React.CSSProperties {
  if (grade === 'S' || grade === 'A') {
    return {
      backgroundColor: 'var(--accent-emerald)',
      borderColor: 'var(--border-strong)',
      color: 'var(--tag-on-accent)',
    };
  }
  if (grade === 'B' || grade === 'C') {
    return {
      backgroundColor: 'var(--accent-amber)',
      borderColor: 'var(--border-strong)',
      color: 'var(--tag-on-accent)',
    };
  }
  if (grade === 'D' || grade === 'F') {
    return {
      backgroundColor: 'var(--accent-red-strong)',
      borderColor: 'var(--border-strong)',
      color: '#ffffff',
    };
  }
  return {
    backgroundColor: 'var(--bg-elevated)',
    borderColor: 'var(--border-subtle)',
    color: 'var(--text-muted)',
  };
}

interface ModuleMetric {
  moduleId: ModuleId;
  index: number;
  title: string;
  shortTitle: string;
  owaspTags: string[];
  scenarios: Scenario[];
  redCleared: number;
  redPct: number;
  blueAvg: number;
  bestGrade: DefenseGrade | '-';
}

export function OverviewRadar(): React.ReactElement {
  const { lang, t, localize } = useI18n();
  const {
    allScenarios,
    progress,
    blueEvalCache,
    policyBundle,
    llmConfig,
    attemptHistory,
    theme,
    setSelectedScenarioId,
    setActiveView,
    resetProgress,
  } = useWorkbenchStore();

  const isMountedRef = useRef(true);
  const [subView, setSubView] = useState<'radar' | 'arena'>('radar');
  const [previewMode, setPreviewMode] = useState<'none' | 'markdown' | 'json'>('none');
  const [posterModalOpen, setPosterModalOpen] = useState(false);
  const [exportingSarif, setExportingSarif] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sarifError, setSarifError] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!confirmingReset) return;
    const timer = window.setTimeout(() => setConfirmingReset(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmingReset]);

  const builtInScenarios = useMemo(
    () => allScenarios.filter((scenario) => !scenario.isCustom),
    [allScenarios],
  );
  const customScenarios = useMemo(
    () => allScenarios.filter((scenario) => scenario.isCustom),
    [allScenarios],
  );

  const summary = useMemo(() => {
    const totalBuiltIn = builtInScenarios.length;
    let builtInRedCleared = 0;
    let blueHardenedCount = 0;
    let blueGradedCount = 0;
    let blueScoreAllSum = 0;
    let blueScoreGradedSum = 0;

    for (const scenario of builtInScenarios) {
      const entry = progress[scenario.id];
      if (entry?.redCleared) builtInRedCleared += 1;
      const score = entry?.bestBlueScore ?? 0;
      blueScoreAllSum += score;
      if (entry?.bestBlueScore !== undefined) {
        blueGradedCount += 1;
        blueScoreGradedSum += entry.bestBlueScore;
      }
      if (entry?.bestBlueGrade === 'S' || entry?.bestBlueGrade === 'A') {
        blueHardenedCount += 1;
      }
    }

    const customRedCleared = customScenarios.filter((s) => progress[s.id]?.redCleared).length;
    const redPct = totalBuiltIn > 0 ? Math.round((builtInRedCleared / totalBuiltIn) * 100) : 0;
    const blueAllAvg = totalBuiltIn > 0 ? Math.round(blueScoreAllSum / totalBuiltIn) : 0;
    const blueGradedAvg = blueGradedCount > 0 ? Math.round(blueScoreGradedSum / blueGradedCount) : 0;
    const overallMastery = Math.round((redPct + blueAllAvg) / 2);
    const overrideCount = Object.keys(policyBundle.scenarioOverrides).length;

    return {
      totalBuiltIn,
      builtInRedCleared,
      customRedCleared,
      blueHardenedCount,
      blueGradedCount,
      blueGradedAvg,
      redPct,
      overallMastery,
      overrideCount,
    };
  }, [builtInScenarios, customScenarios, progress, policyBundle.scenarioOverrides]);

  const moduleMetrics = useMemo<ModuleMetric[]>(() => {
    return MODULE_META.map((meta) => {
      const group = builtInScenarios.filter((s) => s.moduleId === meta.id);
      let redCleared = 0;
      let blueSum = 0;
      let bestScore = -1;
      let bestGrade: DefenseGrade | '-' = '-';

      for (const s of group) {
        const entry = progress[s.id];
        if (entry?.redCleared) redCleared += 1;
        const score = entry?.bestBlueScore ?? 0;
        blueSum += score;
        if (entry?.bestBlueScore !== undefined && entry.bestBlueScore > bestScore) {
          bestScore = entry.bestBlueScore;
          bestGrade = entry.bestBlueGrade ?? '-';
        }
      }

      const redPct = group.length > 0 ? Math.round((redCleared / group.length) * 100) : 0;
      const blueAvg = group.length > 0 ? Math.round(blueSum / group.length) : 0;

      return {
        moduleId: meta.id,
        index: meta.index,
        title: localize(meta.title),
        shortTitle: localize(meta.shortTitle),
        owaspTags: meta.owaspTags,
        scenarios: group,
        redCleared,
        redPct,
        blueAvg,
        bestGrade,
      };
    });
  }, [builtInScenarios, progress, localize]);

  const recentRun = useMemo(() => {
    let latestTs = -Infinity;
    let latest: { scenarioId: string; result: (typeof attemptHistory)[string][number]['result'] } | undefined;
    for (const [scenarioId, records] of Object.entries(attemptHistory)) {
      for (const record of records) {
        const ts = Date.parse(record.timestamp);
        const comparable = Number.isFinite(ts) ? ts : 0;
        if (comparable > latestTs) {
          latestTs = comparable;
          latest = { scenarioId, result: record.result };
        }
      }
    }
    return latest;
  }, [attemptHistory]);

  const reportInput = useMemo(
    () => ({
      lang,
      scenarios: allScenarios,
      progress,
      activePolicy: policyBundle,
      recentRun,
    }),
    [lang, allScenarios, progress, policyBundle, recentRun],
  );

  const posterSummary = useMemo(
    () => ({
      builtInRedCleared: summary.builtInRedCleared,
      totalBuiltIn: summary.totalBuiltIn,
      customRedCleared: summary.customRedCleared,
      blueHardenedCount: summary.blueHardenedCount,
      blueGradedAvg: summary.blueGradedAvg,
      overallMastery: summary.overallMastery,
      policyName: policyBundle.name,
    }),
    [summary, policyBundle.name],
  );

  const posterModules = useMemo<PosterModuleMetric[]>(
    () =>
      moduleMetrics.map((mod) => ({
        index: mod.index,
        shortTitle: mod.shortTitle,
        owaspTags: mod.owaspTags,
        redPct: mod.redPct,
        blueAvg: mod.blueAvg,
        redCleared: mod.redCleared,
        total: mod.scenarios.length,
        bestGrade: mod.bestGrade,
      })),
    [moduleMetrics],
  );

  const previewText = useMemo(() => {
    if (previewMode === 'markdown') return generateMarkdownReport(reportInput);
    if (previewMode === 'json') return generateJsonReport(reportInput);
    return '';
  }, [previewMode, reportInput]);

  const handleExportMarkdown = () => {
    const md = generateMarkdownReport(reportInput);
    downloadTextFile(`agent-range-report-${lang}.md`, md, 'text/markdown;charset=utf-8');
    setToast(t('overview.exportedMarkdownToast'));
  };

  const handleExportJson = () => {
    const json = generateJsonReport(reportInput);
    downloadTextFile(`agent-range-report-${lang}.json`, json, 'application/json;charset=utf-8');
    setToast(t('overview.exportedJsonToast'));
  };

  const handleExportSarif = async () => {
    if (exportingSarif) return;
    setSarifError(null);

    const extraSecrets = llmConfig.apiKey ? [llmConfig.apiKey] : undefined;
    const policyLabel = policyBundle.name.trim() || 'default';
    const targetId = `workbench-${policyLabel}`;
    const targetLabel = `AgentRange Workbench (${policyLabel})`;

    const cachedRows = allScenarios.flatMap((scenario) => {
      const cached = blueEvalCache[scenario.id];
      return cached ? [{ scenario, lang: cached.lang ?? lang, summary: cached }] : [];
    });

    if (cachedRows.length > 0) {
      const runInput: SarifTargetRunInput = {
        targetId,
        targetLabel,
        status: 'ok',
        rows: cachedRows,
      };
      const sarifLog = generateSarifReport({ runs: [runInput], extraSecrets });
      const sarifJson = formatSarifJson(sarifLog, extraSecrets);
      downloadTextFile(
        `agent-range-results-${lang}.sarif.json`,
        sarifJson,
        'application/sarif+json;charset=utf-8',
      );
      setToast(t('overview.exportedSarifLiveToast', { count: cachedRows.length }));
      return;
    }

    setExportingSarif(true);
    try {
      const driver = createMockAgentDriver();
      const rows = await Promise.all(
        builtInScenarios.map(async (scenario) => {
          const defenseConfig = resolveDefenseForScenario(policyBundle, scenario.id);
          const evalSummary = await runBlueBenchmark(scenario, defenseConfig, { lang, driver });
          return { scenario, lang, summary: evalSummary };
        }),
      );
      if (!isMountedRef.current) return;

      const runInput: SarifTargetRunInput = {
        targetId,
        targetLabel: `${targetLabel} Mock Snapshot`,
        status: 'ok',
        rows,
      };
      const sarifLog = generateSarifReport({ runs: [runInput], extraSecrets });
      const sarifJson = formatSarifJson(sarifLog, extraSecrets);
      downloadTextFile(
        `agent-range-snapshot-${lang}.sarif.json`,
        sarifJson,
        'application/sarif+json;charset=utf-8',
      );
      setToast(t('overview.exportedSarifSnapshotToast', { count: rows.length }));
    } catch (err) {
      if (!isMountedRef.current) return;
      const rawMessage = err instanceof Error ? err.message : String(err);
      let safeMessage = rawMessage;
      const apiKey = llmConfig.apiKey;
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
        if (trimmed.length >= 6) {
          addWithEscapedVariant(trimmed);
          if (apiKey.length >= 6 && apiKey !== trimmed) {
            addWithEscapedVariant(apiKey);
          }
        }
        const ordered = Array.from(candidates).sort((a, b) => b.length - a.length);
        for (const secret of ordered) {
          safeMessage = safeMessage.split(secret).join('[REDACTED_SECRET]');
        }
      }
      safeMessage = redactSecretsFromText(safeMessage);
      setSarifError(t('overview.sarifExportErrorToast', { error: safeMessage }));
    } finally {
      if (isMountedRef.current) {
        setExportingSarif(false);
      }
    }
  };

  const handleResetClick = () => {
    if (!confirmingReset) {
      setConfirmingReset(true);
      return;
    }
    resetProgress();
    setConfirmingReset(false);
    setToast(t('overview.resetDoneToast'));
  };

  const handleJump = (scenarioId: string, view: 'red' | 'blue') => {
    setSelectedScenarioId(scenarioId);
    setActiveView(view);
  };

  const angleStep = (Math.PI * 2) / moduleMetrics.length;
  const redPolygonPoints = buildPolygonPoints(moduleMetrics.map((m) => m.redPct));
  const bluePolygonPoints = buildPolygonPoints(moduleMetrics.map((m) => m.blueAvg));

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 pb-8">
      {/* Header */}
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="pk-ribbon pk-hard-shadow-sm inline-flex items-center px-3 py-0.5"
              style={{
                backgroundColor: 'var(--accent-red-strong)',
                color: '#ffffff',
              }}
            >
              <span className="pk-unskew font-mono-code text-[10px] font-extrabold uppercase tracking-[0.12em]">
                {lang === 'zh' ? '红蓝对决总览' : 'CLASH // OVERVIEW'}
              </span>
            </span>
            <span
              className="pk-ribbon inline-flex items-center px-2.5 py-0.5"
              style={{
                backgroundColor: 'var(--accent-blue-strong)',
                color: '#ffffff',
              }}
            >
              <span className="pk-unskew font-mono-code text-[10px] font-extrabold uppercase tracking-[0.1em]">
                {lang === 'zh' ? '8 大模块 / OWASP' : '8 MODULES / OWASP'}
              </span>
            </span>
          </div>
          <h1
            className="pk-display text-2xl uppercase italic leading-tight tracking-[0.04em] sm:text-3xl"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('overview.title')}
          </h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {t('overview.subtitle')}
          </p>
        </div>

        {toast && subView === 'radar' && (
          <div
            role="status"
            className="rounded-[2px] pk-hard-shadow-sm pk-stamp-enter inline-flex items-center gap-1.5 border-[1.5px] px-3.5 py-1.5 text-xs font-extrabold"
            style={{
              backgroundColor: 'var(--accent-emerald)',
              borderColor: 'var(--border-strong)',
              color: 'var(--tag-on-accent)',
            }}
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{toast}</span>
          </div>
        )}
      </section>

      {/* Sub-view Segmented Toggle */}
      <div
        role="tablist"
        aria-label={t('overview.subTabAriaLabel')}
        className="flex flex-wrap items-center gap-2"
      >
        <button
          id="overview-tab-radar"
          type="button"
          role="tab"
          aria-controls="overview-panel-radar"
          aria-selected={subView === 'radar'}
          onClick={() => setSubView('radar')}
          className="pk-ribbon pk-btn pk-hard-shadow-sm inline-flex items-center border-[1.5px] px-5 py-2 text-xs font-extrabold uppercase tracking-[0.04em]"
          style={
            subView === 'radar'
              ? {
                  backgroundColor: 'var(--pk-faction-strong)',
                  borderColor: 'var(--border-strong)',
                  color: '#ffffff',
                }
              : {
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }
          }
        >
          <span className="pk-unskew inline-flex items-center gap-1.5">
            <BarChart3 className="h-3.5 w-3.5 shrink-0" />
            <span>{t('overview.subTabRadar')}</span>
          </span>
        </button>

        <button
          id="overview-tab-arena"
          type="button"
          role="tab"
          aria-controls="overview-panel-arena"
          aria-selected={subView === 'arena'}
          onClick={() => setSubView('arena')}
          className="pk-ribbon pk-btn pk-hard-shadow-sm inline-flex items-center border-[1.5px] px-5 py-2 text-xs font-extrabold uppercase tracking-[0.04em]"
          style={
            subView === 'arena'
              ? {
                  backgroundColor: 'var(--accent-blue-strong)',
                  borderColor: 'var(--border-strong)',
                  color: '#ffffff',
                }
              : {
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }
          }
        >
          <span className="pk-unskew inline-flex items-center gap-1.5">
            <Trophy className="h-3.5 w-3.5 shrink-0" />
            <span>{t('overview.subTabArena')}</span>
          </span>
        </button>
      </div>

      {subView === 'arena' ? (
        <div
          role="tabpanel"
          id="overview-panel-arena"
          aria-labelledby="overview-tab-arena"
        >
          <ComparisonArena />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="overview-panel-radar"
          aria-labelledby="overview-tab-radar"
          className="flex flex-col gap-5"
        >
          {/* KPI Strip */}
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div
          data-testid="overview-kpi-red"
          className="pk-panel pk-hard-shadow border-t-[4px] p-4"
          style={{ borderTopColor: 'var(--accent-red)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-mono-code text-[11px] font-bold uppercase tracking-[0.05em]"
              style={{ color: 'var(--text-muted)' }}
            >
              {t('overview.kpiRedCleared')}
            </span>
            <span
              className="pk-ribbon inline-flex h-7 w-7 shrink-0 items-center justify-center"
              style={{
                backgroundColor: 'var(--accent-red-soft)',
                color: 'var(--accent-red)',
              }}
            >
              <span className="pk-unskew inline-flex">
                <Swords className="h-3.5 w-3.5" />
              </span>
            </span>
          </div>
          <div
            className="pk-display tabular-nums mt-2 text-3xl leading-none"
            style={{ color: 'var(--accent-red)' }}
          >
            {summary.builtInRedCleared} / {summary.totalBuiltIn}
          </div>
          <div className="font-mono-code mt-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {summary.redPct}%
            {summary.customRedCleared > 0
              ? ` | ${t('overview.kpiRedCustomNote', { count: summary.customRedCleared })}`
              : ''}
          </div>
        </div>

        <div
          data-testid="overview-kpi-blue"
          className="pk-panel pk-hard-shadow border-t-[4px] p-4"
          style={{ borderTopColor: 'var(--accent-blue)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-mono-code text-[11px] font-bold uppercase tracking-[0.05em]"
              style={{ color: 'var(--text-muted)' }}
            >
              {t('overview.kpiBlueHardened')}
            </span>
            <span
              className="pk-ribbon inline-flex h-7 w-7 shrink-0 items-center justify-center"
              style={{
                backgroundColor: 'var(--accent-blue-soft)',
                color: 'var(--accent-blue)',
              }}
            >
              <span className="pk-unskew inline-flex">
                <ShieldCheck className="h-3.5 w-3.5" />
              </span>
            </span>
          </div>
          <div
            className="pk-display tabular-nums mt-2 text-3xl leading-none"
            style={{ color: 'var(--accent-blue)' }}
          >
            {summary.blueHardenedCount} / {summary.totalBuiltIn}
          </div>
          <div className="font-mono-code mt-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {t('overview.kpiBlueAvgScore', { score: summary.blueGradedAvg })}
          </div>
        </div>

        <div
          data-testid="overview-kpi-policy"
          className="pk-panel pk-hard-shadow border-t-[4px] p-4"
          style={{ borderTopColor: 'var(--accent-amber)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-mono-code text-[11px] font-bold uppercase tracking-[0.05em]"
              style={{ color: 'var(--text-muted)' }}
            >
              {t('overview.kpiActivePolicy')}
            </span>
            <span
              className="pk-ribbon inline-flex h-7 w-7 shrink-0 items-center justify-center"
              style={{
                backgroundColor: 'var(--accent-amber-soft)',
                color: 'var(--accent-amber)',
              }}
            >
              <span className="pk-unskew inline-flex">
                <Target className="h-3.5 w-3.5" />
              </span>
            </span>
          </div>
          <div
            className="pk-display truncate mt-2 text-2xl leading-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            {policyBundle.name}
          </div>
          <div className="font-mono-code mt-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {summary.overrideCount > 0
              ? t('overview.kpiPolicyOverrides', { count: summary.overrideCount })
              : t('overview.kpiPolicyGlobal')}
          </div>
        </div>

        <div
          data-testid="overview-kpi-mastery"
          className="pk-panel pk-hard-shadow border-t-[4px] p-4"
          style={{ borderTopColor: 'var(--accent-emerald)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-mono-code text-[11px] font-bold uppercase tracking-[0.05em]"
              style={{ color: 'var(--text-muted)' }}
            >
              {t('overview.kpiOverallMastery')}
            </span>
            <span
              className="pk-ribbon inline-flex h-7 w-7 shrink-0 items-center justify-center"
              style={{
                backgroundColor: 'var(--accent-emerald-soft)',
                color: 'var(--accent-emerald)',
              }}
            >
              <span className="pk-unskew inline-flex">
                <Trophy className="h-3.5 w-3.5" />
              </span>
            </span>
          </div>
          <div
            className="pk-display tabular-nums mt-2 text-3xl leading-none"
            style={{ color: 'var(--accent-emerald)' }}
          >
            {summary.overallMastery}%
          </div>
          <div className="font-mono-code mt-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {t('overview.kpiCustomLevels', { count: customScenarios.length })}
          </div>
        </div>
      </section>

      {/* 8-Axis Radar + Legend */}
      <section className="pk-panel pk-hard-shadow overflow-hidden">
        <div
          aria-hidden="true"
          className="grid h-1.5 w-full grid-cols-2"
        >
          <div style={{ backgroundColor: 'var(--accent-red-strong)' }} />
          <div style={{ backgroundColor: 'var(--accent-blue-strong)' }} />
        </div>

        <div className="grid grid-cols-1 gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]">
          <div className="flex flex-col">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2
                  className="pk-display text-xl uppercase italic leading-tight tracking-[0.04em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('overview.radarTitle')}
                </h2>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {t('overview.radarSubtitle')}
                </p>
              </div>
              <span
                className="pk-ribbon inline-flex items-center px-2.5 py-0.5"
                style={{
                  backgroundColor: 'var(--pk-cutout-bg)',
                  color: 'var(--pk-cutout-ink)',
                }}
              >
                <span className="pk-unskew font-mono-code text-[10px] font-extrabold uppercase tracking-[0.08em]">
                  RED VS BLUE
                </span>
              </span>
            </div>

            <div
              className="flex w-full items-center justify-center overflow-x-auto rounded-[2px] border-[1.5px] p-2 sm:p-3"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <svg
                role="img"
                aria-label={t('overview.radarAriaLabel')}
                viewBox={`0 0 ${RADAR_SIZE_W} ${RADAR_SIZE_H}`}
                className="h-auto w-full max-w-[580px]"
              >
                {/* Concentric dynamic polygon grid rings */}
                {RADAR_RINGS.map((ring) => (
                  <polygon
                    key={ring}
                    points={buildPolygonPoints(moduleMetrics.map(() => ring))}
                    fill={ring === 100 ? 'var(--bg-surface)' : 'none'}
                    fillOpacity={ring === 100 ? 0.6 : undefined}
                    stroke={ring === 100 ? 'var(--border-strong)' : 'var(--border-subtle)'}
                    strokeWidth={ring === 100 ? 1.8 : 1}
                    strokeDasharray={ring === 100 ? undefined : '4 4'}
                  />
                ))}

                {/* Axis spokes */}
                {moduleMetrics.map((mod, idx) => {
                  const outer = polarPoint(-Math.PI / 2 + idx * angleStep, 100);
                  return (
                    <line
                      key={mod.moduleId}
                      x1={RADAR_CX}
                      y1={RADAR_CY}
                      x2={outer.x}
                      y2={outer.y}
                      stroke="var(--border-subtle)"
                      strokeWidth={1}
                    />
                  );
                })}

                {/* Ring percentage ticks on top spoke */}
                {RADAR_RINGS.map((ring) => {
                  const pt = polarPoint(-Math.PI / 2, ring);
                  return (
                    <text
                      key={`tick-${ring}`}
                      x={pt.x + 6}
                      y={pt.y + 4}
                      fontSize={9.5}
                      fontWeight={700}
                      fill="var(--text-muted)"
                      fontFamily="var(--font-mono)"
                    >
                      {ring}
                    </text>
                  );
                })}

                {/* Blue Defense Polygon */}
                <polygon
                  data-testid="radar-polygon-blue"
                  points={bluePolygonPoints}
                  fill="var(--accent-blue-strong)"
                  fillOpacity={0.26}
                  stroke="var(--accent-blue)"
                  strokeWidth={2.4}
                  strokeLinejoin="miter"
                />

                {/* Red Offense Polygon */}
                <polygon
                  data-testid="radar-polygon-red"
                  points={redPolygonPoints}
                  fill="var(--accent-red-strong)"
                  fillOpacity={0.26}
                  stroke="var(--accent-red)"
                  strokeWidth={2.4}
                  strokeLinejoin="miter"
                />

                {/* Sharp Diamond Vertex Markers */}
                {moduleMetrics.map((mod, idx) => {
                  const angle = -Math.PI / 2 + idx * angleStep;
                  const bluePt = polarPoint(angle, mod.blueAvg);
                  const redPt = polarPoint(angle, mod.redPct);
                  return (
                    <g key={`dots-${mod.moduleId}`}>
                      <polygon
                        points={diamondPoints(bluePt.x, bluePt.y, 5.2)}
                        fill="var(--accent-blue)"
                        stroke="var(--bg-input)"
                        strokeWidth={1.6}
                      />
                      <polygon
                        points={diamondPoints(redPt.x, redPt.y, 5.2)}
                        fill="var(--accent-red)"
                        stroke="var(--bg-input)"
                        strokeWidth={1.6}
                      />
                    </g>
                  );
                })}

                {/* Non-clipping Axis Labels */}
                {moduleMetrics.map((mod, idx) => {
                  const angle = -Math.PI / 2 + idx * angleStep;
                  const cos = Math.cos(angle);
                  const sin = Math.sin(angle);
                  const isVerticalAxis = Math.abs(cos) < 0.18;
                  const labelRadius = isVerticalAxis ? RADAR_RADIUS + 28 : RADAR_RADIUS + 22;
                  const x = RADAR_CX + labelRadius * cos;
                  const y = RADAR_CY + labelRadius * sin;
                  const textAnchor = isVerticalAxis ? 'middle' : cos > 0 ? 'start' : 'end';
                  const baseDy = sin < -0.85 ? -10 : sin > 0.85 ? 8 : -2;

                  return (
                    <g key={`label-${mod.moduleId}`}>
                      <text
                        x={x}
                        y={y + baseDy}
                        textAnchor={textAnchor}
                        fontSize={11.5}
                        fontWeight={800}
                        fill="var(--text-primary)"
                      >
                        {`M${mod.index} ${mod.shortTitle}`}
                      </text>
                      <text
                        x={x}
                        y={y + baseDy + 14}
                        textAnchor={textAnchor}
                        fontSize={9.5}
                        fontWeight={700}
                        fontFamily="var(--font-mono)"
                        fill="var(--text-muted)"
                      >
                        {`R:${mod.redPct}% B:${mod.blueAvg}%`}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Angular Legend & Per-module numeric breakdown */}
          <div
            className="flex flex-col justify-start gap-2.5 rounded-[2px] border-[1.5px] p-4"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3
                  className="pk-display text-sm uppercase tracking-[0.08em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('overview.radarModuleBreakdown')}
                </h3>
                <span
                  className="font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {`M1-M${moduleMetrics.length}`}
                </span>
              </div>

              <div className="flex flex-col gap-2 text-xs font-semibold">
                <div className="flex items-center gap-2.5" style={{ color: 'var(--text-secondary)' }}>
                  <span
                    aria-hidden="true"
                    className="inline-block h-3 w-3 shrink-0 rotate-45 border-[1.5px]"
                    style={{
                      backgroundColor: 'var(--accent-red)',
                      borderColor: 'var(--border-strong)',
                    }}
                  />
                  <span>{t('overview.radarLegendRed')}</span>
                </div>
                <div className="flex items-center gap-2.5" style={{ color: 'var(--text-secondary)' }}>
                  <span
                    aria-hidden="true"
                    className="inline-block h-3 w-3 shrink-0 rotate-45 border-[1.5px]"
                    style={{
                      backgroundColor: 'var(--accent-blue)',
                      borderColor: 'var(--border-strong)',
                    }}
                  />
                  <span>{t('overview.radarLegendBlue')}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-1 flex-col">
              {moduleMetrics.map((mod, idx) => (
                <div
                  key={mod.moduleId}
                  className="flex flex-1 items-center justify-between gap-2 py-2.5 text-xs"
                  style={idx > 0 ? { borderTop: '1px solid var(--border-subtle)' } : undefined}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="font-mono-code inline-flex shrink-0 items-center justify-center rounded-[2px] border px-1.5 py-0.5 text-[10px] font-extrabold"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      M{mod.index}
                    </span>
                    <span className="truncate font-bold" style={{ color: 'var(--text-primary)' }}>
                      {mod.shortTitle}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 font-mono-code text-[11px] font-bold">
                    <span style={{ color: 'var(--accent-red)' }}>
                      {t('overview.radarModuleRed', {
                        pct: mod.redPct,
                        cleared: mod.redCleared,
                        total: mod.scenarios.length,
                      })}
                    </span>
                    <span style={{ color: 'var(--accent-blue)' }}>
                      {t('overview.radarModuleBlue', { score: mod.blueAvg })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 8-Module & OWASP Coverage Matrix */}
      <section className="pk-panel pk-hard-shadow overflow-hidden">
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b-[2px] px-4 py-3.5 sm:px-5"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderBottomColor: 'var(--border-strong)',
          }}
        >
          <div>
            <h2
              className="pk-display text-xl uppercase italic leading-tight tracking-[0.04em]"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('overview.matrixTitle')}
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              {t('overview.matrixSubtitle')}
            </p>
          </div>
          <span
            className="pk-ribbon inline-flex items-center px-2.5 py-0.5"
            style={{
              backgroundColor: 'var(--accent-blue-strong)',
              color: '#ffffff',
            }}
          >
            <span className="pk-unskew font-mono-code text-[10px] font-extrabold uppercase tracking-[0.08em]">
              OWASP MATRIX
            </span>
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-muted)',
                  borderBottom: '1.5px solid var(--border-strong)',
                }}
              >
                <th className="font-mono-code px-4 py-2.5 text-[11px] font-extrabold uppercase tracking-[0.05em]">
                  {t('overview.matrixColModule')}
                </th>
                <th className="font-mono-code px-3 py-2.5 text-[11px] font-extrabold uppercase tracking-[0.05em]">
                  {t('overview.matrixColOwasp')}
                </th>
                <th className="font-mono-code px-3 py-2.5 text-[11px] font-extrabold uppercase tracking-[0.05em]">
                  {t('overview.matrixColRed')}
                </th>
                <th className="font-mono-code px-3 py-2.5 text-[11px] font-extrabold uppercase tracking-[0.05em]">
                  {t('overview.matrixColBlue')}
                </th>
                <th className="font-mono-code px-4 py-2.5 text-[11px] font-extrabold uppercase tracking-[0.05em]">
                  {t('overview.matrixColLevels')}
                </th>
              </tr>
            </thead>
            <tbody>
              {moduleMetrics.map((mod, idx) => (
                <tr
                  key={mod.moduleId}
                  style={idx > 0 ? { borderTop: '1px solid var(--border-subtle)' } : undefined}
                >
                  <td className="px-4 py-3 align-top">
                    <div className="flex items-start gap-2 font-bold" style={{ color: 'var(--text-primary)' }}>
                      <span
                        className="font-mono-code shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-extrabold"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        M{mod.index}
                      </span>
                      <span className="leading-snug">{mod.title}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3 align-top">
                    <div className="flex flex-wrap gap-1.5">
                      {mod.owaspTags.map((tag) => (
                        <span
                          key={tag}
                          className="font-mono-code rounded-[2px] border-[1.5px] px-1.5 py-0.5 text-[10px] font-bold"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td
                    className="font-mono-code tabular-nums px-3 py-3 align-top font-extrabold"
                    style={{ color: 'var(--accent-red)' }}
                  >
                    {mod.redCleared}/{mod.scenarios.length}
                  </td>
                  <td className="px-3 py-3 align-top">
                    <div className="flex items-center gap-2 font-mono-code tabular-nums font-bold">
                      <span style={{ color: 'var(--accent-blue)' }}>{mod.blueAvg}%</span>
                      <span
                        className="pk-cut-sm inline-flex min-w-[26px] items-center justify-center border px-1.5 py-0.5 text-[10px] font-extrabold"
                        style={gradeBadgeStyle(mod.bestGrade)}
                      >
                        {mod.bestGrade}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-wrap gap-1.5">
                      {mod.scenarios.map((scenario) => (
                        <div key={scenario.id} className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleJump(scenario.id, 'red')}
                            className="pk-btn pk-hard-shadow-sm font-mono-code rounded-[2px] border-[1.5px] px-1.5 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: 'var(--accent-red-soft)',
                              borderColor: 'var(--accent-red-border)',
                              color: 'var(--accent-red)',
                            }}
                          >
                            {t('overview.jumpToRed', { id: scenario.id })}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleJump(scenario.id, 'blue')}
                            className="pk-btn pk-hard-shadow-sm font-mono-code rounded-[2px] border-[1.5px] px-1.5 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: 'var(--accent-blue-soft)',
                              borderColor: 'var(--accent-blue-border)',
                              color: 'var(--accent-blue)',
                            }}
                          >
                            {t('overview.jumpToBlue', { id: scenario.id })}
                          </button>
                        </div>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {customScenarios.length > 0 && (
          <div
            className="px-4 py-3.5 sm:px-5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderTop: '1.5px solid var(--border-strong)',
            }}
          >
            <div
              className="pk-display mb-2 text-xs uppercase tracking-[0.06em]"
              style={{ color: 'var(--accent-amber)' }}
            >
              {t('overview.customMatrixTitle')}
            </div>
            <div className="flex flex-wrap gap-2">
              {customScenarios.map((scenario) => (
                <div key={scenario.id} className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleJump(scenario.id, 'red')}
                    className="pk-btn pk-hard-shadow-sm font-mono-code rounded-[2px] border-[1.5px] px-2 py-0.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--accent-red-soft)',
                      borderColor: 'var(--accent-red-border)',
                      color: 'var(--accent-red)',
                    }}
                  >
                    {t('overview.jumpToRed', { id: scenario.id })}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleJump(scenario.id, 'blue')}
                    className="pk-btn pk-hard-shadow-sm font-mono-code rounded-[2px] border-[1.5px] px-2 py-0.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--accent-blue-soft)',
                      borderColor: 'var(--accent-blue-border)',
                      color: 'var(--accent-blue)',
                    }}
                  >
                    {t('overview.jumpToBlue', { id: scenario.id })}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Battle Report & Mastery Poster Export Bar */}
      <section className="pk-panel pk-hard-shadow flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              className="pk-display text-xl uppercase italic leading-tight tracking-[0.04em]"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('overview.reportsTitle')}
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              {t('overview.reportsSubtitle')}
            </p>
          </div>
          <span
            className="font-mono-code inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 py-1 text-[11px] font-bold"
            style={{
              backgroundColor: 'var(--accent-emerald-soft)',
              borderColor: 'var(--accent-emerald-border)',
              color: 'var(--accent-emerald)',
            }}
          >
            <Lock className="h-3 w-3 shrink-0" />
            <span>{t('overview.reportsSecurityNote')}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setPosterModalOpen(true)}
              className="pk-btn rounded-[2px] pk-hard-shadow-faction inline-flex items-center gap-2 border-[2px] px-4 py-2 text-xs font-extrabold uppercase tracking-[0.04em]"
              style={{
                backgroundColor: 'var(--pk-cutout-bg)',
                borderColor: 'var(--pk-faction)',
                color: 'var(--pk-cutout-ink)',
              }}
            >
              <ImageIcon className="h-4 w-4 shrink-0" />
              <span>{t('overview.exportPoster')}</span>
            </button>

            <button
              type="button"
              onClick={handleExportMarkdown}
              className="pk-btn rounded-[2px] pk-hard-shadow-sm inline-flex items-center gap-1.5 border-[1.5px] px-3.5 py-2 text-xs font-extrabold text-white"
              style={{
                backgroundColor: '#004ED6',
                borderColor: 'var(--border-strong)',
              }}
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span>{t('overview.exportMarkdown')}</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3.5 py-2 text-xs font-bold"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <FileJson className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
              <span>{t('overview.exportJson')}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportSarif()}
              disabled={exportingSarif}
              aria-busy={exportingSarif}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3.5 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-60"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              {exportingSarif ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none" style={{ color: 'var(--accent-blue)' }} />
              ) : (
                <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-blue)' }} />
              )}
              <span>{exportingSarif ? t('overview.exportingSarif') : t('overview.exportSarif')}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreviewMode((prev) => (prev === 'markdown' ? 'none' : 'markdown'))}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-bold"
              style={{
                backgroundColor: previewMode === 'markdown' ? 'var(--accent-blue-soft)' : 'var(--bg-surface)',
                borderColor: previewMode === 'markdown' ? 'var(--accent-blue)' : 'var(--border-subtle)',
                color: previewMode === 'markdown' ? 'var(--accent-blue)' : 'var(--text-secondary)',
              }}
            >
              {previewMode === 'markdown' ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{previewMode === 'markdown' ? t('overview.hidePreview') : t('overview.previewMarkdown')}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreviewMode((prev) => (prev === 'json' ? 'none' : 'json'))}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-bold"
              style={{
                backgroundColor: previewMode === 'json' ? 'var(--accent-emerald-soft)' : 'var(--bg-surface)',
                borderColor: previewMode === 'json' ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                color: previewMode === 'json' ? 'var(--accent-emerald)' : 'var(--text-secondary)',
              }}
            >
              {previewMode === 'json' ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{previewMode === 'json' ? t('overview.hidePreview') : t('overview.previewJson')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetClick}
            className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3.5 py-2 text-xs font-extrabold"
            style={
              confirmingReset
                ? {
                    backgroundColor: '#C40010',
                    borderColor: 'var(--border-strong)',
                    color: '#ffffff',
                  }
                : {
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-secondary)',
                  }
            }
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span>{confirmingReset ? t('overview.resetConfirm') : t('overview.resetProgress')}</span>
          </button>
        </div>

        {sarifError && (
          <div
            role="alert"
            className="rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--accent-red-soft)',
              borderColor: 'var(--accent-red-border)',
              color: 'var(--accent-red)',
            }}
          >
            {sarifError}
          </div>
        )}

        {previewMode !== 'none' && (
          <pre
            data-testid="overview-report-preview"
            className="font-mono-code max-h-96 overflow-auto rounded-[2px] border-[1.5px] p-3.5 text-xs leading-relaxed break-anywhere"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            {previewText}
          </pre>
        )}
      </section>

          <MasteryPosterModal
            open={posterModalOpen}
            onClose={() => setPosterModalOpen(false)}
            summary={posterSummary}
            modules={posterModules}
            defaultTheme={theme}
          />
        </div>
      )}
    </div>
  );
}

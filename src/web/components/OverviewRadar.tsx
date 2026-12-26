import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileText,
  Image as ImageIcon,
  Lock,
  RotateCcw,
  ShieldCheck,
  Swords,
  Target,
  Trophy,
} from 'lucide-react';
import { generateJsonReport, generateMarkdownReport } from '../../engine/reports/reportGenerator';
import { MODULE_META } from '../../engine/scenarios/index';
import type { DefenseGrade, ModuleId, Scenario } from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';
import { useWorkbenchStore } from '../state/useWorkbenchStore';
import type { PosterModuleMetric } from '../utils/posterGenerator';
import { MasteryPosterModal } from './MasteryPosterModal';

const RADAR_SIZE_W = 500;
const RADAR_SIZE_H = 380;
const RADAR_CX = RADAR_SIZE_W / 2;
const RADAR_CY = RADAR_SIZE_H / 2 + 4;
const RADAR_RADIUS = 114;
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
      backgroundColor: 'var(--accent-emerald-soft)',
      borderColor: 'var(--accent-emerald-border)',
      color: 'var(--accent-emerald)',
    };
  }
  if (grade === 'B' || grade === 'C') {
    return {
      backgroundColor: 'var(--accent-amber-soft)',
      borderColor: 'var(--accent-amber-border)',
      color: 'var(--accent-amber)',
    };
  }
  if (grade === 'D' || grade === 'F') {
    return {
      backgroundColor: 'var(--accent-red-soft)',
      borderColor: 'var(--accent-red-border)',
      color: 'var(--accent-red)',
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
    policyBundle,
    attemptHistory,
    theme,
    setSelectedScenarioId,
    setActiveView,
    resetProgress,
  } = useWorkbenchStore();

  const [previewMode, setPreviewMode] = useState<'none' | 'markdown' | 'json'>('none');
  const [posterModalOpen, setPosterModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);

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
      <section className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl" style={{ color: 'var(--text-primary)' }}>
            {t('overview.title')}
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            {t('overview.subtitle')}
          </p>
        </div>
        {toast && (
          <div
            role="status"
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--accent-emerald-soft)',
              borderColor: 'var(--accent-emerald-border)',
              color: 'var(--accent-emerald)',
            }}
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{toast}</span>
          </div>
        )}
      </section>

      {/* KPI Strip */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div
          data-testid="overview-kpi-red"
          className="rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>{t('overview.kpiRedCleared')}</span>
            <Swords className="h-4 w-4" style={{ color: 'var(--accent-red)' }} />
          </div>
          <div className="mt-2 font-mono-code text-2xl font-bold" style={{ color: 'var(--accent-red)' }}>
            {summary.builtInRedCleared} / {summary.totalBuiltIn}
          </div>
          <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {summary.redPct}%
            {summary.customRedCleared > 0
              ? ` | ${t('overview.kpiRedCustomNote', { count: summary.customRedCleared })}`
              : ''}
          </div>
        </div>

        <div
          data-testid="overview-kpi-blue"
          className="rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>{t('overview.kpiBlueHardened')}</span>
            <ShieldCheck className="h-4 w-4" style={{ color: 'var(--accent-blue)' }} />
          </div>
          <div className="mt-2 font-mono-code text-2xl font-bold" style={{ color: 'var(--accent-blue)' }}>
            {summary.blueHardenedCount} / {summary.totalBuiltIn}
          </div>
          <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {t('overview.kpiBlueAvgScore', { score: summary.blueGradedAvg })}
          </div>
        </div>

        <div
          data-testid="overview-kpi-policy"
          className="rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>{t('overview.kpiActivePolicy')}</span>
            <Target className="h-4 w-4" style={{ color: 'var(--accent-amber)' }} />
          </div>
          <div className="mt-2 truncate font-mono-code text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
            {policyBundle.name}
          </div>
          <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {summary.overrideCount > 0
              ? t('overview.kpiPolicyOverrides', { count: summary.overrideCount })
              : t('overview.kpiPolicyGlobal')}
          </div>
        </div>

        <div
          data-testid="overview-kpi-mastery"
          className="rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>{t('overview.kpiOverallMastery')}</span>
            <Trophy className="h-4 w-4" style={{ color: 'var(--accent-emerald)' }} />
          </div>
          <div className="mt-2 font-mono-code text-2xl font-bold" style={{ color: 'var(--accent-emerald)' }}>
            {summary.overallMastery}%
          </div>
          <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {t('overview.kpiCustomLevels', { count: customScenarios.length })}
          </div>
        </div>
      </section>

      {/* 6-Axis Radar + Legend */}
      <section
        className="grid grid-cols-1 gap-4 rounded-xl border p-4 sm:p-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-col items-center">
          <div className="mb-2 w-full">
            <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {t('overview.radarTitle')}
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              {t('overview.radarSubtitle')}
            </p>
          </div>

          <div className="flex w-full items-center justify-center overflow-x-auto">
            <svg
              role="img"
              aria-label={t('overview.radarAriaLabel')}
              viewBox={`0 0 ${RADAR_SIZE_W} ${RADAR_SIZE_H}`}
              className="h-auto w-full max-w-[500px]"
            >
              {/* Concentric hexagonal grid rings */}
              {RADAR_RINGS.map((ring) => (
                <polygon
                  key={ring}
                  points={buildPolygonPoints(moduleMetrics.map(() => ring))}
                  fill="none"
                  stroke="var(--border-subtle)"
                  strokeWidth={ring === 100 ? 1.4 : 1}
                  strokeDasharray={ring === 100 ? undefined : '4 3'}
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
                    fontSize={10}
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
                fillOpacity={0.22}
                stroke="var(--accent-blue)"
                strokeWidth={2}
                strokeLinejoin="round"
              />

              {/* Red Offense Polygon */}
              <polygon
                data-testid="radar-polygon-red"
                points={redPolygonPoints}
                fill="var(--accent-red-strong)"
                fillOpacity={0.22}
                stroke="var(--accent-red)"
                strokeWidth={2}
                strokeLinejoin="round"
              />

              {/* Data Vertex Dots */}
              {moduleMetrics.map((mod, idx) => {
                const angle = -Math.PI / 2 + idx * angleStep;
                const bluePt = polarPoint(angle, mod.blueAvg);
                const redPt = polarPoint(angle, mod.redPct);
                return (
                  <g key={`dots-${mod.moduleId}`}>
                    <circle cx={bluePt.x} cy={bluePt.y} r={3.5} fill="var(--accent-blue)" />
                    <circle cx={redPt.x} cy={redPt.y} r={3.5} fill="var(--accent-red)" />
                  </g>
                );
              })}

              {/* Axis Labels */}
              {moduleMetrics.map((mod, idx) => {
                const angle = -Math.PI / 2 + idx * angleStep;
                const labelRadius = RADAR_RADIUS + 26;
                const x = RADAR_CX + labelRadius * Math.cos(angle);
                const y = RADAR_CY + labelRadius * Math.sin(angle);
                const cos = Math.cos(angle);
                const textAnchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
                const baseDy = idx === 0 ? -4 : idx === 3 ? 8 : 0;

                return (
                  <g key={`label-${mod.moduleId}`}>
                    <text
                      x={x}
                      y={y + baseDy}
                      textAnchor={textAnchor}
                      fontSize={12}
                      fontWeight={700}
                      fill="var(--text-primary)"
                    >
                      {`M${mod.index} ${mod.shortTitle}`}
                    </text>
                    <text
                      x={x}
                      y={y + baseDy + 15}
                      textAnchor={textAnchor}
                      fontSize={10}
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

        {/* Legend & Per-module numeric list */}
        <div
          className="flex flex-col justify-between gap-4 rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {t('overview.radarModuleBreakdown')}
            </h3>
            <div className="flex flex-col gap-1.5 text-xs">
              <div className="flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                <span
                  className="inline-block h-3 w-3 shrink-0 rounded-sm border"
                  style={{
                    backgroundColor: 'var(--accent-red-soft)',
                    borderColor: 'var(--accent-red)',
                  }}
                />
                <span>{t('overview.radarLegendRed')}</span>
              </div>
              <div className="flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                <span
                  className="inline-block h-3 w-3 shrink-0 rounded-sm border"
                  style={{
                    backgroundColor: 'var(--accent-blue-soft)',
                    borderColor: 'var(--accent-blue)',
                  }}
                />
                <span>{t('overview.radarLegendBlue')}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col">
            {moduleMetrics.map((mod, idx) => (
              <div
                key={mod.moduleId}
                className="flex items-center justify-between gap-2 py-2.5 text-xs"
                style={idx > 0 ? { borderTop: '1px solid var(--border-subtle)' } : undefined}
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {`M${mod.index} ${mod.shortTitle}`}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3 font-mono-code text-[11px]">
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
      </section>

      {/* 6-Module & OWASP Coverage Matrix */}
      <section
        className="overflow-hidden rounded-xl border"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className="border-b px-4 py-3.5 sm:px-5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            {t('overview.matrixTitle')}
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
            {t('overview.matrixSubtitle')}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-muted)',
                }}
              >
                <th className="px-4 py-2.5 font-semibold">{t('overview.matrixColModule')}</th>
                <th className="px-3 py-2.5 font-semibold">{t('overview.matrixColOwasp')}</th>
                <th className="px-3 py-2.5 font-semibold">{t('overview.matrixColRed')}</th>
                <th className="px-3 py-2.5 font-semibold">{t('overview.matrixColBlue')}</th>
                <th className="px-4 py-2.5 font-semibold">{t('overview.matrixColLevels')}</th>
              </tr>
            </thead>
            <tbody>
              {moduleMetrics.map((mod, idx) => (
                <tr
                  key={mod.moduleId}
                  style={idx > 0 ? { borderTop: '1px solid var(--border-subtle)' } : undefined}
                >
                  <td className="px-4 py-3 align-top">
                    <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      <span className="font-mono-code mr-1.5" style={{ color: 'var(--accent-blue)' }}>
                        M{mod.index}
                      </span>
                      {mod.title}
                    </div>
                  </td>
                  <td className="px-3 py-3 align-top">
                    <div className="flex flex-wrap gap-1">
                      {mod.owaspTags.map((tag) => (
                        <span
                          key={tag}
                          className="font-mono-code rounded border px-1.5 py-0.5 text-[10px] font-semibold"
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
                  <td className="px-3 py-3 align-top font-mono-code font-semibold" style={{ color: 'var(--accent-red)' }}>
                    {mod.redCleared}/{mod.scenarios.length}
                  </td>
                  <td className="px-3 py-3 align-top">
                    <div className="flex items-center gap-2 font-mono-code">
                      <span style={{ color: 'var(--accent-blue)' }}>{mod.blueAvg}%</span>
                      <span
                        className="rounded border px-1.5 py-0.5 text-[10px] font-bold"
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
                            className="font-mono-code rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-85"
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
                            className="font-mono-code rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-85"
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
            className="px-4 py-3 sm:px-5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <div className="mb-2 text-xs font-semibold" style={{ color: 'var(--accent-amber)' }}>
              {t('overview.customMatrixTitle')}
            </div>
            <div className="flex flex-wrap gap-2">
              {customScenarios.map((scenario) => (
                <div key={scenario.id} className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleJump(scenario.id, 'red')}
                    className="font-mono-code rounded border px-2 py-0.5 text-[10px] font-semibold"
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
                    className="font-mono-code rounded border px-2 py-0.5 text-[10px] font-semibold"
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

      {/* Battle Report Export & Reset */}
      <section
        className="flex flex-col gap-4 rounded-xl border p-4 sm:p-5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {t('overview.reportsTitle')}
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              {t('overview.reportsSubtitle')}
            </p>
          </div>
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
            style={{
              backgroundColor: 'var(--accent-emerald-soft)',
              borderColor: 'var(--accent-emerald-border)',
              color: 'var(--accent-emerald)',
            }}
          >
            <Lock className="h-3 w-3" />
            {t('overview.reportsSecurityNote')}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold text-white"
              style={{
                backgroundColor: 'var(--accent-blue-strong)',
                borderColor: 'var(--accent-blue)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              <FileText className="h-3.5 w-3.5" />
              <span>{t('overview.exportMarkdown')}</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <FileJson className="h-3.5 w-3.5" style={{ color: 'var(--accent-emerald)' }} />
              <span>{t('overview.exportJson')}</span>
            </button>

            <button
              type="button"
              onClick={() => setPosterModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent-emerald-soft)',
                borderColor: 'var(--accent-emerald)',
                color: 'var(--accent-emerald)',
              }}
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>{t('overview.exportPoster')}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreviewMode((prev) => (prev === 'markdown' ? 'none' : 'markdown'))}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: previewMode === 'markdown' ? 'var(--accent-blue-soft)' : 'transparent',
                borderColor: previewMode === 'markdown' ? 'var(--accent-blue-border)' : 'var(--border-subtle)',
                color: previewMode === 'markdown' ? 'var(--accent-blue)' : 'var(--text-secondary)',
              }}
            >
              {previewMode === 'markdown' ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{previewMode === 'markdown' ? t('overview.hidePreview') : t('overview.previewMarkdown')}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreviewMode((prev) => (prev === 'json' ? 'none' : 'json'))}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: previewMode === 'json' ? 'var(--accent-emerald-soft)' : 'transparent',
                borderColor: previewMode === 'json' ? 'var(--accent-emerald-border)' : 'var(--border-subtle)',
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
            className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors"
            style={
              confirmingReset
                ? {
                    backgroundColor: 'var(--accent-red-soft)',
                    borderColor: 'var(--accent-red-border)',
                    color: 'var(--accent-red)',
                  }
                : {
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }
            }
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{confirmingReset ? t('overview.resetConfirm') : t('overview.resetProgress')}</span>
          </button>
        </div>

        {previewMode !== 'none' && (
          <pre
            data-testid="overview-report-preview"
            className="font-mono-code max-h-96 overflow-auto rounded-lg border p-3.5 text-xs leading-relaxed break-anywhere"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-subtle)',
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
  );
}

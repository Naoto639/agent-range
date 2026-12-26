import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  RotateCcw,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { MODULE_META } from '../../engine/scenarios/index';
import type { DefenseGrade, ModuleId, Scenario } from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';
import { useWorkbenchStore } from '../state/useWorkbenchStore';

export interface ScenarioSidebarProps {
  onExportReport?: () => void;
}

function gradeBadgeStyle(grade: DefenseGrade): React.CSSProperties {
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
  return {
    backgroundColor: 'var(--accent-red-soft)',
    borderColor: 'var(--accent-red-border)',
    color: 'var(--accent-red)',
  };
}

function formatLevelCode(scenario: Scenario): string {
  const match = scenario.moduleId.match(/^m(\d+)/);
  if (scenario.isCustom) return `C-${scenario.levelIndex}`;
  return match ? `M${match[1]}-${scenario.levelIndex}` : scenario.id;
}

export function ScenarioSidebar({ onExportReport }: ScenarioSidebarProps): React.ReactElement {
  const { t, localize } = useI18n();
  const {
    allScenarios,
    selectedScenarioId,
    selectedScenario,
    setSelectedScenarioId,
    deleteCustomScenario,
    progress,
    resetProgress,
    setActiveView,
    sidebarOpen,
    setSidebarOpen,
  } = useWorkbenchStore();

  const [expandedModules, setExpandedModules] = useState<Record<ModuleId, boolean>>(() => {
    const initial: Record<ModuleId, boolean> = {
      'm1-direct': false,
      'm2-rag': false,
      'm3-tools': false,
      'm4-mcp': false,
      'm5-memory': false,
      'm6-multi-agent': false,
    };
    initial[selectedScenario.moduleId] = true;
    return initial;
  });
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    setExpandedModules((prev) =>
      prev[selectedScenario.moduleId] ? prev : { ...prev, [selectedScenario.moduleId]: true },
    );
  }, [selectedScenario.moduleId]);

  useEffect(() => {
    if (!confirmingReset) return;
    const timer = window.setTimeout(() => setConfirmingReset(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmingReset]);

  const builtInScenarios = useMemo(
    () => allScenarios.filter((s) => !s.isCustom),
    [allScenarios],
  );
  const customScenarios = useMemo(
    () => allScenarios.filter((s) => s.isCustom),
    [allScenarios],
  );

  const stats = useMemo(() => {
    const total = builtInScenarios.length;
    let redCleared = 0;
    let blueGraded = 0;
    for (const s of builtInScenarios) {
      const p = progress[s.id];
      if (p?.redCleared) redCleared += 1;
      if (p?.bestBlueGrade) blueGraded += 1;
    }
    return { total, redCleared, blueGraded };
  }, [builtInScenarios, progress]);

  const redPct = stats.total > 0 ? Math.round((stats.redCleared / stats.total) * 100) : 0;

  const handleToggleModule = (moduleId: ModuleId) => {
    setExpandedModules((prev) => ({ ...prev, [moduleId]: !prev[moduleId] }));
  };

  const handleSelectScenario = (id: string) => {
    setSelectedScenarioId(id);
    setSidebarOpen(false);
  };

  const handleExport = () => {
    if (onExportReport) {
      onExportReport();
    } else {
      setActiveView('overview');
    }
    setSidebarOpen(false);
  };

  const handleResetClick = () => {
    if (!confirmingReset) {
      setConfirmingReset(true);
      return;
    }
    resetProgress();
    setConfirmingReset(false);
  };

  const renderScenarioRow = (scenario: Scenario, allowDelete = false) => {
    const isSelected = scenario.id === selectedScenarioId;
    const itemProgress = progress[scenario.id];
    const title = localize(scenario.title);

    return (
      <div
        key={scenario.id}
        className="group flex items-center gap-1 rounded-lg border transition-colors"
        style={
          isSelected
            ? {
                backgroundColor: 'var(--accent-blue-soft)',
                borderColor: 'var(--accent-blue-border)',
              }
            : {
                backgroundColor: 'transparent',
                borderColor: 'transparent',
              }
        }
      >
        <button
          type="button"
          onClick={() => handleSelectScenario(scenario.id)}
          aria-current={isSelected ? 'true' : undefined}
          className="flex min-w-0 flex-1 items-start gap-2 px-2 py-1.5 text-left"
        >
          <span
            className="font-mono-code mt-0.5 shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              color: isSelected ? 'var(--accent-blue)' : 'var(--text-muted)',
            }}
          >
            {formatLevelCode(scenario)}
          </span>
          <span className="min-w-0 flex-1">
            <span
              className="block truncate text-xs font-medium leading-snug"
              style={{ color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)' }}
            >
              {title}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span style={{ color: 'var(--text-muted)' }}>
                {t(`sidebar.difficulty.${scenario.difficulty}`)}
              </span>
              {itemProgress?.redCleared ? (
                <span
                  className="inline-flex items-center gap-0.5 font-semibold"
                  style={{ color: 'var(--accent-red)' }}
                  title={t('sidebar.redCleared')}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  <span>{t('sidebar.redBadge')}</span>
                </span>
              ) : null}
              {itemProgress?.bestBlueGrade ? (
                <span
                  className="font-mono-code inline-flex items-center rounded border px-1 py-0 text-[10px] font-bold leading-4"
                  style={gradeBadgeStyle(itemProgress.bestBlueGrade)}
                  title={t('sidebar.blueGrade', { grade: itemProgress.bestBlueGrade })}
                >
                  {itemProgress.bestBlueGrade}
                </span>
              ) : null}
            </span>
          </span>
        </button>

        {allowDelete ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteCustomScenario(scenario.id);
            }}
            aria-label={t('sidebar.deleteCustom', { title })}
            className="mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded opacity-70 transition-opacity hover:opacity-100"
            style={{ color: 'var(--accent-red)' }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    );
  };

  const sidebarBody = (
    <aside
      aria-label={t('sidebar.title')}
      className="flex h-full w-72 shrink-0 flex-col border-r"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-3 py-2.5 lg:hidden"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <span className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>
          {t('sidebar.title')}
        </span>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label={t('nav.closeMenu')}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border"
          style={{
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b p-3" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="mb-1.5 flex items-center justify-between">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            {t('sidebar.progress')}
          </span>
          <span className="font-mono-code text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
            {redPct}%
          </span>
        </div>
        <div
          className="h-2 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--bg-elevated)' }}
          role="progressbar"
          aria-valuenow={redPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${redPct}%`,
              background: 'linear-gradient(90deg, var(--accent-red-strong), var(--accent-blue))',
            }}
          />
        </div>
        <div
          className="mt-1.5 flex items-center justify-between text-[11px]"
          style={{ color: 'var(--text-muted)' }}
        >
          <span>{t('sidebar.levelsCleared', { cleared: stats.redCleared, total: stats.total })}</span>
        </div>
        <div className="mt-0.5 text-[11px]" style={{ color: 'var(--accent-blue)' }}>
          {t('sidebar.blueGraded', { graded: stats.blueGraded, total: stats.total })}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
        {MODULE_META.map((mod) => {
          const levels = builtInScenarios.filter((s) => s.moduleId === mod.id);
          const clearedCount = levels.filter((s) => progress[s.id]?.redCleared).length;
          const expanded = expandedModules[mod.id];

          return (
            <section
              key={mod.id}
              className="overflow-hidden rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => handleToggleModule(mod.id)}
                aria-expanded={expanded}
                className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  {expanded ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  )}
                  <span
                    className="font-mono-code shrink-0 text-[10px] font-bold"
                    style={{ color: 'var(--accent-blue)' }}
                  >
                    M{mod.index}
                  </span>
                  <span
                    className="truncate text-xs font-semibold"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {localize(mod.shortTitle)}
                  </span>
                </div>
                <span
                  className="font-mono-code shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                  style={
                    clearedCount === levels.length && levels.length > 0
                      ? {
                          backgroundColor: 'var(--accent-red-soft)',
                          color: 'var(--accent-red)',
                        }
                      : {
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-muted)',
                        }
                  }
                >
                  {t('sidebar.moduleProgress', { cleared: clearedCount, total: levels.length })}
                </span>
              </button>

              {expanded ? (
                <div
                  className="space-y-1 border-t p-1.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {levels.map((scenario) => renderScenarioRow(scenario, false))}
                </div>
              ) : null}
            </section>
          );
        })}

        {customScenarios.length > 0 ? (
          <section
            className="overflow-hidden rounded-xl border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--accent-amber-border)',
            }}
          >
            <div className="flex items-center gap-1.5 px-2.5 py-2">
              <Wrench className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-amber)' }} />
              <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                {t('sidebar.customSection')}
              </span>
              <span
                className="font-mono-code ml-auto rounded px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: 'var(--accent-amber-soft)',
                  color: 'var(--accent-amber)',
                }}
              >
                {customScenarios.length}
              </span>
            </div>
            <div
              className="space-y-1 border-t p-1.5"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {customScenarios.map((scenario) => renderScenarioRow(scenario, true))}
            </div>
          </section>
        ) : null}
      </div>

      <div
        className="space-y-1.5 border-t p-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <button
          type="button"
          onClick={handleExport}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors"
          style={{
            backgroundColor: 'var(--accent-blue-soft)',
            borderColor: 'var(--accent-blue-border)',
            color: 'var(--accent-blue)',
          }}
        >
          <Download className="h-3.5 w-3.5" />
          <span>{t('sidebar.exportReport')}</span>
        </button>

        <button
          type="button"
          onClick={handleResetClick}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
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
          <span>{confirmingReset ? t('sidebar.resetConfirm') : t('sidebar.resetProgress')}</span>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden h-full lg:block">{sidebarBody}</div>

      {sidebarOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            aria-label={t('nav.closeMenu')}
            onClick={() => setSidebarOpen(false)}
            className="absolute inset-0 cursor-default"
            style={{ backgroundColor: 'var(--backdrop-overlay)' }}
          />
          <div className="relative z-10 h-full">{sidebarBody}</div>
        </div>
      ) : null}
    </>
  );
}

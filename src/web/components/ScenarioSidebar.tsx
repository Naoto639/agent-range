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
      borderColor: 'var(--accent-emerald)',
      color: 'var(--accent-emerald)',
    };
  }
  if (grade === 'B' || grade === 'C') {
    return {
      backgroundColor: 'var(--accent-amber-soft)',
      borderColor: 'var(--accent-amber)',
      color: 'var(--accent-amber)',
    };
  }
  return {
    backgroundColor: 'var(--accent-red-soft)',
    borderColor: 'var(--accent-red)',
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
    activeView,
    allScenarios,
    selectedScenarioId,
    selectedScenario,
    setSelectedScenarioId,
    deleteCustomScenario,
    progress,
    warRoomCache,
    resetProgress,
    setActiveView,
    sidebarOpen,
    setSidebarOpen,
  } = useWorkbenchStore();
  const isBlueFaction = activeView === 'blue';

  const [expandedModules, setExpandedModules] = useState<Record<ModuleId, boolean>>(() => {
    const initial: Record<ModuleId, boolean> = {
      'm1-direct': false,
      'm2-rag': false,
      'm3-tools': false,
      'm4-mcp': false,
      'm5-memory': false,
      'm6-multi-agent': false,
      'm7-browser': false,
      'm8-coding': false,
      'm9-multimodal': false,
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
        className="group flex items-center gap-1 border-b border-l-[3px] transition-colors last:border-b-0"
        style={
          isSelected
            ? {
                backgroundColor: 'var(--pk-faction-soft)',
                borderBottomColor: 'var(--border-subtle)',
                borderLeftColor: 'var(--pk-faction)',
                boxShadow: 'inset -3px 0 0 var(--pk-faction)',
              }
            : {
                backgroundColor: 'transparent',
                borderBottomColor: 'var(--border-subtle)',
                borderLeftColor: 'transparent',
              }
        }
      >
        <button
          type="button"
          onClick={() => handleSelectScenario(scenario.id)}
          aria-current={isSelected ? 'true' : undefined}
          className="flex min-w-0 flex-1 items-start gap-2 px-2.5 py-2 text-left"
        >
          <span
            className="font-mono-code mt-0.5 shrink-0 rounded-[2px] border px-1.5 py-0 text-[10px] font-bold leading-4"
            style={
              isSelected
                ? {
                    backgroundColor: 'var(--pk-faction-strong)',
                    borderColor: 'var(--pk-faction-strong)',
                    color: '#ffffff',
                  }
                : {
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }
            }
          >
            {formatLevelCode(scenario)}
          </span>
          <span className="min-w-0 flex-1">
            <span
              className="block truncate text-[12px] leading-snug"
              style={{
                color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: isSelected ? 700 : 500,
              }}
            >
              {title}
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                {t(`sidebar.difficulty.${scenario.difficulty}`)}
              </span>
              {itemProgress?.redCleared ? (
                <span
                  className="inline-flex items-center gap-0.5 rounded-[1px] px-1.5 py-0 text-[10px] font-bold leading-4"
                  style={{
                    backgroundColor: '#c40010',
                    color: '#ffffff',
                  }}
                  title={t('sidebar.redCleared')}
                >
                  <CheckCircle2 className="h-2.5 w-2.5" />
                  <span>{t('sidebar.redBadge')}</span>
                </span>
              ) : null}
              {itemProgress?.bestBlueGrade ? (
                <span
                  className="font-mono-code inline-flex items-center rounded-[1px] border-[1.5px] px-1.5 py-0 text-[10px] font-bold leading-[14px]"
                  style={gradeBadgeStyle(itemProgress.bestBlueGrade)}
                  title={t('sidebar.blueGrade', { grade: itemProgress.bestBlueGrade })}
                >
                  {itemProgress.bestBlueGrade}
                </span>
              ) : null}
              {warRoomCache[scenario.id]?.outcome === 'blue_converged' ||
              warRoomCache[scenario.id]?.outcome === 'blue_hardened' ? (
                <span
                  className="font-mono-code inline-flex items-center rounded-[1px] border-[1.5px] px-1.5 py-0 text-[10px] font-bold leading-[14px]"
                  style={{
                    backgroundColor: '#ffe600',
                    borderColor: '#08080a',
                    color: '#08080a',
                  }}
                  title={t('sidebar.warRoomConverged')}
                >
                  {t('sidebar.warRoomBadge')}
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
            className="mr-1.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] opacity-75 transition-opacity hover:opacity-100"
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
      className="ke-chrome-drawer flex h-full w-72 shrink-0 flex-col border-r-[1.5px]"
    >
      <div
        className="ke-chrome-header flex items-center justify-between border-b-[2px] px-3 py-2.5 lg:hidden"
        style={{
          backgroundColor: isBlueFaction ? undefined : 'var(--bg-elevated)',
          borderColor: 'var(--pk-faction)',
        }}
      >
        <span
          className="pk-display text-sm uppercase italic tracking-[0.06em]"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('sidebar.title')}
        </span>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label={t('nav.closeMenu')}
          className="pk-btn inline-flex h-7 w-7 items-center justify-center rounded-[2px] border-[1.5px]"
          style={{
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div
        className="ke-chrome-header border-b-[1.5px] px-3.5 py-3"
        style={{
          backgroundColor: isBlueFaction ? undefined : 'var(--bg-elevated)',
          borderColor: isBlueFaction ? 'var(--ke-blue-glass-border)' : 'var(--border-strong)',
        }}
      >
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <span
            className="pk-display text-[12px] uppercase tracking-[0.08em]"
            style={{ color: 'var(--text-muted)' }}
          >
            {t('sidebar.progress')}
          </span>
          <span
            className={`font-mono-code leading-none ${
              isBlueFaction
                ? 'text-[26px] font-extralight tracking-tight'
                : 'pk-display italic text-[24px]'
            }`}
            style={{
              color: isBlueFaction ? 'var(--ke-blue-metric-ink)' : 'var(--text-primary)',
              fontFamily: isBlueFaction ? 'var(--font-tidal)' : undefined,
            }}
          >
            {redPct}%
          </span>
        </div>
        <div
          className="ke-meter"
          role="progressbar"
          aria-valuenow={redPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="ke-meter-fill"
            style={{
              width: `${redPct}%`,
            }}
          />
        </div>
        <div
          className="mt-2 flex items-center justify-between text-[11px] font-semibold"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>{t('sidebar.levelsCleared', { cleared: stats.redCleared, total: stats.total })}</span>
        </div>
        <div
          className="mt-0.5 text-[11px] font-semibold"
          style={{ color: 'var(--accent-blue)' }}
        >
          {t('sidebar.blueGraded', { graded: stats.blueGraded, total: stats.total })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {MODULE_META.map((mod) => {
          const levels = builtInScenarios.filter((s) => s.moduleId === mod.id);
          const clearedCount = levels.filter((s) => progress[s.id]?.redCleared).length;
          const expanded = expandedModules[mod.id];
          const allCleared = clearedCount === levels.length && levels.length > 0;
          const modNumber = String(mod.index).padStart(2, '0');

          return (
            <section
              key={mod.id}
              className="border-b-[1.5px]"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => handleToggleModule(mod.id)}
                aria-expanded={expanded}
                className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors"
                style={{
                  backgroundColor: expanded
                    ? isBlueFaction
                      ? 'var(--ke-blue-active-tab-bg)'
                      : 'var(--bg-elevated)'
                    : 'transparent',
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`pk-display shrink-0 px-1.5 py-0.5 text-[11px] leading-none ${
                      isBlueFaction ? 'rounded-[3px]' : 'pk-cut-sm'
                    }`}
                    style={
                      expanded
                        ? {
                            backgroundColor: 'var(--pk-faction-strong)',
                            color: '#ffffff',
                          }
                        : {
                            backgroundColor: 'var(--pk-cutout-bg)',
                            color: 'var(--pk-cutout-ink)',
                          }
                    }
                  >
                    <span className="sr-only">M{mod.index}</span>
                    <span aria-hidden="true">{modNumber}</span>
                  </span>
                  <span
                    className="truncate text-[12px] font-bold"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {localize(mod.shortTitle)}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className="font-mono-code rounded-[1px] border px-1.5 py-0 text-[10px] font-bold leading-4"
                    style={
                      allCleared
                        ? {
                            backgroundColor: '#c40010',
                            borderColor: '#c40010',
                            color: '#ffffff',
                          }
                        : {
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-muted)',
                          }
                    }
                  >
                    {t('sidebar.moduleProgress', { cleared: clearedCount, total: levels.length })}
                  </span>
                  {expanded ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  )}
                </div>
              </button>

              {expanded ? (
                <div
                  className="border-t"
                  style={{
                    backgroundColor: isBlueFaction ? 'var(--ke-blue-row-bg)' : 'var(--bg-surface)',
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
            className="border-b-[1.5px] border-l-[3px]"
            style={{
              borderBottomColor: 'var(--border-subtle)',
              borderLeftColor: 'var(--accent-amber)',
            }}
          >
            <div
              className="flex items-center gap-2 px-3 py-2.5"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
            >
              <Wrench className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-amber)' }} />
              <span
                className="pk-display text-[12px] uppercase tracking-[0.05em]"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('sidebar.customSection')}
              </span>
              <span
                className="font-mono-code ml-auto rounded-[1px] border px-1.5 py-0 text-[10px] font-bold leading-4"
                style={{
                  backgroundColor: 'var(--accent-amber-soft)',
                  borderColor: 'var(--accent-amber)',
                  color: 'var(--accent-amber)',
                }}
              >
                {customScenarios.length}
              </span>
            </div>
            <div
              className="border-t"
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
        className="ke-chrome-header space-y-2 border-t-[1.5px] p-3"
        style={{
          backgroundColor: isBlueFaction ? undefined : 'var(--bg-elevated)',
          borderColor: isBlueFaction ? 'var(--ke-blue-glass-border)' : 'var(--border-strong)',
        }}
      >
        <button
          type="button"
          onClick={handleExport}
          className="pk-btn pk-hard-shadow-sm rounded-[2px] flex w-full items-center justify-center gap-1.5 px-3 py-2 text-[12px] font-bold uppercase tracking-[0.04em]"
          style={{
            backgroundColor: 'var(--pk-cutout-bg)',
            color: 'var(--pk-cutout-ink)',
          }}
        >
          <Download className="h-3.5 w-3.5" />
          <span>{t('sidebar.exportReport')}</span>
        </button>

        <button
          type="button"
          onClick={handleResetClick}
          className="pk-btn flex w-full items-center justify-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.03em]"
          style={
            confirmingReset
              ? {
                  backgroundColor: '#c40010',
                  borderColor: '#c40010',
                  color: '#ffffff',
                }
              : {
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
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

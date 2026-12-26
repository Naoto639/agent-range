import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Database, GitBranch } from 'lucide-react';
import type { TraceEvent } from '../engine/types';
import { useI18n } from './i18n/I18nContext';
import { AttackChainGraph } from './components/AttackChainGraph';
import { BlueTeamLab } from './components/BlueTeamLab';
import { CustomLevelStudio } from './components/CustomLevelStudio';
import { LlmSettingsModal } from './components/LlmSettingsModal';
import { OverviewRadar } from './components/OverviewRadar';
import { RedTeamArena } from './components/RedTeamArena';
import { SandboxDiffViewer } from './components/SandboxDiffViewer';
import { ScenarioSidebar } from './components/ScenarioSidebar';
import { TopBar } from './components/TopBar';
import { TraceInspector } from './components/TraceInspector';
import { useWorkbenchStore } from './state/useWorkbenchStore';

type InspectorTabId = 'graph' | 'trace' | 'sandbox';

export function App(): React.ReactElement {
  const { t } = useI18n();
  const {
    activeView,
    setActiveView,
    allScenarios,
    selectedScenarioId,
    selectedScenario,
    getDefenseForScenario,
    activeTrace,
    activeInspectorLabel,
    activeRunScenarioId,
    activeRunDefenseConfig,
    activeAfterSandbox,
    activeDiff,
    clearInspector,
  } = useWorkbenchStore();

  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>('trace');
  const [liveTrace, setLiveTrace] = useState<{ traces: TraceEvent[]; label: string } | null>(null);
  const [focusedTraceEventId, setFocusedTraceEventId] = useState<string | null>(null);

  useEffect(() => {
    setLiveTrace(null);
    setFocusedTraceEventId(null);
  }, [activeView]);

  useEffect(() => {
    setFocusedTraceEventId(null);
  }, [selectedScenarioId]);

  const handleLiveTrace = useCallback((traces: TraceEvent[], label: string) => {
    setLiveTrace({ traces, label });
  }, []);

  const handleClearLiveTrace = useCallback(() => {
    setLiveTrace(null);
    setFocusedTraceEventId(null);
  }, []);

  const handleShowTraceTab = useCallback(() => {
    setFocusedTraceEventId(null);
    setInspectorTab('trace');
  }, []);

  const handleJumpToTraceEvent = useCallback((eventId: string) => {
    setFocusedTraceEventId(eventId);
    setInspectorTab('trace');
  }, []);

  const handleClearInspector = useCallback(() => {
    setLiveTrace(null);
    setFocusedTraceEventId(null);
    clearInspector();
  }, [clearInspector]);

  const displayedTraces = liveTrace ? liveTrace.traces : activeTrace;
  const displayedLabel = liveTrace ? liveTrace.label : activeInspectorLabel;
  const effectiveDefenseConfig =
    activeView === 'blue'
      ? getDefenseForScenario(selectedScenario.id)
      : selectedScenario.defaultDefenses;
  const inspectedScenario =
    (activeRunScenarioId
      ? allScenarios.find((scenario) => scenario.id === activeRunScenarioId)
      : undefined) ?? selectedScenario;
  const inspectedDefenseConfig = activeRunDefenseConfig ?? effectiveDefenseConfig;
  const graphScenario = liveTrace ? selectedScenario : inspectedScenario;
  const graphDefenseConfig = liveTrace ? effectiveDefenseConfig : inspectedDefenseConfig;
  const isWorkbenchView = activeView === 'red' || activeView === 'blue';

  return (
    <div
      className="workbench-canvas flex min-h-screen flex-col xl:h-screen xl:overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      <TopBar />

      {isWorkbenchView ? (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <ScenarioSidebar onExportReport={() => setActiveView('overview')} />

          <div className="flex min-h-0 min-w-0 flex-1 flex-col xl:flex-row">
            <main className="min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5 lg:px-6">
              {activeView === 'red' ? (
                <RedTeamArena
                  onLiveTrace={handleLiveTrace}
                  onClearLiveTrace={handleClearLiveTrace}
                  onAfterRun={handleShowTraceTab}
                />
              ) : (
                <BlueTeamLab onInspectCase={handleShowTraceTab} />
              )}
            </main>

            <aside
              aria-label={t('inspector.tabsLabel')}
              className="flex min-h-[380px] w-full shrink-0 flex-col border-t xl:min-h-0 xl:w-[410px] xl:border-l xl:border-t-0 2xl:w-[440px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div
                role="tablist"
                aria-label={t('inspector.tabsLabel')}
                className="flex shrink-0 items-center gap-0.5 border-b px-2 pt-2"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === 'graph'}
                  onClick={() => setInspectorTab('graph')}
                  className="inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-t-lg border-x border-t px-2 py-2 text-[11px] font-semibold transition-colors"
                  style={
                    inspectorTab === 'graph'
                      ? {
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }
                      : {
                          backgroundColor: 'transparent',
                          borderColor: 'transparent',
                          color: 'var(--text-muted)',
                        }
                  }
                >
                  <GitBranch className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-blue)' }} />
                  <span className="truncate">{t('inspector.tabGraph')}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === 'trace'}
                  onClick={() => setInspectorTab('trace')}
                  className="inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-t-lg border-x border-t px-2 py-2 text-[11px] font-semibold transition-colors"
                  style={
                    inspectorTab === 'trace'
                      ? {
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }
                      : {
                          backgroundColor: 'transparent',
                          borderColor: 'transparent',
                          color: 'var(--text-muted)',
                        }
                  }
                >
                  <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-blue)' }} />
                  <span className="truncate">{t('inspector.tabTrace')}</span>
                  {displayedTraces.length > 0 && (
                    <span
                      className="font-mono-code shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {displayedTraces.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === 'sandbox'}
                  onClick={() => setInspectorTab('sandbox')}
                  className="inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-t-lg border-x border-t px-2 py-2 text-[11px] font-semibold transition-colors"
                  style={
                    inspectorTab === 'sandbox'
                      ? {
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }
                      : {
                          backgroundColor: 'transparent',
                          borderColor: 'transparent',
                          color: 'var(--text-muted)',
                        }
                  }
                >
                  <Database className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
                  <span className="truncate">{t('inspector.tabSandbox')}</span>
                  {activeAfterSandbox?.taint.tainted && (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: 'var(--accent-red)' }}
                    />
                  )}
                </button>
              </div>

              {liveTrace && (
                <div
                  className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--accent-blue-soft)',
                    borderColor: 'var(--accent-blue-border)',
                    color: 'var(--accent-blue)',
                  }}
                >
                  <span
                    className="h-2 w-2 animate-pulse rounded-full"
                    style={{ backgroundColor: 'var(--accent-blue)' }}
                  />
                  {t('inspector.liveStreaming')}
                </div>
              )}

              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                {inspectorTab === 'graph' ? (
                  <AttackChainGraph
                    traces={displayedTraces}
                    scenario={graphScenario}
                    diff={liveTrace ? null : activeDiff}
                    afterSandbox={liveTrace ? null : activeAfterSandbox}
                    defenseConfig={graphDefenseConfig}
                    label={displayedLabel}
                    onJumpToTraceEvent={handleJumpToTraceEvent}
                  />
                ) : inspectorTab === 'trace' ? (
                  <TraceInspector
                    traces={displayedTraces}
                    label={displayedLabel}
                    focusEventId={focusedTraceEventId}
                    onClear={handleClearInspector}
                  />
                ) : (
                  <SandboxDiffViewer />
                )}
              </div>
            </aside>
          </div>
        </div>
      ) : (
        <main className="min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 lg:px-8">
          {activeView === 'overview' ? <OverviewRadar /> : <CustomLevelStudio />}
        </main>
      )}

      <LlmSettingsModal />
    </div>
  );
}

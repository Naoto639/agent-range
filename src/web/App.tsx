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
import { WarRoomArena } from './components/WarRoomArena';
import { useWorkbenchStore } from './state/useWorkbenchStore';

type InspectorTabId = 'graph' | 'trace' | 'sandbox';
type FactionId = 'red' | 'blue' | 'clash';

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

  const faction: FactionId =
    activeView === 'red' ? 'red' : activeView === 'blue' ? 'blue' : 'clash';

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.faction = faction;
    }
  }, [faction]);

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
  const isWorkbenchView =
    activeView === 'red' || activeView === 'blue' || activeView === 'warroom';

  const inspectorTabStyle = (active: boolean): React.CSSProperties =>
    active
      ? {
          backgroundColor: faction === 'blue' ? 'var(--ke-blue-active-tab-bg)' : 'var(--bg-surface)',
          color: 'var(--text-primary)',
          borderBottomColor: faction === 'blue' ? 'var(--ke-secondary-accent)' : 'var(--pk-faction)',
        }
      : {
          backgroundColor: 'transparent',
          color: 'var(--text-muted)',
          borderBottomColor: 'transparent',
        };

  return (
    <div
      data-faction={faction}
      data-palette={faction === 'blue' ? 'blue' : 'red-black'}
      className="workbench-canvas relative flex min-h-screen flex-col xl:h-screen xl:overflow-hidden"
      style={{
        color: 'var(--text-primary)',
      }}
    >
      {/* v5 Living Visual Media Stage Backdrop (zero pointer interception) */}
      <div className="ke-stage" aria-hidden="true">
        {faction === 'red' ? (
          <svg
            viewBox="0 0 420 420"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            style={{
              position: 'absolute',
              right: '-44px',
              bottom: '-52px',
              width: '400px',
              height: '400px',
              opacity: 0.14,
              pointerEvents: 'none',
            }}
          >
            <polygon
              points="210,12 232,164 358,64 260,188 408,210 256,232 350,356 228,256 210,408 188,254 66,350 162,228 12,210 166,188 74,66 190,164"
              fill="var(--ke-faction)"
            />
            <polygon
              points="210,136 276,210 210,284 144,210"
              fill="var(--bg-canvas)"
              stroke="var(--text-primary)"
              strokeWidth="2"
            />
            <path
              d="M24 44 H58 M41 27 V61 M362 376 H396 M379 359 V393"
              stroke="var(--text-primary)"
              strokeWidth="2"
            />
          </svg>
        ) : faction === 'blue' ? (
          <>
            <svg
              viewBox="0 0 1200 220"
              preserveAspectRatio="none"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              style={{
                position: 'absolute',
                left: 0,
                bottom: 0,
                width: '100%',
                height: '220px',
                opacity: 0.2,
                pointerEvents: 'none',
              }}
            >
              <path
                d="M0 130 C220 70, 380 190, 620 124 C860 58, 1020 165, 1200 108"
                stroke="var(--ke-faction-text)"
                strokeWidth="1.5"
              />
              <path
                d="M0 162 C260 112, 440 212, 700 148 C920 96, 1060 185, 1200 142"
                stroke="var(--ke-faction)"
                strokeWidth="1.2"
                opacity="0.75"
              />
            </svg>
            <svg
              className="ke-stage-lunar-orbit"
              viewBox="0 0 420 420"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              style={{
                position: 'absolute',
                right: '310px',
                top: '46px',
                width: '420px',
                height: '420px',
                opacity: 0.16,
                pointerEvents: 'none',
              }}
            >
              <circle
                cx="210"
                cy="210"
                r="186"
                stroke="var(--ke-faction-text)"
                strokeWidth="1"
                strokeDasharray="5 8"
              />
              <circle cx="210" cy="210" r="142" stroke="var(--ke-faction)" strokeWidth="1.5" />
              <circle
                cx="210"
                cy="210"
                r="98"
                stroke="var(--ke-faction-text)"
                strokeWidth="0.9"
                opacity="0.6"
              />
              <path
                d="M224 146 A64 64 0 1 0 224 274 A48 48 0 1 1 224 146 Z"
                fill="var(--ke-faction-text)"
                opacity="0.55"
              />
            </svg>
          </>
        ) : (
          <>
            <svg
              viewBox="0 0 360 360"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              style={{
                position: 'absolute',
                left: '-56px',
                bottom: '-56px',
                width: '340px',
                height: '340px',
                opacity: 0.11,
                pointerEvents: 'none',
              }}
            >
              <polygon
                points="180,10 198,140 306,54 222,160 350,180 220,198 300,306 196,220 180,350 162,218 56,300 138,196 10,180 142,160 64,56 164,140"
                fill="var(--ke-faction)"
              />
            </svg>
            <svg
              className="ke-stage-lunar-orbit"
              viewBox="0 0 380 380"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              style={{
                position: 'absolute',
                right: '-32px',
                top: '48px',
                width: '360px',
                height: '360px',
                opacity: 0.14,
                pointerEvents: 'none',
              }}
            >
              <circle
                cx="190"
                cy="190"
                r="164"
                stroke="var(--accent-blue)"
                strokeWidth="1"
                strokeDasharray="5 8"
              />
              <circle cx="190" cy="190" r="122" stroke="var(--accent-blue-strong)" strokeWidth="1.5" />
            </svg>
          </>
        )}
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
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
              ) : activeView === 'blue' ? (
                <BlueTeamLab onInspectCase={handleShowTraceTab} />
              ) : (
                <WarRoomArena onInspectRound={handleShowTraceTab} />
              )}
            </main>

            <aside
              aria-label={t('inspector.tabsLabel')}
              className="ke-chrome-drawer flex min-h-[380px] w-full shrink-0 flex-col border-t-[1.5px] xl:min-h-0 xl:w-[410px] xl:border-l-[1.5px] xl:border-t-0 2xl:w-[440px]"
            >
              <div
                role="tablist"
                aria-label={t('inspector.tabsLabel')}
                className="ke-chrome-header flex shrink-0 items-stretch border-b-[1.5px]"
                style={{
                  backgroundColor: faction === 'blue' ? undefined : 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === 'graph'}
                  onClick={() => setInspectorTab('graph')}
                  className="pk-btn pk-display inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 border-b-[3px] border-r px-2 py-2.5 text-[12px] uppercase tracking-[0.04em]"
                  style={{
                    ...inspectorTabStyle(inspectorTab === 'graph'),
                    borderRightColor: 'var(--border-subtle)',
                  }}
                >
                  <GitBranch
                    className="h-3.5 w-3.5 shrink-0"
                    style={{
                      color:
                        inspectorTab === 'graph' ? 'var(--pk-faction-text)' : 'var(--text-muted)',
                    }}
                  />
                  <span className="truncate">{t('inspector.tabGraph')}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === 'trace'}
                  onClick={() => setInspectorTab('trace')}
                  className="pk-btn pk-display inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 border-b-[3px] border-r px-2 py-2.5 text-[12px] uppercase tracking-[0.04em]"
                  style={{
                    ...inspectorTabStyle(inspectorTab === 'trace'),
                    borderRightColor: 'var(--border-subtle)',
                  }}
                >
                  <Activity
                    className="h-3.5 w-3.5 shrink-0"
                    style={{
                      color:
                        inspectorTab === 'trace' ? 'var(--pk-faction-text)' : 'var(--text-muted)',
                    }}
                  />
                  <span className="truncate">{t('inspector.tabTrace')}</span>
                  {displayedTraces.length > 0 && (
                    <span
                      className="font-mono-code shrink-0 rounded-[2px] px-1.5 py-0 text-[10px] font-bold leading-4"
                      style={
                        inspectorTab === 'trace'
                          ? {
                              backgroundColor: 'var(--pk-faction-strong)',
                              color: 'var(--pk-faction-ink)',
                            }
                          : {
                              backgroundColor: 'var(--bg-subtle)',
                              color: 'var(--text-secondary)',
                            }
                      }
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
                  className="pk-btn pk-display inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 border-b-[3px] px-2 py-2.5 text-[12px] uppercase tracking-[0.04em]"
                  style={inspectorTabStyle(inspectorTab === 'sandbox')}
                >
                  <Database
                    className="h-3.5 w-3.5 shrink-0"
                    style={{
                      color:
                        inspectorTab === 'sandbox' ? 'var(--accent-emerald)' : 'var(--text-muted)',
                    }}
                  />
                  <span className="truncate">{t('inspector.tabSandbox')}</span>
                  {activeAfterSandbox?.taint.tainted && (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rotate-45"
                      style={{ backgroundColor: 'var(--accent-red)' }}
                    />
                  )}
                </button>
              </div>

              {liveTrace && (
                <div
                  className="flex shrink-0 items-center gap-2 border-b-[1.5px] border-l-[3px] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider"
                  style={{
                    backgroundColor: 'var(--pk-faction-soft)',
                    borderBottomColor: 'var(--pk-faction-border)',
                    borderLeftColor: 'var(--pk-faction)',
                    color: 'var(--pk-faction-text)',
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rotate-45 animate-pulse motion-reduce:animate-none"
                    style={{ backgroundColor: 'var(--pk-faction)' }}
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
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Database,
  ShieldCheck,
  Swords,
  Wrench,
} from 'lucide-react';
import type { TraceEvent } from '../engine/types';
import { useI18n } from './i18n/I18nContext';
import { BlueTeamLab } from './components/BlueTeamLab';
import { LlmSettingsModal } from './components/LlmSettingsModal';
import { RedTeamArena } from './components/RedTeamArena';
import { SandboxDiffViewer } from './components/SandboxDiffViewer';
import { ScenarioSidebar } from './components/ScenarioSidebar';
import { TopBar } from './components/TopBar';
import { TraceInspector } from './components/TraceInspector';
import { useWorkbenchStore } from './state/useWorkbenchStore';

type InspectorTabId = 'trace' | 'sandbox';

export function App(): React.ReactElement {
  const { t } = useI18n();
  const {
    activeView,
    setActiveView,
    activeTrace,
    activeInspectorLabel,
    activeAfterSandbox,
    clearInspector,
  } = useWorkbenchStore();

  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>('trace');
  const [liveTrace, setLiveTrace] = useState<{ traces: TraceEvent[]; label: string } | null>(null);

  useEffect(() => {
    setLiveTrace(null);
  }, [activeView]);

  const handleLiveTrace = useCallback((traces: TraceEvent[], label: string) => {
    setLiveTrace({ traces, label });
  }, []);

  const handleClearLiveTrace = useCallback(() => {
    setLiveTrace(null);
  }, []);

  const handleShowTraceTab = useCallback(() => {
    setInspectorTab('trace');
  }, []);

  const handleClearInspector = useCallback(() => {
    setLiveTrace(null);
    clearInspector();
  }, [clearInspector]);

  const displayedTraces = liveTrace ? liveTrace.traces : activeTrace;
  const displayedLabel = liveTrace ? liveTrace.label : activeInspectorLabel;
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
                className="flex shrink-0 items-center border-b px-2 pt-2"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === 'trace'}
                  onClick={() => setInspectorTab('trace')}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-t-lg border-x border-t px-3 py-2 text-xs font-semibold transition-colors"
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
                  <Activity className="h-3.5 w-3.5" style={{ color: 'var(--accent-blue)' }} />
                  <span>{t('inspector.tabTrace')}</span>
                  {displayedTraces.length > 0 && (
                    <span
                      className="font-mono-code rounded-full px-1.5 py-0.5 text-[10px]"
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
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-t-lg border-x border-t px-3 py-2 text-xs font-semibold transition-colors"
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
                  <Database className="h-3.5 w-3.5" style={{ color: 'var(--accent-emerald)' }} />
                  <span>{t('inspector.tabSandbox')}</span>
                  {activeAfterSandbox?.taint.tainted && (
                    <span
                      className="h-2 w-2 rounded-full"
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
                {inspectorTab === 'trace' ? (
                  <TraceInspector
                    traces={displayedTraces}
                    label={displayedLabel}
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
        <main className="flex flex-1 items-center justify-center p-6">
          <div
            className="flex w-full max-w-xl flex-col items-center gap-4 rounded-2xl border p-8 text-center"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="flex h-12 w-12 items-center justify-center rounded-xl border"
              style={
                activeView === 'overview'
                  ? {
                      backgroundColor: 'var(--accent-emerald-soft)',
                      borderColor: 'var(--accent-emerald-border)',
                      color: 'var(--accent-emerald)',
                    }
                  : {
                      backgroundColor: 'var(--accent-amber-soft)',
                      borderColor: 'var(--accent-amber-border)',
                      color: 'var(--accent-amber)',
                    }
              }
            >
              {activeView === 'overview' ? (
                <BarChart3 className="h-6 w-6" />
              ) : (
                <Wrench className="h-6 w-6" />
              )}
            </div>
            <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
              {activeView === 'overview'
                ? t('placeholder.overviewTitle')
                : t('placeholder.customTitle')}
            </h1>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {activeView === 'overview'
                ? t('placeholder.overviewDesc')
                : t('placeholder.customDesc')}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setActiveView('red')}
                className="inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--accent-red-soft)',
                  borderColor: 'var(--accent-red-border)',
                  color: 'var(--accent-red)',
                }}
              >
                <Swords className="h-3.5 w-3.5" />
                {t('placeholder.backToRed')}
              </button>
              <button
                type="button"
                onClick={() => setActiveView('blue')}
                className="inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--accent-blue-soft)',
                  borderColor: 'var(--accent-blue-border)',
                  color: 'var(--accent-blue)',
                }}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {t('placeholder.goToBlue')}
              </button>
            </div>
          </div>
        </main>
      )}

      <LlmSettingsModal />
    </div>
  );
}

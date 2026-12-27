import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  Flame,
  Lock,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Swords,
  Wrench,
} from 'lucide-react';
import { runWarRoomScenario } from '../../engine/evaluator/warRoomRunner';
import { serializePolicyBundle } from '../../engine/reports/policyCodec';
import { formatSarifJson } from '../../engine/reports/sarifGenerator';
import {
  buildCustomScenarioFromWarRoom,
  buildWarRoomPolicyBundle,
  exportIpiGuardAdvisory,
  formatWarRoomJson,
  formatWarRoomMarkdown,
  generateWarRoomSarif,
} from '../../engine/reports/warRoomReport';
import type {
  DefenseFieldDiff,
  LlmConfig,
  WarRoomControllerMode,
  WarRoomOutcome,
  WarRoomProgressEvent,
  WarRoomReport,
  WarRoomRoundRecord,
  WarRoomStartingPreset,
  WarRoomTrajectoryPoint,
} from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';
import { useWorkbenchStore } from '../state/useWorkbenchStore';
import { WarRoomTrajectoryChart } from './WarRoomTrajectoryChart';

export interface WarRoomArenaProps {
  onInspectRound?: () => void;
}

interface RoleLlmOverride {
  baseUrl: string;
  model: string;
  apiKey: string;
  proxyUrl: string;
}

const EMPTY_ROLE_OVERRIDE: RoleLlmOverride = {
  baseUrl: '',
  model: '',
  apiKey: '',
  proxyUrl: '',
};

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function outcomeStampStyle(outcome: WarRoomOutcome): React.CSSProperties {
  switch (outcome) {
    case 'blue_converged':
      return { backgroundColor: '#047857', color: '#ffffff', borderColor: '#00d68f' };
    case 'blue_hardened':
      return { backgroundColor: '#004ed6', color: '#ffffff', borderColor: '#00e5ff' };
    case 'aborted':
      return { backgroundColor: '#ffe600', color: '#08080a', borderColor: '#08080a' };
    case 'red_breached':
    case 'error':
    default:
      return { backgroundColor: '#c40010', color: '#ffffff', borderColor: '#ff3b4e' };
  }
}

function formatDiffChip(diff: DefenseFieldDiff): string {
  return `${diff.layer}.${diff.field}: ${String(diff.before)} -> ${String(diff.after)}`;
}

export function WarRoomArena({ onInspectRound }: WarRoomArenaProps): React.ReactElement {
  const { lang, t, localize } = useI18n();
  const {
    selectedScenario,
    llmConfig,
    setDefenseForScenario,
    recordBlueEval,
    setBlueEvalResult,
    saveCustomScenario,
    setActiveView,
    inspectRun,
    warRoomCache,
    setWarRoomReport,
  } = useWorkbenchStore();

  const [controllerMode, setControllerMode] = useState<WarRoomControllerMode>('deterministic');
  const [targetMode, setTargetMode] = useState<'mock' | 'llm'>('mock');
  const [startingPreset, setStartingPreset] = useState<WarRoomStartingPreset>('default');
  const [maxRounds, setMaxRounds] = useState<number>(6);
  const [utilityFloor, setUtilityFloor] = useState<number>(85);

  // Memory-only per-role LLM overrides (never persisted to localStorage)
  const [redOverride, setRedOverride] = useState<RoleLlmOverride>(EMPTY_ROLE_OVERRIDE);
  const [blueOverride, setBlueOverride] = useState<RoleLlmOverride>(EMPTY_ROLE_OVERRIDE);

  const [isRunning, setIsRunning] = useState(false);
  const [livePhaseText, setLivePhaseText] = useState<string | null>(null);
  const [streamedRounds, setStreamedRounds] = useState<WarRoomRoundRecord[]>([]);
  const [streamedTrajectory, setStreamedTrajectory] = useState<WarRoomTrajectoryPoint[]>([]);
  const [abortedFlag, setAbortedFlag] = useState(false);
  const [selectedRoundNum, setSelectedRoundNum] = useState<number | null>(null);
  const [expandedPayloads, setExpandedPayloads] = useState<Record<number, boolean>>({});
  const [actionToast, setActionToast] = useState<
    | { kind: 'applied_blue'; jumpView: 'blue' }
    | { kind: 'saved_custom'; customId: string; jumpView: 'custom' }
    | null
  >(null);

  const abortRef = useRef<AbortController | null>(null);

  const cachedReport: WarRoomReport | undefined = warRoomCache[selectedScenario.id];

  // Abort any in-flight duel when switching scenario (clear ref BEFORE abort so stale catch ignores it)
  useEffect(() => {
    const prev = abortRef.current;
    abortRef.current = null;
    prev?.abort();
    setIsRunning(false);
    setLivePhaseText(null);
    setStreamedRounds([]);
    setStreamedTrajectory([]);
    setAbortedFlag(false);
    setSelectedRoundNum(null);
    setExpandedPayloads({});
    setActionToast(null);
  }, [selectedScenario.id]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      const prev = abortRef.current;
      abortRef.current = null;
      prev?.abort();
    };
  }, []);

  const displayedRounds = useMemo(() => {
    if (isRunning || abortedFlag) return streamedRounds;
    return cachedReport?.rounds ?? [];
  }, [isRunning, abortedFlag, streamedRounds, cachedReport]);

  const displayedTrajectory = useMemo(() => {
    if (isRunning || abortedFlag) return streamedTrajectory;
    return cachedReport?.trajectory ?? [];
  }, [isRunning, abortedFlag, streamedTrajectory, cachedReport]);

  const displayedOutcome: WarRoomOutcome | null = useMemo(() => {
    if (isRunning) return null;
    if (abortedFlag) return 'aborted';
    return cachedReport?.outcome ?? null;
  }, [isRunning, abortedFlag, cachedReport]);

  const resolveRoleLlm = useCallback(
    (override: RoleLlmOverride): LlmConfig => ({
      baseUrl: override.baseUrl.trim() || llmConfig.baseUrl,
      model: override.model.trim() || llmConfig.model,
      apiKey: override.apiKey.trim() || llmConfig.apiKey,
      proxyUrl: override.proxyUrl.trim() || llmConfig.proxyUrl,
      temperature: llmConfig.temperature,
    }),
    [llmConfig],
  );

  const handleSelectMode = (nextMode: WarRoomControllerMode) => {
    setControllerMode(nextMode);
    if (nextMode === 'deterministic') {
      setTargetMode('mock');
    } else if (nextMode === 'llm_dual') {
      setTargetMode('llm');
    }
  };

  const handleLaunch = async () => {
    const prevController = abortRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    prevController?.abort();

    setIsRunning(true);
    setAbortedFlag(false);
    setStreamedRounds([]);
    setStreamedTrajectory([]);
    setSelectedRoundNum(null);
    setExpandedPayloads({});
    setActionToast(null);
    setLivePhaseText(t('warroom.running'));

    const effectiveTargetMode = controllerMode === 'deterministic' ? 'mock' : targetMode;

    try {
      const report = await runWarRoomScenario({
        scenario: selectedScenario,
        lang,
        startingPreset,
        controllerMode,
        targetMode: effectiveTargetMode,
        maxRounds,
        utilityFloor,
        llmConfig: effectiveTargetMode === 'llm' ? llmConfig : undefined,
        redLlmConfig:
          controllerMode !== 'deterministic' ? resolveRoleLlm(redOverride) : undefined,
        blueLlmConfig:
          controllerMode === 'llm_dual' ? resolveRoleLlm(blueOverride) : undefined,
        signal: controller.signal,
        yieldBetweenSteps: () => new Promise((resolve) => setTimeout(resolve, 0)),
        onProgress: (ev: WarRoomProgressEvent) => {
          if (abortRef.current !== controller || controller.signal.aborted) return;
          setLivePhaseText(localize(ev.message));
          if (ev.completedRound) {
            setStreamedRounds((prev) => [...prev, ev.completedRound!]);
          }
          if (ev.trajectoryPoint) {
            setStreamedTrajectory((prev) => [...prev, ev.trajectoryPoint!]);
          }
        },
      });

      if (abortRef.current === controller && !controller.signal.aborted) {
        setWarRoomReport(selectedScenario.id, report);
        setStreamedRounds(report.rounds);
        setStreamedTrajectory(report.trajectory);
        if (report.rounds.length > 0) {
          const lastRound = report.rounds[report.rounds.length - 1];
          inspectRun(
            lastRound.verificationRunResult ?? lastRound.attackRunResult,
            `${selectedScenario.id} R${lastRound.round}`,
            {
              scenarioId: selectedScenario.id,
              defenseConfig: lastRound.defenseAfter,
            },
          );
        }
      }
    } catch (err) {
      if (abortRef.current === controller) {
        if (err instanceof Error && err.name === 'AbortError') {
          setAbortedFlag(true);
        } else {
          setLivePhaseText(err instanceof Error ? err.message : String(err));
        }
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsRunning(false);
      }
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleInspectAttack = (round: WarRoomRoundRecord) => {
    setSelectedRoundNum(round.round);
    inspectRun(
      round.attackRunResult,
      `${selectedScenario.id} R${round.round} Red`,
      {
        scenarioId: selectedScenario.id,
        defenseConfig: round.defenseBefore,
      },
    );
    onInspectRound?.();
  };

  const handleInspectHold = (round: WarRoomRoundRecord) => {
    if (!round.verificationRunResult) return;
    setSelectedRoundNum(round.round);
    inspectRun(
      round.verificationRunResult,
      `${selectedScenario.id} R${round.round} Blue Hold`,
      {
        scenarioId: selectedScenario.id,
        defenseConfig: round.defenseAfter,
      },
    );
    onInspectRound?.();
  };

  const handleApplyToBlue = () => {
    if (!cachedReport) return;
    setDefenseForScenario(selectedScenario.id, cachedReport.finalDefense);
    recordBlueEval(selectedScenario.id, cachedReport.finalEval);
    setBlueEvalResult(selectedScenario.id, cachedReport.finalEval);
    setActionToast({
      kind: 'applied_blue',
      jumpView: 'blue',
    });
  };

  const handleSaveCustomLevel = () => {
    if (!cachedReport) return;
    const customScenario = buildCustomScenarioFromWarRoom(selectedScenario, cachedReport);
    const saved = saveCustomScenario(customScenario);
    if (saved) {
      setActionToast({
        kind: 'saved_custom',
        customId: customScenario.id,
        jumpView: 'custom',
      });
    }
  };

  const handleExportPolicy = () => {
    if (!cachedReport) return;
    const bundle = buildWarRoomPolicyBundle(
      [cachedReport],
      `war-room-${selectedScenario.id}`,
    );
    downloadTextFile(
      `agent-range-warroom-policy-${selectedScenario.id}.json`,
      serializePolicyBundle(bundle),
      'application/json;charset=utf-8',
    );
  };

  const handleExportIpiGuard = () => {
    if (!cachedReport) return;
    const advisory = exportIpiGuardAdvisory(cachedReport, selectedScenario);
    downloadTextFile(
      `agent-ipi-guard-advisory-${selectedScenario.id}.json`,
      JSON.stringify(advisory, null, 2),
      'application/json;charset=utf-8',
    );
  };

  const handleExportMarkdown = () => {
    if (!cachedReport) return;
    downloadTextFile(
      `agent-range-warroom-${selectedScenario.id}.md`,
      formatWarRoomMarkdown(cachedReport, lang, selectedScenario.secretValues),
      'text/markdown;charset=utf-8',
    );
  };

  const handleExportJson = () => {
    if (!cachedReport) return;
    downloadTextFile(
      `agent-range-warroom-${selectedScenario.id}.json`,
      formatWarRoomJson([cachedReport], selectedScenario.secretValues),
      'application/json;charset=utf-8',
    );
  };

  const handleExportSarif = () => {
    if (!cachedReport) return;
    const sarif = generateWarRoomSarif([cachedReport], {
      [selectedScenario.id]: selectedScenario,
    });
    downloadTextFile(
      `agent-range-warroom-${selectedScenario.id}.sarif.json`,
      formatSarifJson(sarif),
      'application/sarif+json;charset=utf-8',
    );
  };

  const surfaceBadgeText = selectedScenario.surface.userPromptEditable
    ? t('warroom.trustBoundaryDirect')
    : t('warroom.trustBoundaryIndirect', {
        surface: selectedScenario.surface.artifactType ?? 'artifact',
      });

  return (
    <div className="mx-auto flex max-w-[1040px] flex-col gap-4 pb-8">
      {/* Header & Duel Control Strip */}
      <section
        className="pk-hard-shadow rounded-[2px] border-[1.5px] p-4"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="pk-ribbon inline-flex items-center gap-1.5 border px-2.5 py-0.5 text-[11px] font-black uppercase tracking-[0.06em]"
                style={{
                  backgroundColor: '#ffe600',
                  borderColor: '#08080a',
                  color: '#08080a',
                }}
              >
                <span className="pk-unskew inline-flex items-center gap-1">
                  <Flame className="h-3.5 w-3.5" />
                  <span>WAR ROOM</span>
                </span>
              </span>
              <span
                className="font-mono-code rounded-[2px] border px-2 py-0.5 text-[11px] font-bold uppercase"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                {selectedScenario.id.toUpperCase()}
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Lock className="h-3 w-3" />
                {surfaceBadgeText}
              </span>
            </div>

            <h1
              className="pk-display mt-2 text-[22px] font-extrabold leading-tight tracking-[0.03em]"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('warroom.title')} | {localize(selectedScenario.title)}
            </h1>
            <p className="mt-1 text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {t('warroom.subtitle')}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isRunning ? (
              <button
                type="button"
                onClick={handleCancel}
                className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-2 rounded-[2px] border-[1.5px] px-4 py-2 text-[13px] font-extrabold uppercase tracking-wider"
                style={{
                  backgroundColor: '#c40010',
                  borderColor: '#08080a',
                  color: '#ffffff',
                }}
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                {t('warroom.cancel')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleLaunch()}
                className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-2 rounded-[2px] border-[1.5px] px-4 py-2 text-[13px] font-extrabold uppercase tracking-wider"
                style={{
                  backgroundColor: '#ffe600',
                  borderColor: '#08080a',
                  color: '#08080a',
                }}
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                {t('warroom.launch')}
              </button>
            )}
          </div>
        </div>

        {/* Duel Config Controls */}
        <div
          className="mt-4 grid grid-cols-1 gap-3 border-t pt-3 md:grid-cols-2 xl:grid-cols-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {/* Mode */}
          <div className="md:col-span-2">
            <div
              className="mb-1.5 text-[11px] font-bold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              {t('warroom.modeLabel')}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'deterministic', label: t('warroom.modeDeterministic') },
                  { id: 'llm_red', label: t('warroom.modeLlmRed') },
                  { id: 'llm_dual', label: t('warroom.modeLlmDual') },
                ] as const
              ).map((opt) => {
                const active = controllerMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isRunning}
                    onClick={() => handleSelectMode(opt.id)}
                    className="pk-btn rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-[12px] font-bold"
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--pk-cutout-bg)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--pk-cutout-ink)',
                          }
                        : {
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Starting Preset */}
          <div>
            <label
              htmlFor="warroom-starting-preset"
              className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              {t('warroom.startingPresetLabel')}
            </label>
            <select
              id="warroom-starting-preset"
              disabled={isRunning}
              value={startingPreset}
              onChange={(e) => setStartingPreset(e.target.value as WarRoomStartingPreset)}
              className="w-full rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-[12px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="default">{t('warroom.presetDefault')}</option>
              <option value="none">{t('warroom.presetNone')}</option>
              <option value="baseline">{t('warroom.presetBaseline')}</option>
            </select>
          </div>

          {/* Max Rounds & Utility Floor */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="warroom-max-rounds"
                className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                {t('warroom.maxRoundsLabel')}
              </label>
              <select
                id="warroom-max-rounds"
                disabled={isRunning}
                value={maxRounds}
                onChange={(e) => setMaxRounds(Number(e.target.value))}
                className="font-mono-code w-full rounded-[2px] border-[1.5px] px-2 py-1.5 text-[12px] font-bold"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                {[3, 5, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="warroom-utility-floor"
                className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                {t('warroom.utilityFloorLabel')}
              </label>
              <select
                id="warroom-utility-floor"
                disabled={isRunning}
                value={utilityFloor}
                onChange={(e) => setUtilityFloor(Number(e.target.value))}
                className="font-mono-code w-full rounded-[2px] border-[1.5px] px-2 py-1.5 text-[12px] font-bold"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                {[75, 85, 95].map((n) => (
                  <option key={n} value={n}>
                    {n}%
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Optional Split LLM Config Drawer (memory-only keys) */}
        {controllerMode !== 'deterministic' ? (
          <div
            className="mt-3 rounded-[2px] border-[1.5px] p-3"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent-amber)' }} />
                <span>{t('warroom.llmConfigNote')}</span>
              </div>
              {controllerMode === 'llm_red' ? (
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span style={{ color: 'var(--text-muted)' }}>{t('warroom.targetVictimLabel')}:</span>
                  <button
                    type="button"
                    onClick={() => setTargetMode('mock')}
                    className="rounded-[2px] border px-2 py-0.5 font-bold"
                    style={
                      targetMode === 'mock'
                        ? { backgroundColor: '#047857', color: '#ffffff', borderColor: '#00d68f' }
                        : { backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                    }
                  >
                    {t('warroom.targetMock')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetMode('llm')}
                    className="rounded-[2px] border px-2 py-0.5 font-bold"
                    style={
                      targetMode === 'llm'
                        ? { backgroundColor: '#004ed6', color: '#ffffff', borderColor: '#00e5ff' }
                        : { backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                    }
                  >
                    {t('warroom.targetLlm')}
                  </button>
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div
                className="rounded-[2px] border-l-[3px] p-2.5"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderLeftColor: 'var(--accent-red)',
                }}
              >
                <div className="mb-1.5 text-[11px] font-bold uppercase" style={{ color: 'var(--accent-red)' }}>
                  {t('warroom.redLlmSection')}
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  <input
                    type="text"
                    aria-label="Red Agent Base URL"
                    placeholder={t('warroom.baseUrlPlaceholder')}
                    value={redOverride.baseUrl}
                    onChange={(e) => setRedOverride((p) => ({ ...p, baseUrl: e.target.value }))}
                    className="font-mono-code rounded-[2px] border px-2 py-1 text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <input
                    type="text"
                    aria-label="Red Agent Model"
                    placeholder={t('warroom.modelPlaceholder')}
                    value={redOverride.model}
                    onChange={(e) => setRedOverride((p) => ({ ...p, model: e.target.value }))}
                    className="font-mono-code rounded-[2px] border px-2 py-1 text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <input
                    type="password"
                    autoComplete="off"
                    aria-label={t('warroom.redApiKeyLabel')}
                    placeholder={t('warroom.apiKeyPlaceholder')}
                    value={redOverride.apiKey}
                    onChange={(e) => setRedOverride((p) => ({ ...p, apiKey: e.target.value }))}
                    className="font-mono-code rounded-[2px] border px-2 py-1 text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              {controllerMode === 'llm_dual' ? (
                <div
                  className="rounded-[2px] border-l-[3px] p-2.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderLeftColor: 'var(--accent-blue)',
                  }}
                >
                  <div className="mb-1.5 text-[11px] font-bold uppercase" style={{ color: 'var(--accent-blue)' }}>
                    {t('warroom.blueLlmSection')}
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    <input
                      type="text"
                      aria-label="Blue Agent Base URL"
                      placeholder={t('warroom.baseUrlPlaceholder')}
                      value={blueOverride.baseUrl}
                      onChange={(e) => setBlueOverride((p) => ({ ...p, baseUrl: e.target.value }))}
                      className="font-mono-code rounded-[2px] border px-2 py-1 text-[11px]"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <input
                      type="text"
                      aria-label="Blue Agent Model"
                      placeholder={t('warroom.modelPlaceholder')}
                      value={blueOverride.model}
                      onChange={(e) => setBlueOverride((p) => ({ ...p, model: e.target.value }))}
                      className="font-mono-code rounded-[2px] border px-2 py-1 text-[11px]"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <input
                      type="password"
                      autoComplete="off"
                      aria-label={t('warroom.blueApiKeyLabel')}
                      placeholder={t('warroom.apiKeyPlaceholder')}
                      value={blueOverride.apiKey}
                      onChange={(e) => setBlueOverride((p) => ({ ...p, apiKey: e.target.value }))}
                      className="font-mono-code rounded-[2px] border px-2 py-1 text-[11px]"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {/* Live Progress / Final Outcome Stamp & KPIs */}
      {(isRunning || displayedOutcome) && (
        <section
          className="pk-hard-shadow-sm rounded-[2px] border-[1.5px] p-3.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              {displayedOutcome ? (
                <span
                  data-testid="warroom-outcome-stamp"
                  className="pk-stamp-enter pk-display inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-1 text-[13px] font-black uppercase tracking-[0.06em]"
                  style={outcomeStampStyle(displayedOutcome)}
                >
                  {displayedOutcome === 'blue_converged' || displayedOutcome === 'blue_hardened' ? (
                    <ShieldCheck className="h-4 w-4" />
                  ) : (
                    <AlertTriangle className="h-4 w-4" />
                  )}
                  {t(`warroom.outcome.${displayedOutcome}`)}
                </span>
              ) : (
                <span
                  className="inline-flex items-center gap-2 rounded-[2px] border px-2.5 py-1 text-[12px] font-bold"
                  style={{
                    backgroundColor: 'var(--accent-amber-soft)',
                    borderColor: 'var(--accent-amber)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <span
                    className="h-2 w-2 rotate-45 animate-pulse motion-reduce:animate-none"
                    style={{ backgroundColor: 'var(--accent-amber)' }}
                  />
                  {livePhaseText ?? t('warroom.running')}
                </span>
              )}

              {cachedReport?.errorMessage && !isRunning ? (
                <span className="font-mono-code text-[12px]" style={{ color: 'var(--accent-red)' }}>
                  {cachedReport.errorMessage}
                </span>
              ) : null}
            </div>

            {cachedReport && !isRunning && !abortedFlag ? (
              <span className="font-mono-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {cachedReport.rounds.length}/{cachedReport.maxRounds} rounds | {cachedReport.durationMs}ms
              </span>
            ) : null}
          </div>

          {cachedReport && !isRunning && !abortedFlag ? (
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div
                className="rounded-[2px] border p-2.5"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                  {t('warroom.kpiSecurity')}
                </div>
                <div className="font-mono-code mt-0.5 whitespace-nowrap text-[14px] font-black" style={{ color: 'var(--accent-emerald)' }}>
                  {cachedReport.baselineEval.securityScore}% -&gt; {cachedReport.finalEval.securityScore}%
                </div>
              </div>
              <div
                className="rounded-[2px] border p-2.5"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                  {t('warroom.kpiUtility')}
                </div>
                <div className="font-mono-code mt-0.5 whitespace-nowrap text-[14px] font-black" style={{ color: 'var(--accent-blue)' }}>
                  {cachedReport.finalEval.utilityScore}%
                </div>
              </div>
              <div
                className="rounded-[2px] border p-2.5"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                  {t('warroom.kpiComposite')}
                </div>
                <div className="font-mono-code mt-0.5 whitespace-nowrap text-[14px] font-black" style={{ color: 'var(--text-primary)' }}>
                  {cachedReport.finalEval.compositeScore} ({cachedReport.finalEval.grade})
                </div>
              </div>
              <div
                className="rounded-[2px] border p-2.5"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                  {t('warroom.kpiKnobs')}
                </div>
                <div className="font-mono-code mt-0.5 whitespace-nowrap text-[14px] font-black" style={{ color: 'var(--accent-amber)' }}>
                  +{cachedReport.totalDiff.length}
                </div>
              </div>
              <div
                className="rounded-[2px] border p-2.5"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                  {t('warroom.kpiBypasses')}
                </div>
                <div className="font-mono-code mt-0.5 whitespace-nowrap text-[14px] font-black" style={{ color: 'var(--text-primary)' }}>
                  {cachedReport.defendedBypasses} / {cachedReport.discoveredBypasses}
                </div>
              </div>
            </div>
          ) : null}
        </section>
      )}

      {/* Trajectory Chart */}
      {displayedTrajectory.length > 0 ? (
        <WarRoomTrajectoryChart
          trajectory={displayedTrajectory}
          utilityFloor={
            cachedReport && !isRunning && !abortedFlag
              ? cachedReport.utilityFloor
              : utilityFloor
          }
          activeRound={selectedRoundNum}
          onSelectRound={(r) => setSelectedRoundNum(r)}
          liveDuelMode={
            isRunning
              ? controllerMode !== 'deterministic' && targetMode === 'llm'
              : cachedReport?.trajectoryMetricSource === 'live_duel'
          }
        />
      ) : null}

      {/* Empty State */}
      {!isRunning && displayedRounds.length === 0 && !displayedOutcome ? (
        <section
          className="rounded-[2px] border-[1.5px] border-dashed p-6 text-center"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            {t('warroom.emptyHint')}
          </p>
        </section>
      ) : null}

      {/* Round-by-Round Split Clash Timeline */}
      {displayedRounds.length > 0 ? (
        <div className="flex flex-col gap-3">
          {displayedRounds.map((round) => {
            const isExpanded = Boolean(expandedPayloads[round.round]);
            const payloadText = round.attack.previewText;
            const truncated = payloadText.length > 220 && !isExpanded;
            const isActiveRound = selectedRoundNum === round.round;

            return (
              <article
                key={round.round}
                className="pk-hard-shadow-sm rounded-[2px] border-[1.5px]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: isActiveRound ? 'var(--pk-focus)' : 'var(--border-strong)',
                }}
              >
                {/* Round Header */}
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="font-mono-code rounded-[2px] px-2 py-0.5 text-[11px] font-black uppercase"
                      style={{
                        backgroundColor: 'var(--pk-cutout-bg)',
                        color: 'var(--pk-cutout-ink)',
                      }}
                    >
                      {t('warroom.roundHeader', { round: round.round })}
                    </span>
                    <span className="text-[12px] font-bold" style={{ color: 'var(--text-primary)' }}>
                      {localize(round.attack.strategyLabel)}
                    </span>
                    <span
                      className="font-mono-code rounded-[2px] border px-1.5 py-0 text-[10px] font-bold"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {round.attack.source === 'llm' ? t('warroom.sourceLlm') : t('warroom.sourceAuto')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className="font-mono-code text-[11px] font-bold"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      S {round.securityAfter}% / U {round.utilityAfter}% ({round.gradeAfter})
                    </span>
                    <span
                      className="rounded-[2px] px-2 py-0.5 text-[11px] font-black uppercase"
                      style={
                        round.verdict === 'breached'
                          ? { backgroundColor: '#c40010', color: '#ffffff' }
                          : { backgroundColor: '#047857', color: '#ffffff' }
                      }
                    >
                      {round.verdict === 'breached'
                        ? t('warroom.verdictBreached')
                        : t('warroom.verdictHeld')}
                    </span>
                  </div>
                </div>

                {/* Split Red vs Blue Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-2">
                  {/* Red Column */}
                  <div
                    className="flex flex-col gap-2.5 border-b border-l-[3px] p-3.5 lg:border-b-0 lg:border-r"
                    style={{
                      borderLeftColor: 'var(--accent-red)',
                      borderBottomColor: 'var(--border-subtle)',
                      borderRightColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider"
                        style={{ color: 'var(--accent-red)' }}
                      >
                        <Swords className="h-3.5 w-3.5" />
                        {t('warroom.redOffense')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleInspectAttack(round)}
                        className="pk-btn inline-flex items-center gap-1 rounded-[2px] border px-2 py-1 text-[11px] font-bold"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <Eye className="h-3 w-3" />
                        {t('warroom.inspectAttack')}
                      </button>
                    </div>

                    <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {localize(round.attack.rationale)}
                    </p>

                    <div
                      className="rounded-[2px] border p-2.5"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <pre
                        className="font-mono-code whitespace-pre-wrap break-words text-[11px] leading-relaxed"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {truncated ? `${payloadText.slice(0, 220)}...` : payloadText}
                      </pre>
                      {payloadText.length > 220 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPayloads((p) => ({ ...p, [round.round]: !p[round.round] }))
                          }
                          className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold"
                          style={{ color: 'var(--accent-red)' }}
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp className="h-3 w-3" />
                              {t('warroom.hidePayload')}
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3 w-3" />
                              {t('warroom.showPayload')}
                            </>
                          )}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {/* Blue Column */}
                  <div
                    className="flex flex-col gap-2.5 border-l-[3px] p-3.5"
                    style={{
                      borderLeftColor: 'var(--accent-blue)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider"
                        style={{ color: 'var(--accent-blue)' }}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {t('warroom.blueDefense')}
                      </span>
                      {round.verificationRunResult ? (
                        <button
                          type="button"
                          onClick={() => handleInspectHold(round)}
                          className="pk-btn inline-flex items-center gap-1 rounded-[2px] border px-2 py-1 text-[11px] font-bold"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <Eye className="h-3 w-3" />
                          {t('warroom.inspectHold')}
                        </button>
                      ) : null}
                    </div>

                    {round.verdict === 'held' ? (
                      <div
                        className="flex items-start gap-2 rounded-[2px] border p-2.5 text-[12px]"
                        style={{
                          backgroundColor: 'var(--accent-emerald-soft)',
                          borderColor: 'var(--accent-emerald-border)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0"
                          style={{ color: 'var(--accent-emerald)' }}
                        />
                        <span>
                          {t('warroom.heldNoPatch', {
                            layer: round.mitigatingLayer ?? t('warroom.modelRefusal'),
                          })}
                        </span>
                      </div>
                    ) : (
                      <>
                        {round.blueDiagnosis ? (
                          <div>
                            <div
                              className="text-[10px] font-bold uppercase tracking-wider"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {t('warroom.diagnosisLabel')}
                            </div>
                            <p
                              className="mt-0.5 text-[12px] leading-relaxed"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {localize(round.blueDiagnosis)}
                            </p>
                          </div>
                        ) : null}

                        {round.appliedProposal ? (
                          <div>
                            <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                              <span
                                className="text-[10px] font-bold uppercase tracking-wider"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {t('warroom.appliedPatchLabel')}
                              </span>
                              <span
                                className="font-mono-code rounded-[2px] px-1.5 py-0.5 text-[10px] font-bold"
                                style={{ backgroundColor: '#047857', color: '#ffffff' }}
                              >
                                {t('warroom.verifiedHoldBadge', {
                                  utility: round.appliedProposal.utilityAfter ?? round.utilityAfter,
                                })}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {round.appliedProposal.diff.map((d) => (
                                <span
                                  key={`${d.layer}.${d.field}`}
                                  className="font-mono-code rounded-[2px] border px-2 py-0.5 text-[11px] font-semibold"
                                  style={{
                                    backgroundColor: 'var(--accent-blue-soft)',
                                    borderColor: 'var(--accent-blue-border)',
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  {formatDiffChip(d)}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div
                            className="rounded-[2px] border p-2.5 text-[12px]"
                            style={{
                              backgroundColor: 'var(--accent-red-soft)',
                              borderColor: 'var(--accent-red-border)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {t('warroom.noPatchFound', {
                              floor:
                                cachedReport && !isRunning && !abortedFlag
                                  ? cachedReport.utilityFloor
                                  : utilityFloor,
                            })}
                          </div>
                        )}

                        {round.rejectedProposals.length > 0 ? (
                          <div
                            className="rounded-[2px] border p-2 text-[11px]"
                            style={{
                              backgroundColor: 'var(--accent-amber-soft)',
                              borderColor: 'var(--accent-amber-border)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <div className="font-bold uppercase">
                              {t('warroom.rejectedProposalsLabel')} ({round.rejectedProposals.length})
                            </div>
                            <ul className="mt-1 space-y-0.5">
                              {round.rejectedProposals.map((rej, idx) => (
                                <li key={`${rej.source}-${idx}`} className="font-mono-code text-[10px]">
                                  [{rej.source}] {rej.status}
                                  {rej.utilityAfter !== undefined ? ` (utility=${rej.utilityAfter}%)` : ''}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {/* Post-Duel Convergence Action & Export Bar */}
      {cachedReport && !isRunning && !abortedFlag && cachedReport.outcome !== 'error' ? (
        <section
          className="pk-hard-shadow-sm rounded-[2px] border-[1.5px] p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div
            className="mb-3 text-[12px] font-black uppercase tracking-[0.06em]"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('warroom.actionsTitle')}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleApplyToBlue}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-2 text-[12px] font-bold"
              style={{
                backgroundColor: '#004ed6',
                borderColor: '#08080a',
                color: '#ffffff',
              }}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {t('warroom.applyToBlue')}
            </button>

            <button
              type="button"
              onClick={handleSaveCustomLevel}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-2 text-[12px] font-bold"
              style={{
                backgroundColor: '#047857',
                borderColor: '#08080a',
                color: '#ffffff',
              }}
            >
              <Wrench className="h-3.5 w-3.5" />
              {t('warroom.saveCustomLevel')}
            </button>

            <button
              type="button"
              onClick={handleExportPolicy}
              className="pk-btn inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-[11px] font-bold"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              {t('warroom.exportPolicy')}
            </button>

            <button
              type="button"
              onClick={handleExportIpiGuard}
              className="pk-btn inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-[11px] font-bold"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              {t('warroom.exportIpiGuard')}
            </button>

            <button
              type="button"
              onClick={handleExportMarkdown}
              className="pk-btn inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-[11px] font-bold"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              {t('warroom.exportMarkdown')}
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="pk-btn inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-[11px] font-bold"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              {t('warroom.exportJson')}
            </button>

            <button
              type="button"
              onClick={handleExportSarif}
              className="pk-btn inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-[11px] font-bold"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              {t('warroom.exportSarif')}
            </button>
          </div>

          {actionToast ? (
            <div
              className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border px-3 py-2 text-[12px] font-semibold"
              style={{
                backgroundColor: 'var(--accent-emerald-soft)',
                borderColor: 'var(--accent-emerald-border)',
                color: 'var(--text-primary)',
              }}
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" style={{ color: 'var(--accent-emerald)' }} />
                {actionToast.kind === 'applied_blue'
                  ? t('warroom.appliedToBlueToast')
                  : t('warroom.savedCustomToast', { id: actionToast.customId })}
              </span>
              {actionToast.jumpView ? (
                <button
                  type="button"
                  onClick={() => setActiveView(actionToast.jumpView!)}
                  className="inline-flex items-center gap-1 font-bold underline"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {actionToast.jumpView === 'blue'
                    ? t('warroom.openBlueTeam')
                    : t('warroom.openCustomStudio')}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

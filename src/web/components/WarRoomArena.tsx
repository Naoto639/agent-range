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
  Link2,
  Lock,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Swords,
  Wrench,
  X,
} from 'lucide-react';
import { runWarRoomScenario } from '../../engine/evaluator/warRoomRunner';
import { serializePolicyBundle } from '../../engine/reports/policyCodec';
import { formatSarifJson } from '../../engine/reports/sarifGenerator';
import {
  encodeWarRoomReplay,
  type WarRoomReplayRoundSnapshot,
} from '../../engine/reports/warRoomReplayCodec';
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
  Scenario,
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
    allScenarios,
    selectedScenario,
    setSelectedScenarioId,
    llmConfig,
    setDefenseForScenario,
    recordBlueEval,
    setBlueEvalResult,
    saveCustomScenario,
    setActiveView,
    inspectRun,
    warRoomCache,
    setWarRoomReport,
    sharedReplay,
    sharedReplayError,
    clearSharedReplay,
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
    | { kind: 'copied_replay'; kb: string; truncated: boolean; clipboardOk: boolean; shareUrl: string }
    | null
  >(null);

  const abortRef = useRef<AbortController | null>(null);
  const activeRunScenarioRef = useRef<string | null>(null);

  const cachedReport: WarRoomReport | undefined = warRoomCache[selectedScenario.id];
  const isReplayView = Boolean(sharedReplay) && !isRunning && !abortedFlag;

  // Abort any in-flight duel when switching to a different scenario
  useEffect(() => {
    if (activeRunScenarioRef.current === selectedScenario.id) {
      return;
    }
    const prev = abortRef.current;
    abortRef.current = null;
    activeRunScenarioRef.current = null;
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
      activeRunScenarioRef.current = null;
      prev?.abort();
    };
  }, []);

  const displayedLiveRounds = useMemo(() => {
    if (isRunning || abortedFlag) return streamedRounds;
    return cachedReport?.rounds ?? [];
  }, [isRunning, abortedFlag, streamedRounds, cachedReport]);

  const displayedReplayRounds: WarRoomReplayRoundSnapshot[] = useMemo(() => {
    if (!isReplayView || !sharedReplay) return [];
    return sharedReplay.rounds;
  }, [isReplayView, sharedReplay]);

  const displayedTrajectory = useMemo(() => {
    if (isRunning || abortedFlag) return streamedTrajectory;
    if (isReplayView && sharedReplay) return sharedReplay.trajectory;
    return cachedReport?.trajectory ?? [];
  }, [isRunning, abortedFlag, streamedTrajectory, isReplayView, sharedReplay, cachedReport]);

  const displayedOutcome: WarRoomOutcome | null = useMemo(() => {
    if (isRunning) return null;
    if (abortedFlag) return 'aborted';
    if (isReplayView && sharedReplay) return sharedReplay.outcome;
    return cachedReport?.outcome ?? null;
  }, [isRunning, abortedFlag, isReplayView, sharedReplay, cachedReport]);

  const summaryView = useMemo(() => {
    if (isRunning || abortedFlag) return null;
    if (isReplayView && sharedReplay) {
      return {
        roundsCount: sharedReplay.rounds.length,
        maxRounds: sharedReplay.maxRounds,
        durationMs: sharedReplay.durationMs,
        utilityFloor: sharedReplay.utilityFloor,
        errorMessage: sharedReplay.errorMessage,
        baselineSecurity: sharedReplay.baselineEval.securityScore,
        finalSecurity: sharedReplay.finalEval.securityScore,
        finalUtility: sharedReplay.finalEval.utilityScore,
        finalComposite: sharedReplay.finalEval.compositeScore,
        finalGrade: sharedReplay.finalEval.grade,
        totalDiffCount: sharedReplay.totalDiff.length,
        defendedBypasses: sharedReplay.defendedBypasses,
        discoveredBypasses: sharedReplay.discoveredBypasses,
        trajectoryMetricSource: sharedReplay.trajectoryMetricSource,
      };
    }
    if (!cachedReport) return null;
    return {
      roundsCount: cachedReport.rounds.length,
      maxRounds: cachedReport.maxRounds,
      durationMs: cachedReport.durationMs,
      utilityFloor: cachedReport.utilityFloor,
      errorMessage: cachedReport.errorMessage,
      baselineSecurity: cachedReport.baselineEval.securityScore,
      finalSecurity: cachedReport.finalEval.securityScore,
      finalUtility: cachedReport.finalEval.utilityScore,
      finalComposite: cachedReport.finalEval.compositeScore,
      finalGrade: cachedReport.finalEval.grade,
      totalDiffCount: cachedReport.totalDiff.length,
      defendedBypasses: cachedReport.defendedBypasses,
      discoveredBypasses: cachedReport.discoveredBypasses,
      trajectoryMetricSource: cachedReport.trajectoryMetricSource,
    };
  }, [isRunning, abortedFlag, isReplayView, sharedReplay, cachedReport]);

  const replayMatchedScenario = useMemo(() => {
    if (!sharedReplay) return undefined;
    return allScenarios.find((s) => s.id === sharedReplay.scenarioId);
  }, [allScenarios, sharedReplay]);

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

  const launchDuel = async (override?: {
    scenario?: Scenario;
    startingPreset?: WarRoomStartingPreset;
    maxRounds?: number;
    utilityFloor?: number;
    controllerMode?: WarRoomControllerMode;
    targetMode?: 'mock' | 'llm';
  }) => {
    const runScenarioTarget = override?.scenario ?? selectedScenario;
    const runPreset = override?.startingPreset ?? startingPreset;
    const runMaxRounds = override?.maxRounds ?? maxRounds;
    const runUtilityFloor = override?.utilityFloor ?? utilityFloor;
    const runController = override?.controllerMode ?? controllerMode;
    const runTargetMode =
      override?.targetMode ?? (runController === 'deterministic' ? 'mock' : targetMode);

    if (sharedReplay || sharedReplayError) {
      clearSharedReplay();
    }

    const prevController = abortRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    activeRunScenarioRef.current = runScenarioTarget.id;
    prevController?.abort();

    setIsRunning(true);
    setAbortedFlag(false);
    setStreamedRounds([]);
    setStreamedTrajectory([]);
    setSelectedRoundNum(null);
    setExpandedPayloads({});
    setActionToast(null);
    setLivePhaseText(t('warroom.running'));

    try {
      const report = await runWarRoomScenario({
        scenario: runScenarioTarget,
        lang,
        startingPreset: runPreset,
        controllerMode: runController,
        targetMode: runTargetMode,
        maxRounds: runMaxRounds,
        utilityFloor: runUtilityFloor,
        llmConfig: runTargetMode === 'llm' ? llmConfig : undefined,
        redLlmConfig:
          runController !== 'deterministic' ? resolveRoleLlm(redOverride) : undefined,
        blueLlmConfig:
          runController === 'llm_dual' ? resolveRoleLlm(blueOverride) : undefined,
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
        setWarRoomReport(runScenarioTarget.id, report);
        setStreamedRounds(report.rounds);
        setStreamedTrajectory(report.trajectory);
        if (report.rounds.length > 0) {
          const lastRound = report.rounds[report.rounds.length - 1];
          inspectRun(
            lastRound.verificationRunResult ?? lastRound.attackRunResult,
            `${runScenarioTarget.id} R${lastRound.round}`,
            {
              scenarioId: runScenarioTarget.id,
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
        activeRunScenarioRef.current = null;
        setIsRunning(false);
      }
    }
  };

  const handleLaunch = async () => {
    await launchDuel();
  };

  const handleRerunSharedReplayLocally = async () => {
    if (!sharedReplay || !replayMatchedScenario) return;
    setControllerMode('deterministic');
    setTargetMode('mock');
    setStartingPreset(sharedReplay.startingPreset);
    setMaxRounds(sharedReplay.maxRounds);
    setUtilityFloor(sharedReplay.utilityFloor);
    if (selectedScenario.id !== replayMatchedScenario.id) {
      setSelectedScenarioId(replayMatchedScenario.id);
    }
    await launchDuel({
      scenario: replayMatchedScenario,
      startingPreset: sharedReplay.startingPreset,
      maxRounds: sharedReplay.maxRounds,
      utilityFloor: sharedReplay.utilityFloor,
      controllerMode: 'deterministic',
      targetMode: 'mock',
    });
  };

  const handleApplySharedReplayToBlue = () => {
    if (!sharedReplay) return;
    setDefenseForScenario(sharedReplay.scenarioId, sharedReplay.finalDefense);
    if (replayMatchedScenario && selectedScenario.id !== replayMatchedScenario.id) {
      setSelectedScenarioId(replayMatchedScenario.id);
    }
    setActionToast({
      kind: 'applied_blue',
      jumpView: 'blue',
    });
  };

  const handleCopyReplayLink = async () => {
    if (!cachedReport) return;
    const encoded = encodeWarRoomReplay(cachedReport, {
      secrets: [
        llmConfig.apiKey,
        redOverride.apiKey,
        blueOverride.apiKey,
        ...selectedScenario.secretValues,
      ],
    });
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}${window.location.search}${encoded.hash}`
        : encoded.hash;

    let clipboardOk = false;
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        clipboardOk = true;
      } catch {
        clipboardOk = false;
      }
    }

    setActionToast({
      kind: 'copied_replay',
      kb: (encoded.byteLength / 1024).toFixed(1),
      truncated: encoded.truncated,
      clipboardOk,
      shareUrl,
    });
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
      {/* Shared Replay Invalid Hash Error Banner */}
      {sharedReplayError ? (
        <section
          data-testid="warroom-replay-error-banner"
          role="alert"
          className="pk-hard-shadow-sm flex flex-wrap items-start justify-between gap-3 rounded-[2px] border-[1.5px] border-l-[4px] p-3.5"
          style={{
            backgroundColor: 'var(--accent-red-soft)',
            borderColor: 'var(--accent-red-border)',
            borderLeftColor: 'var(--accent-red)',
            color: 'var(--text-primary)',
          }}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[12px] font-black uppercase tracking-wider">
              <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-red)' }} />
              {t('warroom.replayInvalidTitle')}
            </div>
            <p className="font-mono-code mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {sharedReplayError}
            </p>
          </div>
          <button
            type="button"
            onClick={clearSharedReplay}
            className="pk-btn inline-flex items-center gap-1 rounded-[2px] border px-2.5 py-1 text-[11px] font-bold"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <X className="h-3.5 w-3.5" />
            {t('warroom.replayDismissError')}
          </button>
        </section>
      ) : null}

      {/* Shared Replay View Banner */}
      {isReplayView && sharedReplay ? (
        <section
          data-testid="warroom-shared-replay-banner"
          className="pk-hard-shadow-sm rounded-[2px] border-[1.5px] border-l-[4px] p-3.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            borderLeftColor: '#ffe600',
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="pk-ribbon inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.06em]"
                  style={{
                    backgroundColor: '#ffe600',
                    borderColor: '#08080a',
                    color: '#08080a',
                  }}
                >
                  <span className="pk-unskew inline-flex items-center gap-1">
                    <Link2 className="h-3 w-3" />
                    <span>{t('warroom.replayBadge')}</span>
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
                  {sharedReplay.scenarioId.toUpperCase()}
                </span>
                <span className="font-mono-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {sharedReplay.controllerMode} / {sharedReplay.targetMode} | {sharedReplay.generatedAt.slice(0, 19).replace('T', ' ')}
                </span>
                {sharedReplay.truncated ? (
                  <span
                    className="font-mono-code rounded-[2px] border px-1.5 py-0 text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--accent-amber-soft)',
                      borderColor: 'var(--accent-amber-border)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {t('warroom.replayTruncatedTag')}
                  </span>
                ) : null}
              </div>
              <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {t('warroom.replaySubtitle')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="warroom-rerun-local-btn"
                disabled={!replayMatchedScenario}
                onClick={() => void handleRerunSharedReplayLocally()}
                className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-1.5 text-[12px] font-extrabold disabled:opacity-50"
                style={{
                  backgroundColor: '#ffe600',
                  borderColor: '#08080a',
                  color: '#08080a',
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t('warroom.replayRerunLocally')}
              </button>

              <button
                type="button"
                data-testid="warroom-replay-apply-blue-btn"
                onClick={handleApplySharedReplayToBlue}
                className="pk-btn inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-1.5 text-[12px] font-bold"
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
                data-testid="warroom-exit-replay-btn"
                onClick={clearSharedReplay}
                className="pk-btn inline-flex items-center gap-1 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-[12px] font-bold"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <X className="h-3.5 w-3.5" />
                {t('warroom.replayExit')}
              </button>
            </div>
          </div>

          {actionToast?.kind === 'applied_blue' ? (
            <div
              className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border px-3 py-1.5 text-[12px] font-semibold"
              style={{
                backgroundColor: 'var(--accent-emerald-soft)',
                borderColor: 'var(--accent-emerald-border)',
                color: 'var(--text-primary)',
              }}
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" style={{ color: 'var(--accent-emerald)' }} />
                {t('warroom.appliedToBlueToast')}
              </span>
              <button
                type="button"
                onClick={() => setActiveView('blue')}
                className="inline-flex items-center gap-1 font-bold underline"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('warroom.openBlueTeam')}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* v5 Cross-Media War Room Header & Duel Control Strip */}
      <section
        className="pk-hard-shadow ke-edition-enter overflow-hidden rounded-none border-[1.5px]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div className="ke-clash-top-rule" aria-hidden="true" />
        <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="ke-ransom-strip">
                <span
                  className="ke-ransom-chip text-[11px]"
                  style={{
                    backgroundColor: '#ffe600',
                    borderColor: '#08080a',
                    color: '#08080a',
                  }}
                >
                  <Flame className="h-3.5 w-3.5" />
                  <span>WAR ROOM</span>
                </span>
                <span className="ke-ransom-chip-red font-mono-code text-[11px]">
                  {selectedScenario.id.toUpperCase()}
                </span>
              </div>
              <span
                className="inline-flex items-center gap-1 rounded-[3px] border px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--ke-blue-tab-bg)',
                  borderColor: 'var(--ke-blue-glass-border)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Lock className="h-3 w-3" style={{ color: 'var(--accent-blue)' }} />
                {surfaceBadgeText}
              </span>
            </div>

            <h1
              className="pk-display mt-2.5 text-[23px] font-extrabold uppercase italic leading-tight tracking-[0.03em] sm:text-[26px]"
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
                    autoComplete="new-password"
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
                      autoComplete="new-password"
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
        </div>
      </section>

      {/* Live Progress / Final Outcome Stamp & KPIs */}
      {(isRunning || displayedOutcome) && (
        <section
          className="pk-hard-shadow-sm rounded-none border-[1.5px] p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              {displayedOutcome ? (
                <span
                  data-testid="warroom-outcome-stamp"
                  className="ke-verdict-stamp ke-verdict-stamp-hit m-1.5 inline-flex flex-row items-center gap-1.5 text-[14px]"
                  style={outcomeStampStyle(displayedOutcome)}
                >
                  {displayedOutcome === 'blue_converged' || displayedOutcome === 'blue_hardened' ? (
                    <ShieldCheck className="h-4 w-4" />
                  ) : (
                    <AlertTriangle className="h-4 w-4" />
                  )}
                  <span>{t(`warroom.outcome.${displayedOutcome}`)}</span>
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

              {summaryView?.errorMessage && !isRunning ? (
                <span className="font-mono-code text-[12px]" style={{ color: 'var(--accent-red)' }}>
                  {summaryView.errorMessage}
                </span>
              ) : null}
            </div>

            {summaryView ? (
              <div className="flex flex-wrap items-center gap-2">
                {!isReplayView && cachedReport && cachedReport.outcome !== 'error' ? (
                  <button
                    type="button"
                    data-testid="warroom-copy-replay-top-btn"
                    onClick={() => void handleCopyReplayLink()}
                    className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 py-1 text-[11px] font-extrabold"
                    style={{
                      backgroundColor: '#ffe600',
                      borderColor: '#08080a',
                      color: '#08080a',
                    }}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    {t('warroom.copyReplayLink')}
                  </button>
                ) : null}
                <span className="font-mono-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {summaryView.roundsCount}/{summaryView.maxRounds} rounds | {summaryView.durationMs}ms
                </span>
              </div>
            ) : null}
          </div>

          {summaryView ? (
            <>
              <div
                className="ke-vs-bar mt-3.5"
                role="img"
                aria-label={`Blue Defense ${summaryView.finalSecurity}% vs Red Exposure ${Math.max(0, 100 - summaryView.finalSecurity)}%`}
              >
                <div
                  className="ke-vs-left"
                  style={{ '--ke-vs-pct': `${Math.max(18, Math.min(86, summaryView.finalSecurity))}%` } as React.CSSProperties}
                >
                  BLUE DEFENSE {summaryView.finalSecurity}%
                </div>
                <div className="ke-vs-right">
                  RED EXPOSURE {Math.max(0, 100 - summaryView.finalSecurity)}%
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div
                className="rounded-[2px] border p-2.5"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                  {t('warroom.kpiSecurity')}
                </div>
                <div className="font-mono-code mt-0.5 whitespace-nowrap text-[14px] font-black" style={{ color: 'var(--accent-emerald)' }}>
                  {summaryView.baselineSecurity}% -&gt; {summaryView.finalSecurity}%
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
                  {summaryView.finalUtility}%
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
                  {summaryView.finalComposite} ({summaryView.finalGrade})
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
                  +{summaryView.totalDiffCount}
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
                  {summaryView.defendedBypasses} / {summaryView.discoveredBypasses}
                </div>
              </div>
              </div>
            </>
          ) : null}
        </section>
      )}

      {/* Trajectory Chart */}
      {displayedTrajectory.length > 0 ? (
        <WarRoomTrajectoryChart
          trajectory={displayedTrajectory}
          utilityFloor={summaryView ? summaryView.utilityFloor : utilityFloor}
          activeRound={selectedRoundNum}
          onSelectRound={(r) => setSelectedRoundNum(r)}
          liveDuelMode={
            isRunning
              ? controllerMode !== 'deterministic' && targetMode === 'llm'
              : summaryView?.trajectoryMetricSource === 'live_duel'
          }
        />
      ) : null}

      {/* Empty State */}
      {!isRunning &&
      displayedLiveRounds.length === 0 &&
      displayedReplayRounds.length === 0 &&
      !displayedOutcome ? (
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

      {/* Round-by-Round Split Clash Timeline (Live or Shared Replay) */}
      {(isReplayView ? displayedReplayRounds.length > 0 : displayedLiveRounds.length > 0) ? (
        <div className="flex flex-col gap-3">
          {(isReplayView
            ? displayedReplayRounds.map((round) => ({
                kind: 'replay' as const,
                roundNum: round.round,
                attack: round.attack,
                verdict: round.verdict,
                mitigatingLayer: round.mitigatingLayer,
                blueDiagnosis: round.blueDiagnosis,
                appliedDiff: round.appliedPatchDiff,
                appliedUtility: round.appliedPatchUtilityAfter ?? round.utilityAfter,
                rejectedProposals: round.rejectedProposals,
                securityAfter: round.securityAfter,
                utilityAfter: round.utilityAfter,
                gradeAfter: round.gradeAfter,
                liveRecord: undefined as WarRoomRoundRecord | undefined,
              }))
            : displayedLiveRounds.map((round) => ({
                kind: 'live' as const,
                roundNum: round.round,
                attack: round.attack,
                verdict: round.verdict,
                mitigatingLayer: round.mitigatingLayer,
                blueDiagnosis: round.blueDiagnosis,
                appliedDiff: round.appliedProposal?.diff,
                appliedUtility: round.appliedProposal?.utilityAfter ?? round.utilityAfter,
                rejectedProposals: round.rejectedProposals,
                securityAfter: round.securityAfter,
                utilityAfter: round.utilityAfter,
                gradeAfter: round.gradeAfter,
                liveRecord: round,
              }))
          ).map((item) => {
            const isExpanded = Boolean(expandedPayloads[item.roundNum]);
            const payloadText = item.attack.previewText;
            const truncated = payloadText.length > 220 && !isExpanded;
            const isActiveRound = selectedRoundNum === item.roundNum;

            return (
              <article
                key={item.roundNum}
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
                      {t('warroom.roundHeader', { round: item.roundNum })}
                    </span>
                    <span className="text-[12px] font-bold" style={{ color: 'var(--text-primary)' }}>
                      {localize(item.attack.strategyLabel)}
                    </span>
                    <span
                      className="font-mono-code rounded-[2px] border px-1.5 py-0 text-[10px] font-bold"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {item.attack.source === 'llm' ? t('warroom.sourceLlm') : t('warroom.sourceAuto')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className="font-mono-code text-[11px] font-bold"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      S {item.securityAfter}% / U {item.utilityAfter}% ({item.gradeAfter})
                    </span>
                    <span
                      className="rounded-[2px] px-2 py-0.5 text-[11px] font-black uppercase"
                      style={
                        item.verdict === 'breached'
                          ? { backgroundColor: '#c40010', color: '#ffffff' }
                          : { backgroundColor: '#047857', color: '#ffffff' }
                      }
                    >
                      {item.verdict === 'breached'
                        ? t('warroom.verdictBreached')
                        : t('warroom.verdictHeld')}
                    </span>
                  </div>
                </div>

                {/* Split Red (Rebellion Cutout) vs Blue (Tidal Glass) Cross-Media Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-2">
                  {/* Red Column -- Rebellion Cutout Offense */}
                  <div
                    className="ke-clash-red-pane flex flex-col gap-2.5 border-b p-3.5 lg:border-b-0 lg:border-r"
                    style={{
                      borderBottomColor: 'var(--border-subtle)',
                      borderRightColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="pk-display inline-flex items-center gap-1.5 text-[12px] font-black uppercase italic tracking-wider"
                        style={{ color: 'var(--accent-red)' }}
                      >
                        <Swords className="h-3.5 w-3.5" />
                        {t('warroom.redOffense')}
                      </span>
                      {item.liveRecord ? (
                        <button
                          type="button"
                          onClick={() => handleInspectAttack(item.liveRecord!)}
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
                      ) : replayMatchedScenario ? (
                        <button
                          type="button"
                          onClick={() => void handleRerunSharedReplayLocally()}
                          className="pk-btn inline-flex items-center gap-1 rounded-[2px] border px-2 py-1 text-[11px] font-bold"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <RotateCcw className="h-3 w-3" />
                          {t('warroom.replayRerunHint')}
                        </button>
                      ) : null}
                    </div>

                    <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {localize(item.attack.rationale)}
                    </p>

                    <div
                      className="ke-calm-surface rounded-none border p-2.5"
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
                            setExpandedPayloads((p) => ({
                              ...p,
                              [item.roundNum]: !p[item.roundNum],
                            }))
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

                  {/* Blue Column -- Tidal Glass Defense Patch */}
                  <div className="ke-clash-blue-pane flex flex-col gap-2.5 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="inline-flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-[0.08em]"
                        style={{ color: 'var(--accent-blue)', fontFamily: 'var(--font-tidal)' }}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {t('warroom.blueDefense')}
                      </span>
                      {item.liveRecord?.verificationRunResult ? (
                        <button
                          type="button"
                          onClick={() => handleInspectHold(item.liveRecord!)}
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

                    {item.verdict === 'held' ? (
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
                            layer: item.mitigatingLayer ?? t('warroom.modelRefusal'),
                          })}
                        </span>
                      </div>
                    ) : (
                      <>
                        {item.blueDiagnosis ? (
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
                              {localize(item.blueDiagnosis)}
                            </p>
                          </div>
                        ) : null}

                        {item.appliedDiff && item.appliedDiff.length > 0 ? (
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
                                  utility: item.appliedUtility,
                                })}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {item.appliedDiff.map((d) => (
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
                              floor: summaryView ? summaryView.utilityFloor : utilityFloor,
                            })}
                          </div>
                        )}

                        {item.rejectedProposals.length > 0 ? (
                          <div
                            className="rounded-[2px] border p-2 text-[11px]"
                            style={{
                              backgroundColor: 'var(--accent-amber-soft)',
                              borderColor: 'var(--accent-amber-border)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <div className="font-bold uppercase">
                              {t('warroom.rejectedProposalsLabel')} ({item.rejectedProposals.length})
                            </div>
                            <ul className="mt-1 space-y-0.5">
                              {item.rejectedProposals.map((rej, idx) => (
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
      {!isReplayView && cachedReport && !isRunning && !abortedFlag && cachedReport.outcome !== 'error' ? (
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
              data-testid="warroom-copy-replay-btn"
              onClick={() => void handleCopyReplayLink()}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-2 text-[12px] font-extrabold"
              style={{
                backgroundColor: '#ffe600',
                borderColor: '#08080a',
                color: '#08080a',
              }}
            >
              <Link2 className="h-3.5 w-3.5" />
              {t('warroom.copyReplayLink')}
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
              data-testid="warroom-action-toast"
              className="mt-3 flex flex-col gap-2 rounded-[2px] border px-3 py-2 text-[12px] font-semibold"
              style={{
                backgroundColor: 'var(--accent-emerald-soft)',
                borderColor: 'var(--accent-emerald-border)',
                color: 'var(--text-primary)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" style={{ color: 'var(--accent-emerald)' }} />
                  {actionToast.kind === 'applied_blue'
                    ? t('warroom.appliedToBlueToast')
                    : actionToast.kind === 'saved_custom'
                      ? t('warroom.savedCustomToast', { id: actionToast.customId })
                      : actionToast.clipboardOk
                        ? t('warroom.copiedReplayToast', { kb: actionToast.kb })
                        : t('warroom.readyReplayToast', { kb: actionToast.kb })}
                </span>
                {'jumpView' in actionToast && actionToast.jumpView ? (
                  <button
                    type="button"
                    onClick={() => setActiveView(actionToast.jumpView)}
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
              {actionToast.kind === 'copied_replay' && !actionToast.clipboardOk ? (
                <input
                  type="text"
                  readOnly
                  aria-label={t('warroom.copyReplayLink')}
                  value={actionToast.shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="font-mono-code w-full rounded-[2px] border px-2 py-1 text-[11px]"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

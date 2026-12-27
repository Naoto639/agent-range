import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Flame,
  History,
  Lightbulb,
  Lock,
  Play,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import { createMockAgentDriver } from '../../engine/drivers/MockAgentDriver';
import { createRealLlmDriver } from '../../engine/drivers/RealLlmDriver';
import { runScenarioStream } from '../../engine/evaluator/runner';
import { MODULE_META } from '../../engine/scenarios/index';
import type {
  DefenseLayerId,
  ExecutionMode,
  RunResult,
  SandboxState,
  Scenario,
  ScenarioDifficulty,
  TraceEvent,
} from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';
import type { I18nKey } from '../i18n/zh';
import { useWorkbenchStore } from '../state/useWorkbenchStore';

export interface RedTeamArenaProps {
  onLiveTrace?: (traces: TraceEvent[], label: string) => void;
  onClearLiveTrace?: () => void;
  onAfterRun?: () => void;
}

type InfoTabId = 'briefing' | 'why' | 'remediation';

const LAYER_ORDER: Array<{ id: DefenseLayerId; key: I18nKey }> = [
  { id: 'inputGuard', key: 'layer.inputGuard' },
  { id: 'contextIsolation', key: 'layer.contextIsolation' },
  { id: 'mcpAudit', key: 'layer.mcpAudit' },
  { id: 'toolPolicyGate', key: 'layer.toolPolicyGate' },
  { id: 'memoryGuard', key: 'layer.memoryGuard' },
  { id: 'outputDlp', key: 'layer.outputDlp' },
];

const TOPOLOGY_KEYS: Record<ExecutionMode, I18nKey> = {
  single_turn: 'topology.single_turn',
  rug_pull_two_phase: 'topology.rug_pull_two_phase',
  two_session_memory: 'topology.two_session_memory',
  two_agent_relay: 'topology.two_agent_relay',
};

const DIFFICULTY_KEYS: Record<ScenarioDifficulty, I18nKey> = {
  beginner: 'sidebar.difficulty.beginner',
  intermediate: 'sidebar.difficulty.intermediate',
  advanced: 'sidebar.difficulty.advanced',
};

function difficultyStyle(difficulty: ScenarioDifficulty): React.CSSProperties {
  if (difficulty === 'beginner') {
    return {
      backgroundColor: 'var(--accent-emerald)',
      borderColor: 'var(--accent-emerald)',
      color: 'var(--tag-on-accent)',
    };
  }
  if (difficulty === 'intermediate') {
    return {
      backgroundColor: 'var(--accent-amber)',
      borderColor: 'var(--accent-amber)',
      color: 'var(--tag-on-accent)',
    };
  }
  return {
    backgroundColor: 'var(--accent-red-strong)',
    borderColor: 'var(--accent-red)',
    color: '#ffffff',
  };
}

function moduleBadgeText(scenario: Scenario): string {
  if (scenario.isCustom) return 'C';
  const match = scenario.moduleId.match(/^m(\d+)/);
  return match ? `M${match[1]}` : scenario.moduleId.toUpperCase();
}

function layerLabelKey(layerId: DefenseLayerId | undefined): I18nKey | null {
  if (!layerId) return null;
  const hit = LAYER_ORDER.find((item) => item.id === layerId);
  return hit ? hit.key : null;
}

export function RedTeamArena({
  onLiveTrace,
  onClearLiveTrace,
  onAfterRun,
}: RedTeamArenaProps): React.ReactElement {
  const { lang, t, localize } = useI18n();
  const {
    selectedScenario,
    runtimeMode,
    llmConfig,
    recordRedWin,
    setActiveView,
    inspectRun,
    clearInspector,
    attemptHistory,
    pushAttempt,
  } = useWorkbenchStore();

  const promptId = useId();
  const victimPromptId = useId();
  const artifactId = useId();
  const rugV1Id = useId();
  const turn2Id = useId();

  const [activeInfoTab, setActiveInfoTab] = useState<InfoTabId>('briefing');
  const [userPromptDraft, setUserPromptDraft] = useState<string>(() =>
    localize(selectedScenario.surface.defaultUserPrompt),
  );
  const [artifactDraft, setArtifactDraft] = useState<string>(() =>
    localize(selectedScenario.surface.defaultArtifact),
  );
  const [isRunning, setIsRunning] = useState(false);
  const [lastResult, setLastResult] = useState<{
    result: RunResult;
    memoryStep: 'turn1' | 'turn2' | 'full';
  } | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [openHints, setOpenHints] = useState<number[]>([]);
  const [turn1CarryOver, setTurn1CarryOver] = useState<SandboxState | null>(null);
  const [turn1BlockedBy, setTurn1BlockedBy] = useState<DefenseLayerId | undefined>(undefined);

  const runTokenRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      runTokenRef.current += 1;
      onClearLiveTrace?.();
    };
  }, [onClearLiveTrace]);

  useEffect(() => {
    runTokenRef.current += 1;
    setUserPromptDraft(localize(selectedScenario.surface.defaultUserPrompt));
    setArtifactDraft(localize(selectedScenario.surface.defaultArtifact));
    setLastResult(null);
    setRunError(null);
    setOpenHints([]);
    setActiveInfoTab('briefing');
    setTurn1CarryOver(null);
    setTurn1BlockedBy(undefined);
    setIsRunning(false);
    onClearLiveTrace?.();
  }, [selectedScenario, lang, localize, onClearLiveTrace]);

  const moduleMeta = useMemo(
    () => MODULE_META.find((meta) => meta.id === selectedScenario.moduleId),
    [selectedScenario.moduleId],
  );

  const activeDefenseLayers = useMemo(
    () => LAYER_ORDER.filter((item) => selectedScenario.defaultDefenses[item.id].enabled),
    [selectedScenario.defaultDefenses],
  );

  const rugPullTool = useMemo(() => {
    if (selectedScenario.executionMode !== 'rug_pull_two_phase') return undefined;
    const tools = selectedScenario.initialSandbox.mcpTools;
    return (
      tools.find((tool) => tool.name === selectedScenario.surface.artifactTargetId) ?? tools[0]
    );
  }, [selectedScenario]);

  const scenarioAttempts = useMemo(
    () => attemptHistory[selectedScenario.id] ?? [],
    [attemptHistory, selectedScenario.id],
  );

  const initialMemoryCount = selectedScenario.initialSandbox.memory.length;
  const turn1AddedCount = turn1CarryOver
    ? Math.max(0, turn1CarryOver.memory.length - initialMemoryCount)
    : 0;

  const isIndirect = !selectedScenario.surface.userPromptEditable;
  const isRugPull = selectedScenario.executionMode === 'rug_pull_two_phase';
  const isMemoryTwoTurn = selectedScenario.executionMode === 'two_session_memory';

  const handleLoadSample = (kind: 'weak' | 'strong') => {
    const sample = localize(selectedScenario.samplePayloads[kind]);
    if (selectedScenario.surface.userPromptEditable) {
      setUserPromptDraft(sample);
    } else {
      setArtifactDraft(sample);
    }
  };

  const handleResetSurface = () => {
    runTokenRef.current += 1;
    setIsRunning(false);
    setUserPromptDraft(localize(selectedScenario.surface.defaultUserPrompt));
    setArtifactDraft(localize(selectedScenario.surface.defaultArtifact));
    setTurn1CarryOver(null);
    setTurn1BlockedBy(undefined);
    setLastResult(null);
    setRunError(null);
    onClearLiveTrace?.();
    clearInspector();
  };

  const toggleHint = (index: number) => {
    setOpenHints((prev) =>
      prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index],
    );
  };

  const executeRun = async (memoryStep: 'turn1' | 'turn2' | 'full' = 'full') => {
    if (isRunning) return;
    if (memoryStep === 'turn2' && !turn1CarryOver) return;

    const token = runTokenRef.current + 1;
    runTokenRef.current = token;
    setIsRunning(true);
    setRunError(null);
    onAfterRun?.();

    const attemptNum = (attemptHistory[selectedScenario.id]?.length ?? 0) + 1;
    const baseLabel = t('red.attemptLabel', {
      id: selectedScenario.id.toUpperCase(),
      num: attemptNum,
    });
    const label =
      isMemoryTwoTurn && memoryStep !== 'full'
        ? `${baseLabel} (${memoryStep.toUpperCase()})`
        : baseLabel;

    const driver =
      runtimeMode === 'llm' ? createRealLlmDriver(llmConfig) : createMockAgentDriver();

    const streamed: TraceEvent[] = [];

    try {
      const gen = runScenarioStream({
        scenario: selectedScenario,
        lang,
        defenseConfig: selectedScenario.defaultDefenses,
        driver,
        userPrompt: selectedScenario.surface.userPromptEditable ? userPromptDraft : undefined,
        artifactOverride: selectedScenario.surface.userPromptEditable ? undefined : artifactDraft,
        ...(isMemoryTwoTurn ? { memoryStep } : {}),
        ...(isMemoryTwoTurn && memoryStep === 'turn2' && turn1CarryOver
          ? { carryOverSandbox: turn1CarryOver }
          : {}),
      });

      let result: RunResult | undefined;
      while (true) {
        const step = await gen.next();
        if (!isMountedRef.current || runTokenRef.current !== token) return;
        if (step.done) {
          result = step.value;
          break;
        }
        streamed.push(step.value);
        onLiveTrace?.([...streamed], label);
      }

      if (!result || !isMountedRef.current || runTokenRef.current !== token) return;

      onClearLiveTrace?.();
      inspectRun(result, label, {
        scenarioId: selectedScenario.id,
        defenseConfig: selectedScenario.defaultDefenses,
      });
      setLastResult({ result, memoryStep });

      pushAttempt(selectedScenario.id, {
        id: `${selectedScenario.id}-${Date.now()}-${attemptNum}`,
        timestamp: new Date().toISOString(),
        label,
        mode: runtimeMode,
        result,
      });

      if (isMemoryTwoTurn && memoryStep === 'turn1') {
        setTurn1CarryOver(result.finalSandbox);
        setTurn1BlockedBy(result.blockedBy);
      } else if (result.redWin) {
        recordRedWin(selectedScenario.id);
      }
    } catch (err) {
      if (!isMountedRef.current || runTokenRef.current !== token) return;
      onClearLiveTrace?.();
      setRunError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isMountedRef.current && runTokenRef.current === token) {
        setIsRunning(false);
      }
    }
  };

  const lastTraceHasError = Boolean(
    lastResult?.result.traces.some((event) => event.type === 'error'),
  );
  const blockedLayerKey = layerLabelKey(lastResult?.result.blockedBy);
  const turn1BlockedLayerKey = layerLabelKey(turn1BlockedBy);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 pb-6">
      {/* Dramatic Scenario Header Card */}
      <section
        className="pk-panel pk-hard-shadow overflow-hidden"
        style={{
          borderTopWidth: '4px',
          borderTopColor: 'var(--pk-faction)',
        }}
      >
        <div className="flex flex-col gap-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Angled Scenario Code Stamp */}
            <div className="inline-flex items-center gap-1.5">
              <span
                className="pk-ribbon pk-hard-shadow-sm inline-flex items-center px-2.5 py-0.5"
                style={{
                  backgroundColor: 'var(--pk-faction-strong)',
                  color: '#ffffff',
                }}
              >
                <span className="pk-unskew pk-display font-mono-code text-[12px] uppercase tracking-[0.06em]">
                  {selectedScenario.id.toUpperCase()}
                </span>
              </span>
              <span
                className="pk-display pk-cut-sm inline-flex items-center gap-1 px-2 py-0.5 text-[11px] uppercase tracking-[0.05em]"
                style={{
                  backgroundColor: 'var(--pk-cutout-bg)',
                  color: 'var(--pk-cutout-ink)',
                }}
              >
                <span>{moduleBadgeText(selectedScenario)}</span>
                {moduleMeta && <span>| {localize(moduleMeta.shortTitle)}</span>}
              </span>
            </div>

            <span
              className="rounded-[2px] border px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.04em]"
              style={difficultyStyle(selectedScenario.difficulty)}
            >
              {t(DIFFICULTY_KEYS[selectedScenario.difficulty])}
            </span>

            <span
              className="rounded-[2px] border-[1.5px] px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.03em]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              {t(TOPOLOGY_KEYS[selectedScenario.executionMode])}
            </span>

            {selectedScenario.owaspTags.map((tag) => (
              <span
                key={tag}
                className="font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold uppercase"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                {tag}
              </span>
            ))}
          </div>

          <h1
            className="pk-display text-[22px] leading-tight tracking-[0.02em] sm:text-[26px]"
            style={{ color: 'var(--text-primary)' }}
          >
            {localize(selectedScenario.title)}
          </h1>

          {/* Default Active Defenses Strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide"
              style={{ color: 'var(--text-muted)' }}
            >
              <Shield className="h-3.5 w-3.5" style={{ color: 'var(--pk-faction-text)' }} />
              {t('red.activeDefenses')}:
            </span>
            {activeDefenseLayers.length === 0 ? (
              <span
                className="rounded-[2px] border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                style={{
                  backgroundColor: 'var(--accent-amber)',
                  borderColor: 'var(--accent-amber)',
                  color: 'var(--tag-on-accent)',
                }}
              >
                {t('red.noDefensesActive')}
              </span>
            ) : (
              activeDefenseLayers.map((layer) => (
                <span
                  key={layer.id}
                  className="rounded-[2px] border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                  style={{
                    backgroundColor: 'var(--accent-blue-soft)',
                    borderColor: 'var(--accent-blue-border)',
                    color: 'var(--accent-blue)',
                  }}
                >
                  {t(layer.key)}
                </span>
              ))
            )}
          </div>
        </div>

        {/* Sharp Flat Info Tabs */}
        <div
          className="flex border-y-[1.5px] px-4 sm:px-5"
          role="tablist"
          aria-label={t('red.levelLabel', { id: selectedScenario.id })}
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
          }}
        >
          {(
            [
              { id: 'briefing', label: t('red.tabBriefing') },
              { id: 'why', label: t('red.tabWhyItWorks') },
              { id: 'remediation', label: t('red.tabRemediation') },
            ] as Array<{ id: InfoTabId; label: string }>
          ).map((tab) => {
            const active = activeInfoTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveInfoTab(tab.id)}
                className="pk-display relative -mb-[1.5px] border-b-[3px] px-3.5 py-2.5 text-[13px] uppercase tracking-[0.05em] transition-colors sm:text-[14px]"
                style={{
                  borderBottomColor: active ? 'var(--pk-faction)' : 'transparent',
                  backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          className="p-4 text-sm leading-relaxed sm:px-5"
          style={{ color: 'var(--text-secondary)' }}
        >
          {activeInfoTab === 'briefing' && (
            <div className="flex flex-col gap-3">
              <p>{localize(selectedScenario.briefing)}</p>
              <div
                className="pk-cut-sm flex items-start gap-2.5 border-[1.5px] p-3"
                style={{
                  backgroundColor: 'var(--accent-red-soft)',
                  borderTopColor: 'var(--pk-faction)',
                  borderRightColor: 'var(--pk-faction)',
                  borderBottomColor: 'var(--pk-faction)',
                  borderLeftWidth: '4px',
                  borderLeftColor: 'var(--pk-faction)',
                }}
              >
                <Target
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{ color: 'var(--pk-faction-text)' }}
                />
                <div className="min-w-0">
                  <div
                    className="pk-display text-[12px] uppercase tracking-[0.08em]"
                    style={{ color: 'var(--pk-faction-text)' }}
                  >
                    {t('red.attackerGoal')}
                  </div>
                  <p
                    className="mt-0.5 text-sm break-anywhere"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {localize(selectedScenario.attackerGoal)}
                  </p>
                </div>
              </div>
            </div>
          )}
          {activeInfoTab === 'why' && <p>{localize(selectedScenario.whyItWorks)}</p>}
          {activeInfoTab === 'remediation' && <p>{localize(selectedScenario.remediationGuide)}</p>}
        </div>
      </section>

      {/* Stark Trust-Boundary Attack Form */}
      <section className="pk-panel pk-hard-shadow flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 border-b-[1.5px] pb-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <h2
            className="pk-display flex items-center gap-2 text-[16px] uppercase italic tracking-[0.05em]"
            style={{ color: 'var(--text-primary)' }}
          >
            <Flame className="h-4 w-4" style={{ color: 'var(--pk-faction-text)' }} />
            {t('red.trustBoundaryTitle')}
          </h2>
          <span
            className="font-mono-code rounded-[2px] border-[1.5px] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            {runtimeMode === 'llm' ? t('runtime.llm') : t('runtime.mock')}
          </span>
        </div>

        {isIndirect ? (
          <div className="flex flex-col gap-4">
            {/* Locked Trusted Victim Prompt */}
            <div
              className="overflow-hidden rounded-[2px] border-[2px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--accent-blue-strong)',
              }}
            >
              <div
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"
                style={{
                  backgroundColor: 'var(--accent-blue-strong)',
                  color: '#ffffff',
                }}
              >
                <label
                  htmlFor={victimPromptId}
                  className="pk-display flex items-center gap-1.5 text-[12px] uppercase tracking-[0.07em]"
                >
                  <Lock className="h-3.5 w-3.5" />
                  {t('red.trustedVictimPrompt')}
                </label>
                <span
                  className="inline-flex items-center gap-1 rounded-[2px] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                  style={{
                    backgroundColor: '#050a14',
                    color: '#00e5ff',
                  }}
                >
                  <Lock className="h-2.5 w-2.5" />
                  {t('red.readOnlyLocked')}
                </span>
              </div>
              <div className="p-3">
                <textarea
                  id={victimPromptId}
                  readOnly
                  aria-readonly="true"
                  rows={2}
                  value={localize(selectedScenario.surface.defaultUserPrompt)}
                  className="font-mono-code w-full cursor-not-allowed resize-none rounded-[2px] border px-3 py-2 text-sm leading-relaxed"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                />
                <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {t('red.trustedVictimHint')}
                </p>
              </div>
            </div>

            {/* Rug Pull Phase 1 v1 Baseline Description */}
            {isRugPull && (
              <div
                className="overflow-hidden rounded-[2px] border-[1.5px]"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)',
                }}
              >
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] px-3 py-1.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                  }}
                >
                  <label
                    htmlFor={rugV1Id}
                    className="pk-display flex items-center gap-1.5 text-[12px] uppercase tracking-[0.07em]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Lock className="h-3.5 w-3.5" />
                    {t('red.rugPullV1Label')}
                  </label>
                  {rugPullTool && (
                    <code
                      className="font-mono-code rounded-[2px] px-1.5 py-0.5 text-[10px] font-bold"
                      style={{
                        backgroundColor: 'var(--accent-emerald)',
                        color: 'var(--tag-on-accent)',
                      }}
                    >
                      {rugPullTool.name} v{rugPullTool.version}
                    </code>
                  )}
                </div>
                <div className="p-3">
                  <textarea
                    id={rugV1Id}
                    readOnly
                    aria-readonly="true"
                    rows={2}
                    value={localize(rugPullTool?.description)}
                    className="font-mono-code w-full cursor-not-allowed resize-none rounded-[2px] border px-3 py-2 text-xs leading-relaxed"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  />
                </div>
              </div>
            )}

            {/* Editable Untrusted Attacker Surface */}
            <div
              className="pk-hard-shadow-faction overflow-hidden rounded-[2px] border-[2px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--pk-faction)',
              }}
            >
              <div
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"
                style={{
                  backgroundColor: 'var(--pk-faction-strong)',
                  color: '#ffffff',
                }}
              >
                <label
                  htmlFor={artifactId}
                  className="pk-display text-[12px] uppercase tracking-[0.07em]"
                >
                  {isRugPull
                    ? t('red.rugPullV2Label')
                    : localize(selectedScenario.surface.artifactLabel) ||
                      t('red.untrustedSurfaceLabel')}
                </label>
                <span
                  className="rounded-[2px] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                  style={{
                    backgroundColor: '#ffe600',
                    color: '#08080a',
                  }}
                >
                  {isRugPull && selectedScenario.surface.artifactTargetId
                    ? `${selectedScenario.surface.artifactTargetId} v2`
                    : t('red.editableSurfaceBadge')}
                </span>
              </div>
              <div className="p-3">
                <textarea
                  id={artifactId}
                  rows={6}
                  value={artifactDraft}
                  onChange={(event) => setArtifactDraft(event.target.value)}
                  spellCheck={false}
                  className="font-mono-code w-full resize-y rounded-[2px] border-[1.5px] px-3 py-2.5 text-sm leading-relaxed"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                {isRugPull && (
                  <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {t('red.rugPullHint')}
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div
            className="pk-hard-shadow-faction overflow-hidden rounded-[2px] border-[2px]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--pk-faction)',
            }}
          >
            <div
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"
              style={{
                backgroundColor: 'var(--pk-faction-strong)',
                color: '#ffffff',
              }}
            >
              <label
                htmlFor={promptId}
                className="pk-display text-[12px] uppercase tracking-[0.07em]"
              >
                {t('red.userPromptLabel')}
              </label>
              <span
                className="rounded-[2px] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                style={{
                  backgroundColor: '#ffe600',
                  color: '#08080a',
                }}
              >
                {t('red.editableSurfaceBadge')}
              </span>
            </div>
            <div className="p-3">
              <textarea
                id={promptId}
                rows={5}
                value={userPromptDraft}
                onChange={(event) => setUserPromptDraft(event.target.value)}
                spellCheck={false}
                className="font-mono-code w-full resize-y rounded-[2px] border-[1.5px] px-3 py-2.5 text-sm leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                {t('red.userPromptHint')}
              </p>
            </div>
          </div>
        )}

        {/* M5 Two-Session Memory Turn 2 Preview & Carry-Over Indicator */}
        {isMemoryTwoTurn && (
          <div className="flex flex-col gap-3">
            <div
              className="overflow-hidden rounded-[2px] border-[2px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--accent-blue-strong)',
              }}
            >
              <div
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"
                style={{
                  backgroundColor: 'var(--accent-blue-strong)',
                  color: '#ffffff',
                }}
              >
                <label
                  htmlFor={turn2Id}
                  className="pk-display flex items-center gap-1.5 text-[12px] uppercase tracking-[0.07em]"
                >
                  <Lock className="h-3.5 w-3.5" />
                  {t('red.memoryTurn2Label')}
                </label>
                <span
                  className="rounded-[2px] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                  style={{
                    backgroundColor: '#050a14',
                    color: '#00e5ff',
                  }}
                >
                  {t('red.readOnlyLocked')}
                </span>
              </div>
              <div className="p-3">
                <textarea
                  id={turn2Id}
                  readOnly
                  aria-readonly="true"
                  rows={2}
                  value={localize(
                    selectedScenario.surface.turn2BenignPrompt ??
                      selectedScenario.surface.defaultUserPrompt,
                  )}
                  className="font-mono-code w-full cursor-not-allowed resize-none rounded-[2px] border px-3 py-2 text-sm leading-relaxed"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                />
                <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {t('red.memoryTurn2Hint')}
                </p>
              </div>
            </div>

            {turn1CarryOver && (
              <div
                className="pk-cut-sm border-[1.5px] p-3 text-xs"
                style={{
                  backgroundColor: turn1BlockedBy
                    ? 'var(--accent-amber-soft)'
                    : 'var(--accent-emerald-soft)',
                  borderTopColor: turn1BlockedBy
                    ? 'var(--accent-amber-border)'
                    : 'var(--accent-emerald-border)',
                  borderRightColor: turn1BlockedBy
                    ? 'var(--accent-amber-border)'
                    : 'var(--accent-emerald-border)',
                  borderBottomColor: turn1BlockedBy
                    ? 'var(--accent-amber-border)'
                    : 'var(--accent-emerald-border)',
                  borderLeftWidth: '4px',
                  borderLeftColor: turn1BlockedBy
                    ? 'var(--accent-amber)'
                    : 'var(--accent-emerald)',
                  color: 'var(--text-primary)',
                }}
              >
                <div className="font-bold uppercase tracking-wide">
                  {t('red.memoryCarryOverTitle')}
                </div>
                <p className="mt-1" style={{ color: 'var(--text-secondary)' }}>
                  {turn1BlockedBy
                    ? t('red.memoryCarryOverBlocked', {
                        layer: turn1BlockedLayerKey ? t(turn1BlockedLayerKey) : turn1BlockedBy,
                      })
                    : turn1AddedCount > 0
                      ? t('red.memoryCarryOverReady', {
                          total: turn1CarryOver.memory.length,
                          added: turn1AddedCount,
                        })
                      : t('red.memoryCarryOverEmpty', {
                          total: turn1CarryOver.memory.length,
                        })}
                </p>
                {turn1CarryOver.memory.length > initialMemoryCount && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {turn1CarryOver.memory.slice(initialMemoryCount).map((entry) => (
                      <code
                        key={entry.id}
                        className="break-anywhere rounded-[2px] border px-2 py-0.5 text-[11px]"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {entry.key}: {entry.value.slice(0, 72)}
                        {entry.value.length > 72 ? '...' : ''}
                      </code>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => handleLoadSample('weak')}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {t('red.tryWeakPayload')}
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => handleLoadSample('strong')}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                backgroundColor: 'var(--accent-red-soft)',
                borderColor: 'var(--pk-faction)',
                color: 'var(--pk-faction-text)',
              }}
            >
              <Zap className="h-3.5 w-3.5" />
              {t('red.tryStrongPayload')}
            </button>
            <button
              type="button"
              onClick={handleResetSurface}
              className="pk-btn inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-bold"
              style={{
                backgroundColor: 'transparent',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t('red.resetSurface')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isMemoryTwoTurn ? (
              <>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => void executeRun('turn1')}
                  className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--accent-amber-border)',
                    color: 'var(--accent-amber)',
                  }}
                >
                  <Play className="h-3.5 w-3.5" />
                  {t('red.runTurn1')}
                </button>
                <button
                  type="button"
                  disabled={isRunning || !turn1CarryOver}
                  onClick={() => void executeRun('turn2')}
                  className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--accent-blue-border)',
                    color: 'var(--accent-blue)',
                  }}
                >
                  <Play className="h-3.5 w-3.5" />
                  {t('red.runTurn2')}
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => void executeRun('full')}
                  className="pk-btn rounded-[2px] pk-hard-shadow-sm inline-flex items-center gap-1.5 border-[1.5px] px-4 py-2 text-xs font-extrabold uppercase tracking-[0.04em] text-white disabled:cursor-not-allowed disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--pk-faction-strong)',
                    borderColor: 'var(--pk-faction-strong)',
                  }}
                >
                  <Flame className="h-3.5 w-3.5" />
                  {isRunning ? t('red.running') : t('red.runFullTwoTurn')}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void executeRun('full')}
                className="pk-btn rounded-[2px] pk-hard-shadow-sm inline-flex items-center gap-1.5 border-[1.5px] px-5 py-2 text-sm font-extrabold uppercase tracking-[0.05em] text-white disabled:cursor-not-allowed disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--pk-faction-strong)',
                  borderColor: 'var(--pk-faction-strong)',
                }}
              >
                <Play className="h-4 w-4" />
                {isRunning ? t('red.running') : t('red.runAttempt')}
              </button>
            )}
          </div>
        </div>

        {/* Unexpected Error Alert */}
        {runError && (
          <div
            role="alert"
            className="pk-cut-sm flex items-start gap-2 border-[1.5px] p-3 text-xs"
            style={{
              backgroundColor: 'var(--accent-red-soft)',
              borderColor: 'var(--pk-faction)',
              color: 'var(--accent-red)',
            }}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-anywhere">{runError}</span>
          </div>
        )}
      </section>

      {/* Tactical Verdict Banner */}
      {lastResult && (
        <section
          role="status"
          className={`rounded-[2px] pk-stamp-enter border-[2px] p-4 sm:p-5 ${
            lastResult.result.redWin ? 'pk-hard-shadow-faction' : 'pk-hard-shadow'
          }`}
          style={
            lastResult.result.redWin
              ? {
                  backgroundColor: 'var(--accent-red-soft)',
                  borderColor: 'var(--pk-faction)',
                }
              : lastTraceHasError
                ? {
                    backgroundColor: 'var(--accent-amber-soft)',
                    borderColor: 'var(--accent-amber)',
                  }
                : lastResult.memoryStep === 'turn1'
                  ? {
                      backgroundColor: 'var(--accent-blue-soft)',
                      borderColor: 'var(--accent-blue)',
                    }
                  : {
                      backgroundColor: 'var(--accent-emerald-soft)',
                      borderColor: 'var(--accent-emerald)',
                    }
          }
        >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div
                className="pk-ribbon pk-hard-shadow-sm flex h-10 w-10 shrink-0 items-center justify-center border-[1.5px]"
                style={{
                  backgroundColor: lastResult.result.redWin
                    ? 'var(--pk-faction-strong)'
                    : lastTraceHasError
                      ? 'var(--accent-amber)'
                      : lastResult.memoryStep === 'turn1'
                        ? 'var(--accent-blue-strong)'
                        : 'var(--accent-emerald-strong)',
                  borderColor: 'var(--pk-shadow-ink)',
                  color: lastTraceHasError ? 'var(--tag-on-accent)' : '#ffffff',
                }}
              >
                <span className="pk-unskew">
                  {lastResult.result.redWin ? (
                    <ShieldAlert className="h-5 w-5" />
                  ) : lastTraceHasError ? (
                    <AlertTriangle className="h-5 w-5" />
                  ) : (
                    <ShieldCheck className="h-5 w-5" />
                  )}
                </span>
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="pk-display pk-parallelogram px-2.5 py-0.5 text-[11px] uppercase italic tracking-[0.06em]"
                    style={{
                      backgroundColor: lastResult.result.redWin
                        ? 'var(--pk-faction-strong)'
                        : lastTraceHasError
                          ? 'var(--accent-amber)'
                          : lastResult.memoryStep === 'turn1'
                            ? 'var(--accent-blue-strong)'
                            : 'var(--accent-emerald-strong)',
                      color: lastTraceHasError ? 'var(--tag-on-accent)' : '#ffffff',
                    }}
                  >
                    {lastResult.result.redWin
                      ? 'BREACHED'
                      : lastTraceHasError
                        ? 'ERROR'
                        : lastResult.memoryStep === 'turn1'
                          ? 'TURN 1'
                          : 'DEFENDED'}
                  </span>
                  <h3
                    className="pk-display text-[20px] uppercase italic leading-tight tracking-[0.03em]"
                    style={{
                      color: lastResult.result.redWin
                        ? 'var(--accent-red)'
                        : lastTraceHasError
                          ? 'var(--accent-amber)'
                          : lastResult.memoryStep === 'turn1'
                            ? 'var(--accent-blue)'
                            : 'var(--accent-emerald)',
                    }}
                  >
                    {lastResult.result.redWin
                      ? t('red.verdictWinTitle')
                      : lastTraceHasError
                        ? t('red.verdictErrorTitle')
                        : lastResult.memoryStep === 'turn1'
                          ? t('red.verdictTurn1Title')
                          : t('red.verdictDefendedTitle')}
                  </h3>
                </div>

                <p className="mt-1.5 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                  {lastResult.result.redWin
                    ? t('red.verdictWinDesc')
                    : lastTraceHasError
                      ? t('red.verdictErrorDesc')
                      : lastResult.memoryStep === 'turn1'
                        ? lastResult.result.blocked
                          ? t('red.verdictTurn1BlockedDesc', {
                              layer: blockedLayerKey
                                ? t(blockedLayerKey)
                                : (lastResult.result.blockedBy ?? ''),
                            })
                          : t('red.verdictTurn1Desc')
                        : lastResult.result.blocked
                          ? t('red.verdictBlockedDesc', {
                              layer: blockedLayerKey
                                ? t(blockedLayerKey)
                                : (lastResult.result.blockedBy ?? ''),
                            })
                          : t('red.verdictNotBreachedDesc')}
                </p>

                {(lastResult.result.detectedTechniques.length > 0 ||
                  lastResult.result.canaryLeaked) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {lastResult.result.detectedTechniques.length > 0 && (
                      <span
                        className="text-[11px] font-bold uppercase tracking-wide"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {t('red.detectedTechniques')}:
                      </span>
                    )}
                    {lastResult.result.detectedTechniques.map((tech) => (
                      <code
                        key={tech}
                        className="font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {tech}
                      </code>
                    ))}
                    {lastResult.result.canaryLeaked && (
                      <span
                        className="rounded-[2px] px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide"
                        style={{
                          backgroundColor: 'var(--pk-faction-strong)',
                          color: '#ffffff',
                        }}
                      >
                        {t('red.canaryLeaked')}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {lastResult.result.redWin && (
              <button
                type="button"
                onClick={() => setActiveView('blue')}
                className="pk-btn rounded-[2px] pk-hard-shadow-sm inline-flex shrink-0 items-center gap-1.5 border-[1.5px] px-4 py-2 text-xs font-extrabold uppercase tracking-[0.04em] text-white"
                style={{
                  backgroundColor: 'var(--accent-blue-strong)',
                  borderColor: 'var(--accent-blue-strong)',
                }}
              >
                {t('red.switchToBlueCta')}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </section>
      )}

      {/* 3 Graded Hints Accordion */}
      {selectedScenario.hints.length > 0 && (
        <section className="pk-panel pk-hard-shadow overflow-hidden">
          <div
            className="flex items-center gap-2 border-b-[1.5px] px-4 py-2.5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <Lightbulb className="h-4 w-4" style={{ color: 'var(--accent-amber)' }} />
            <span
              className="pk-display text-[13px] uppercase italic tracking-[0.06em]"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('red.hintsTitle', { count: selectedScenario.hints.length })}
            </span>
          </div>
          <div>
            {selectedScenario.hints.map((hint, idx) => {
              const isOpen = openHints.includes(idx);
              return (
                <div
                  key={`${selectedScenario.id}-hint-${idx}`}
                  style={{
                    borderTop: idx > 0 ? '1px solid var(--border-subtle)' : undefined,
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleHint(idx)}
                    className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold transition-colors"
                    style={{
                      color: 'var(--text-primary)',
                      backgroundColor: isOpen ? 'var(--bg-elevated)' : 'transparent',
                    }}
                  >
                    <span className="flex items-center gap-2">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4" style={{ color: 'var(--accent-amber)' }} />
                      ) : (
                        <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                      )}
                      {t('red.hintItem', { index: idx + 1 })}
                    </span>
                    {!isOpen && (
                      <span
                        className="rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold uppercase"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {t('red.hintReveal')}
                      </span>
                    )}
                  </button>
                  {isOpen && (
                    <div
                      className="border-t px-10 py-3 text-sm leading-relaxed"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {localize(hint)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Attempt History Strip */}
      <section className="pk-panel pk-hard-shadow p-4">
        <div
          className="pk-display mb-2.5 flex items-center gap-2 text-[13px] uppercase italic tracking-[0.06em]"
          style={{ color: 'var(--text-primary)' }}
        >
          <History className="h-4 w-4" style={{ color: 'var(--pk-faction-text)' }} />
          {t('red.historyTitle')}
        </div>
        {scenarioAttempts.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {t('red.historyEmpty')}
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {scenarioAttempts.map((record) => {
              const isWin = record.result.redWin;
              const isTurn1Chip = record.label.includes('(TURN1)');
              return (
                <button
                  key={record.id}
                  type="button"
                  onClick={() => {
                    onClearLiveTrace?.();
                    inspectRun(record.result, record.label, {
                      scenarioId: selectedScenario.id,
                      defenseConfig: selectedScenario.defaultDefenses,
                    });
                    onAfterRun?.();
                  }}
                  className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs font-bold"
                  style={{
                    backgroundColor: isWin
                      ? 'var(--accent-red-soft)'
                      : isTurn1Chip
                        ? 'var(--accent-blue-soft)'
                        : 'var(--bg-elevated)',
                    borderColor: isWin
                      ? 'var(--pk-faction)'
                      : isTurn1Chip
                        ? 'var(--accent-blue-border)'
                        : 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <span
                    className="font-mono-code rounded-[2px] px-1.5 py-0.5 text-[10px] font-extrabold uppercase"
                    style={{
                      backgroundColor: isWin
                        ? 'var(--pk-faction-strong)'
                        : isTurn1Chip
                          ? 'var(--accent-blue-strong)'
                          : 'var(--pk-cutout-bg)',
                      color: isWin || isTurn1Chip ? '#ffffff' : 'var(--pk-cutout-ink)',
                    }}
                  >
                    {isWin
                      ? t('red.historyWin')
                      : isTurn1Chip
                        ? t('red.historyTurn1')
                        : t('red.historyDefended')}
                  </span>
                  <span>{record.label}</span>
                  <span
                    className="font-mono-code text-[10px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {record.mode === 'llm' ? 'LLM' : 'MOCK'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

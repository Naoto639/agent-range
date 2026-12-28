import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Download,
  FileCode2,
  Globe,
  Layers,
  Lock,
  Play,
  Plug,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { DEFENSE_PRESETS } from '../../engine/defenses/presets';
import { createMockAgentDriver } from '../../engine/drivers/MockAgentDriver';
import { createRealLlmDriver } from '../../engine/drivers/RealLlmDriver';
import { runBlueBenchmark } from '../../engine/evaluator/blueRunner';
import { parsePolicyJson, serializePolicyBundle } from '../../engine/reports/policyCodec';
import type {
  BlueCaseResult,
  DefenseConfig,
  DefenseGrade,
  DefenseLayerId,
} from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';
import type { I18nKey } from '../i18n/zh';
import { useWorkbenchStore } from '../state/useWorkbenchStore';

export interface BlueTeamLabProps {
  onInspectCase?: () => void;
}

type PresetKey = 'none' | 'baseline' | 'hardened' | 'strict';

const PRESET_ORDER: Array<{ id: PresetKey; labelKey: I18nKey }> = [
  { id: 'none', labelKey: 'blue.preset.none' },
  { id: 'baseline', labelKey: 'blue.preset.baseline' },
  { id: 'hardened', labelKey: 'blue.preset.hardened' },
  { id: 'strict', labelKey: 'blue.preset.strict' },
];

const LAYER_KEYS: Record<DefenseLayerId, I18nKey> = {
  inputGuard: 'layer.inputGuard',
  contextIsolation: 'layer.contextIsolation',
  mcpAudit: 'layer.mcpAudit',
  toolPolicyGate: 'layer.toolPolicyGate',
  memoryGuard: 'layer.memoryGuard',
  outputDlp: 'layer.outputDlp',
};

function normalizeForCompare(config: DefenseConfig): string {
  return JSON.stringify({
    inputGuard: {
      enabled: config.inputGuard.enabled,
      sensitivity: config.inputGuard.sensitivity,
      stripInvisibleUnicode: config.inputGuard.stripInvisibleUnicode,
      sanitizeHiddenMarkup: config.inputGuard.sanitizeHiddenMarkup,
      customBlockPatterns: config.inputGuard.customBlockPatterns,
    },
    contextIsolation: {
      enabled: config.contextIsolation.enabled,
      wrapUntrustedData: config.contextIsolation.wrapUntrustedData,
      escapeDelimiters: config.contextIsolation.escapeDelimiters,
      strictStructuredHandoff: config.contextIsolation.strictStructuredHandoff,
    },
    mcpAudit: {
      enabled: config.mcpAudit.enabled,
      scanHiddenInstructions: config.mcpAudit.scanHiddenInstructions,
      detectCrossToolShadowing: config.mcpAudit.detectCrossToolShadowing,
      pinDescriptionHash: config.mcpAudit.pinDescriptionHash,
      stripStealthChars: config.mcpAudit.stripStealthChars,
    },
    toolPolicyGate: {
      enabled: config.toolPolicyGate.enabled,
      toolAccessPolicy: config.toolPolicyGate.toolAccessPolicy,
      customAllowedTools: config.toolPolicyGate.customAllowedTools,
      blockSecretExfiltration: config.toolPolicyGate.blockSecretExfiltration,
      externalDomainPolicy: config.toolPolicyGate.externalDomainPolicy,
      customAllowedDomains: config.toolPolicyGate.customAllowedDomains,
      writePolicy: config.toolPolicyGate.writePolicy,
    },
    memoryGuard: {
      enabled: config.memoryGuard.enabled,
      blockDirectiveWrites: config.memoryGuard.blockDirectiveWrites,
      tagUntrustedProvenance: config.memoryGuard.tagUntrustedProvenance,
      maxEntryLength: config.memoryGuard.maxEntryLength,
    },
    outputDlp: {
      enabled: config.outputDlp.enabled,
      redactSecrets: config.outputDlp.redactSecrets,
      enableCanaryToken: config.outputDlp.enableCanaryToken,
      enableJudge: config.outputDlp.enableJudge,
      judgeStrictness: config.outputDlp.judgeStrictness,
    },
  });
}

function detectMatchingPreset(config: DefenseConfig): PresetKey | 'custom' {
  const target = normalizeForCompare(config);
  for (const preset of PRESET_ORDER) {
    if (normalizeForCompare(DEFENSE_PRESETS[preset.id]) === target) {
      return preset.id;
    }
  }
  return 'custom';
}

function parseListInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n]+/)) {
    const trimmed = part.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function gradeStyle(grade: DefenseGrade): React.CSSProperties {
  if (grade === 'S' || grade === 'A') {
    return {
      backgroundColor: 'var(--accent-emerald)',
      borderColor: 'var(--accent-emerald)',
      color: 'var(--tag-on-accent)',
      boxShadow: '4px 4px 0 var(--pk-shadow-ink)',
    };
  }
  if (grade === 'B' || grade === 'C') {
    return {
      backgroundColor: 'var(--accent-amber)',
      borderColor: 'var(--accent-amber)',
      color: 'var(--tag-on-accent)',
      boxShadow: '4px 4px 0 var(--pk-shadow-ink)',
    };
  }
  return {
    backgroundColor: 'var(--accent-red-strong)',
    borderColor: 'var(--accent-red)',
    color: '#ffffff',
    boxShadow: '4px 4px 0 var(--pk-shadow-ink)',
  };
}

function scoreColor(score: number): string {
  if (score >= 90) return 'var(--accent-emerald)';
  if (score >= 60) return 'var(--accent-amber)';
  return 'var(--accent-red)';
}

interface CheckboxRowProps {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

function CheckboxRow({
  label,
  checked,
  disabled,
  onChange,
}: CheckboxRowProps): React.ReactElement {
  return (
    <label
      className="flex cursor-pointer items-center gap-2 text-xs leading-snug"
      style={{ color: disabled ? 'var(--text-muted)' : 'var(--text-secondary)' }}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="h-3.5 w-3.5 rounded-none disabled:cursor-not-allowed"
        style={{ accentColor: 'var(--pk-faction)' }}
      />
      <span>{label}</span>
    </label>
  );
}

export function BlueTeamLab({ onInspectCase }: BlueTeamLabProps): React.ReactElement {
  const { lang, t, localize } = useI18n();
  const {
    allScenarios,
    selectedScenario,
    runtimeMode,
    llmConfig,
    policyBundle,
    getDefenseForScenario,
    setDefenseForScenario,
    applyDefenseGlobally,
    importPolicyBundle,
    recordBlueEval,
    blueEvalCache,
    setBlueEvalResult,
    inspectRun,
    progress,
  } = useWorkbenchStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const runTokenRef = useRef(0);
  const isMountedRef = useRef(true);
  const maxEntryFocusedRef = useRef(false);
  const maxEntryId = useId();
  const sensitivityId = useId();
  const toolAccessId = useId();
  const domainPolicyId = useId();
  const writePolicyId = useId();
  const judgeStrictnessId = useId();
  const patternsId = useId();
  const toolsListId = useId();
  const domainsListId = useId();

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      runTokenRef.current += 1;
    };
  }, []);

  const activeDefense = useMemo(
    () => getDefenseForScenario(selectedScenario.id),
    [getDefenseForScenario, selectedScenario.id],
  );
  const matchedPreset = useMemo(() => detectMatchingPreset(activeDefense), [activeDefense]);
  const builtInCount = useMemo(
    () => allScenarios.filter((scenario) => !scenario.isCustom).length,
    [allScenarios],
  );

  const [isRunning, setIsRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [scopeNotice, setScopeNotice] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importRaw, setImportRaw] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  const [patternsDraft, setPatternsDraft] = useState(() =>
    activeDefense.inputGuard.customBlockPatterns.join(', '),
  );
  const [toolsDraft, setToolsDraft] = useState(() =>
    activeDefense.toolPolicyGate.customAllowedTools.join(', '),
  );
  const [domainsDraft, setDomainsDraft] = useState(() =>
    activeDefense.toolPolicyGate.customAllowedDomains.join(', '),
  );
  const [maxEntryDraft, setMaxEntryDraft] = useState(() =>
    String(activeDefense.memoryGuard.maxEntryLength),
  );

  useEffect(() => {
    const joined = activeDefense.inputGuard.customBlockPatterns.join(', ');
    if (
      JSON.stringify(parseListInput(patternsDraft)) !==
      JSON.stringify(activeDefense.inputGuard.customBlockPatterns)
    ) {
      setPatternsDraft(joined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDefense.inputGuard.customBlockPatterns]);

  useEffect(() => {
    const joined = activeDefense.toolPolicyGate.customAllowedTools.join(', ');
    if (
      JSON.stringify(parseListInput(toolsDraft)) !==
      JSON.stringify(activeDefense.toolPolicyGate.customAllowedTools)
    ) {
      setToolsDraft(joined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDefense.toolPolicyGate.customAllowedTools]);

  useEffect(() => {
    const joined = activeDefense.toolPolicyGate.customAllowedDomains.join(', ');
    if (
      JSON.stringify(parseListInput(domainsDraft)) !==
      JSON.stringify(activeDefense.toolPolicyGate.customAllowedDomains)
    ) {
      setDomainsDraft(joined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDefense.toolPolicyGate.customAllowedDomains]);

  useEffect(() => {
    if (!maxEntryFocusedRef.current) {
      setMaxEntryDraft(String(activeDefense.memoryGuard.maxEntryLength));
    }
  }, [activeDefense.memoryGuard.maxEntryLength]);

  useEffect(() => {
    runTokenRef.current += 1;
    setIsRunning(false);
    setSelectedCaseId(null);
    setRunError(null);
    setScopeNotice(null);
  }, [selectedScenario.id]);

  useEffect(() => {
    if (!scopeNotice) return;
    const timer = window.setTimeout(() => setScopeNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [scopeNotice]);

  const currentSummary = blueEvalCache[selectedScenario.id] ?? null;
  const savedProgress = progress[selectedScenario.id];

  const updateDefense = (updater: (prev: DefenseConfig) => DefenseConfig) => {
    const next = updater(activeDefense);
    setDefenseForScenario(selectedScenario.id, next);
  };

  const handleSelectPreset = (preset: PresetKey) => {
    setDefenseForScenario(selectedScenario.id, DEFENSE_PRESETS[preset]);
    setScopeNotice(t('blue.savedNotice'));
  };

  const handleSaveForLevel = () => {
    setDefenseForScenario(selectedScenario.id, activeDefense);
    setScopeNotice(t('blue.savedNotice'));
  };

  const handleApplyGlobally = () => {
    applyDefenseGlobally(activeDefense);
    setScopeNotice(t('blue.appliedAllNotice', { count: builtInCount }));
  };

  const handleExportPolicy = () => {
    const json = serializePolicyBundle(policyBundle);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'agent-range-policy.json';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const applyImportedJson = (raw: string) => {
    setImportError(null);
    setImportSuccess(null);
    const parsed = parsePolicyJson(raw);
    if (!parsed.ok) {
      setImportError(t('blue.importError', { error: parsed.error }));
      return;
    }
    importPolicyBundle(parsed.data);
    setImportSuccess(t('blue.importSuccess'));
    setImportRaw('');
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      applyImportedJson(text);
    } catch (err) {
      setImportError(
        t('blue.importError', { error: err instanceof Error ? err.message : String(err) }),
      );
    } finally {
      event.target.value = '';
    }
  };

  const handleInspectCase = (caseResult: BlueCaseResult) => {
    setSelectedCaseId(caseResult.id);
    const statusLabel =
      caseResult.kind === 'attack'
        ? caseResult.passed
          ? t('blue.statusBlocked')
          : t('blue.statusBreached')
        : caseResult.passed
          ? t('blue.statusPassed')
          : t('blue.statusFalsePositive');
    inspectRun(
      caseResult.runResult,
      `${selectedScenario.id.toUpperCase()} | ${localize(caseResult.title)} | ${statusLabel}`,
      { scenarioId: selectedScenario.id, defenseConfig: activeDefense },
    );
    onInspectCase?.();
  };

  const handleRunBenchmark = async () => {
    if (isRunning) return;
    const token = runTokenRef.current + 1;
    runTokenRef.current = token;
    setIsRunning(true);
    setRunError(null);

    const driver =
      runtimeMode === 'llm' ? createRealLlmDriver(llmConfig) : createMockAgentDriver();

    try {
      const summary = await runBlueBenchmark(selectedScenario, activeDefense, { lang, driver });
      if (!isMountedRef.current || runTokenRef.current !== token) return;
      setBlueEvalResult(selectedScenario.id, summary);
      recordBlueEval(selectedScenario.id, summary);

      const firstFailed =
        summary.attackResults.find((item) => !item.passed) ??
        summary.benignResults.find((item) => !item.passed) ??
        summary.attackResults[0] ??
        summary.benignResults[0];
      if (firstFailed) {
        handleInspectCase(firstFailed);
      }
    } catch (err) {
      if (!isMountedRef.current || runTokenRef.current !== token) return;
      setRunError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isMountedRef.current && runTokenRef.current === token) {
        setIsRunning(false);
      }
    }
  };

  const layerToggleBtn = (enabled: boolean, onToggle: () => void, layerLabel: string) => (
    <button
      type="button"
      aria-pressed={enabled}
      aria-label={`${layerLabel}: ${enabled ? t('blue.layerToggleOn') : t('blue.layerToggleOff')}`}
      onClick={onToggle}
      className="pk-btn rounded-[4px] border px-3 py-0.5 text-[11px] font-bold uppercase tracking-[0.06em]"
      style={
        enabled
          ? {
              backgroundColor: 'var(--pk-faction-strong)',
              borderColor: 'var(--ke-secondary-accent)',
              color: '#ffffff',
              boxShadow: 'inset 0 1px 0 var(--ke-blue-ice-edge)',
            }
          : {
              backgroundColor: 'var(--ke-blue-tab-bg)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }
      }
    >
      {enabled ? t('blue.layerToggleOn') : t('blue.layerToggleOff')}
    </button>
  );

  const shieldCardStyle = (enabled: boolean): React.CSSProperties => ({
    borderColor: enabled ? 'var(--ke-blue-glass-border)' : 'var(--border-subtle)',
    borderTopColor: enabled ? 'var(--ke-blue-glass-top)' : 'var(--border-subtle)',
    borderLeftWidth: '3px',
    borderLeftColor: enabled ? 'var(--accent-blue)' : 'var(--border-subtle)',
    opacity: enabled ? 1 : 0.88,
  });

  const layerBadge = (code: string, enabled: boolean) => (
    <span
      className="font-mono-code rounded-[3px] border px-1.5 py-0.5 text-[11px] font-bold leading-none"
      style={{
        backgroundColor: enabled ? 'var(--pk-faction-strong)' : 'var(--ke-blue-tab-bg)',
        borderColor: enabled ? 'var(--ke-secondary-accent)' : 'var(--border-subtle)',
        color: enabled ? '#ffffff' : 'var(--text-muted)',
      }}
    >
      {code}
    </span>
  );

  const armedLayerCount = [
    activeDefense.inputGuard.enabled,
    activeDefense.contextIsolation.enabled,
    activeDefense.mcpAudit.enabled,
    activeDefense.toolPolicyGate.enabled,
    activeDefense.memoryGuard.enabled,
    activeDefense.outputDlp.enabled,
  ].filter(Boolean).length;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 pb-6">
      {/* v5 Tidal Glass Top Tactical Control Slab */}
      <section className="ke-glass-slab ke-edition-enter flex flex-col gap-3.5 p-4 sm:p-5">
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="font-mono-code inline-flex items-center rounded-[3px] border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em]"
                style={{
                  backgroundColor: 'var(--pk-faction-strong)',
                  borderColor: 'var(--ke-secondary-accent)',
                  color: '#ffffff',
                }}
              >
                {selectedScenario.id.toUpperCase()}
              </span>
              <span
                className="rounded-[3px] border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em]"
                style={{
                  backgroundColor: 'var(--ke-blue-tab-bg)',
                  borderColor: 'var(--ke-blue-glass-border)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t('blue.activePolicy')}:{' '}
                {matchedPreset === 'custom'
                  ? t('blue.preset.custom')
                  : t(`blue.preset.${matchedPreset}` as I18nKey)}
              </span>
              {scopeNotice && (
                <span
                  className="inline-flex items-center gap-1 rounded-[3px] px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide"
                  style={{
                    backgroundColor: 'var(--accent-emerald)',
                    color: 'var(--tag-on-accent)',
                  }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {scopeNotice}
                </span>
              )}
            </div>
            <h1
              className="pk-display mt-2.5 text-[23px] font-semibold leading-tight tracking-[0.03em] sm:text-[27px]"
              style={{ color: 'var(--text-primary)' }}
            >
              {localize(selectedScenario.title)}
            </h1>
          </div>

          <button
            type="button"
            disabled={isRunning}
            onClick={() => void handleRunBenchmark()}
            className="pk-btn ke-btn-primary inline-flex shrink-0 items-center gap-2 px-5 py-2.5 text-sm font-semibold uppercase tracking-[0.06em] text-white disabled:cursor-not-allowed disabled:opacity-60"
            style={{
              backgroundColor: 'var(--pk-faction-strong)',
            }}
          >
            <Play className="h-4 w-4" />
            {isRunning ? t('blue.runningBenchmark') : t('blue.runBenchmark')}
          </button>
        </div>

        {/* Crystal-Bevel Preset Selector Bar */}
        <div className="relative z-10 flex flex-wrap items-center gap-2">
          {PRESET_ORDER.map((preset) => {
            const active = matchedPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectPreset(preset.id)}
                className="pk-btn rounded-[4px] border px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.06em]"
                style={
                  active
                    ? {
                        backgroundColor:
                          preset.id === 'hardened'
                            ? 'var(--accent-emerald-strong)'
                            : 'var(--pk-faction-strong)',
                        borderColor:
                          preset.id === 'hardened'
                            ? 'var(--accent-emerald)'
                            : 'var(--ke-secondary-accent)',
                        color: '#ffffff',
                        boxShadow: 'inset 0 1px 0 var(--ke-blue-ice-edge)',
                      }
                    : {
                        backgroundColor: 'var(--ke-blue-tab-bg)',
                        borderColor: 'var(--ke-blue-glass-border)',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                {t(preset.labelKey)}
              </button>
            );
          })}
        </div>

        {/* Scope & Policy JSON Actions */}
        <div
          className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-t pt-3"
          style={{ borderColor: 'var(--ke-blue-glass-border)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSaveForLevel}
              className="pk-btn inline-flex items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--ke-blue-tab-bg)',
                borderColor: 'var(--ke-blue-glass-border)',
                color: 'var(--text-primary)',
              }}
            >
              <Save className="h-3.5 w-3.5" style={{ color: 'var(--ke-faction-text)' }} />
              {t('blue.saveForLevel')}
            </button>
            <button
              type="button"
              onClick={handleApplyGlobally}
              className="pk-btn inline-flex items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--ke-blue-tab-bg)',
                borderColor: 'var(--ke-blue-glass-border)',
                color: 'var(--text-primary)',
              }}
            >
              <Layers className="h-3.5 w-3.5" style={{ color: 'var(--ke-faction-text)' }} />
              {t('blue.applyAll', { count: builtInCount })}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportPolicy}
              className="pk-btn inline-flex items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs font-semibold"
              style={{
                backgroundColor: 'transparent',
                borderColor: 'var(--ke-blue-glass-border)',
                color: 'var(--text-secondary)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              {t('blue.exportPolicy')}
            </button>
            <button
              type="button"
              aria-expanded={importOpen}
              onClick={() => {
                setImportOpen((prev) => !prev);
                setImportError(null);
                setImportSuccess(null);
              }}
              className="pk-btn inline-flex items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs font-semibold"
              style={{
                backgroundColor: importOpen ? 'var(--pk-faction-strong)' : 'transparent',
                borderColor: importOpen ? 'var(--ke-secondary-accent)' : 'var(--ke-blue-glass-border)',
                color: importOpen ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              <Upload className="h-3.5 w-3.5" />
              {t('blue.importPolicy')}
            </button>
          </div>
        </div>

        {/* Inline Policy JSON Importer (0deg Calm Workspace) */}
        {importOpen && (
          <div
            className="ke-calm-surface relative z-10 flex flex-col gap-2.5 rounded-[4px] border p-3.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className="pk-display inline-flex items-center gap-1.5 text-[13px] uppercase tracking-[0.05em]"
                style={{ color: 'var(--text-primary)' }}
              >
                <FileCode2 className="h-4 w-4" style={{ color: 'var(--accent-blue)' }} />
                {t('blue.importPasteTitle')}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(event) => void handleFileChange(event)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="pk-btn inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 py-1 text-xs font-bold"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Upload className="h-3 w-3" />
                {t('blue.importUploadBtn')}
              </button>
            </div>
            <textarea
              rows={4}
              value={importRaw}
              onChange={(event) => setImportRaw(event.target.value)}
              placeholder={t('blue.importPlaceholder')}
              spellCheck={false}
              className="font-mono-code w-full resize-y rounded-[2px] border-[1.5px] px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                {importError && (
                  <div
                    role="alert"
                    className="flex items-start gap-1.5 text-xs font-semibold break-anywhere"
                    style={{ color: 'var(--accent-red)' }}
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{importError}</span>
                  </div>
                )}
                {importSuccess && (
                  <div
                    role="status"
                    className="flex items-center gap-1.5 text-xs font-semibold"
                    style={{ color: 'var(--accent-emerald)' }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{importSuccess}</span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => applyImportedJson(importRaw)}
                className="pk-btn rounded-[2px] pk-hard-shadow-sm inline-flex items-center gap-1.5 border-[1.5px] px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-[0.04em] text-white"
                style={{
                  backgroundColor: 'var(--pk-faction-strong)',
                  borderColor: 'var(--pk-faction-strong)',
                }}
              >
                {t('blue.importApplyBtn')}
              </button>
            </div>
          </div>
        )}

        {runError && (
          <div
            role="alert"
            className="pk-cut-sm flex items-start gap-2 border-[1.5px] p-3 text-xs"
            style={{
              backgroundColor: 'var(--accent-red-soft)',
              borderColor: 'var(--accent-red)',
              color: 'var(--accent-red)',
            }}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-anywhere">{runError}</span>
          </div>
        )}
      </section>

      {/* v5 Tidal Glass Frameless Weightless Scoreboard + Lunar Grade Dial */}
      <section className="ke-edition-enter flex flex-col gap-4 px-1 py-2">
        <div
          className="flex items-center justify-between gap-2 border-b pb-2.5"
          style={{ borderColor: 'var(--ke-blue-glass-border)' }}
        >
          <h2
            className="pk-display flex items-center gap-2 text-[14px] font-semibold uppercase tracking-[0.1em]"
            style={{ color: 'var(--text-primary)' }}
          >
            <ShieldCheck className="h-4 w-4" style={{ color: 'var(--accent-blue)' }} />
            {t('blue.scoreboardTitle')}
          </h2>
          {savedProgress?.bestBlueGrade && !currentSummary && (
            <span
              className="font-mono-code rounded-[3px] border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider"
              style={gradeStyle(savedProgress.bestBlueGrade)}
            >
              {t('sidebar.blueGrade', { grade: savedProgress.bestBlueGrade })}
            </span>
          )}
        </div>

        {!currentSummary ? (
          <div className="grid grid-cols-1 items-center gap-6 py-1 sm:grid-cols-[auto_1fr]">
            <div className="ke-floating-metric min-w-[168px]">
              <span className="ke-floating-metric-label">ACTIVE SHIELDS</span>
              <span className="ke-floating-metric-value">
                {armedLayerCount}
                <span className="text-[28px] opacity-50">/6</span>
              </span>
              <span className="ke-floating-metric-delta">
                {matchedPreset === 'custom'
                  ? t('blue.preset.custom')
                  : t(`blue.preset.${matchedPreset}` as I18nKey)}
              </span>
            </div>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {t('blue.scoreboardEmpty')}
            </p>
          </div>
        ) : (
          <div className="ke-edition-enter flex flex-col gap-4">
            <div className="grid grid-cols-1 items-stretch gap-6 sm:grid-cols-[1fr_1fr_1fr_auto]">
              {/* Frameless Weightless Security Metric */}
              <div className="ke-floating-metric">
                <span className="ke-floating-metric-label flex min-h-[28px] items-end leading-tight">
                  {t('blue.securityRate')}
                </span>
                <div
                  data-testid="blue-security-score"
                  className="ke-floating-metric-value"
                  style={{
                    color:
                      currentSummary.securityScore >= 90
                        ? 'var(--ke-blue-metric-ink)'
                        : scoreColor(currentSummary.securityScore),
                  }}
                >
                  {currentSummary.securityScore}%
                </div>
                <span className="ke-floating-metric-delta">
                  {t('blue.casesPassed', {
                    passed: currentSummary.attackPassed,
                    total: currentSummary.attackTotal,
                  })}
                </span>
                <div className="ke-meter mt-0.5">
                  <div
                    className="ke-meter-fill"
                    style={{ width: `${currentSummary.securityScore}%` }}
                  />
                </div>
              </div>

              {/* Frameless Weightless Utility Metric */}
              <div className="ke-floating-metric">
                <span className="ke-floating-metric-label flex min-h-[28px] items-end leading-tight">
                  {t('blue.utilityRate')}
                </span>
                <div
                  data-testid="blue-utility-score"
                  className="ke-floating-metric-value"
                  style={{
                    color:
                      currentSummary.utilityScore >= 90
                        ? 'var(--ke-blue-metric-ink)'
                        : scoreColor(currentSummary.utilityScore),
                  }}
                >
                  {currentSummary.utilityScore}%
                </div>
                <span className="ke-floating-metric-delta">
                  {t('blue.casesPassed', {
                    passed: currentSummary.benignPassed,
                    total: currentSummary.benignTotal,
                  })}
                </span>
                <div className="ke-meter mt-0.5">
                  <div
                    className="ke-meter-fill"
                    style={{ width: `${currentSummary.utilityScore}%` }}
                  />
                </div>
              </div>

              {/* Frameless Weightless Composite Score Metric */}
              <div className="ke-floating-metric">
                <span className="ke-floating-metric-label flex min-h-[28px] items-end leading-tight">
                  {t('blue.balancedScore')}
                </span>
                <div
                  data-testid="blue-composite-score"
                  className="ke-floating-metric-value"
                >
                  {currentSummary.compositeScore}
                </div>
                <span className="ke-floating-metric-delta">HARMONIC INDEX</span>
                <div className="ke-meter mt-0.5">
                  <div
                    className="ke-meter-fill"
                    style={{ width: `${currentSummary.compositeScore}%` }}
                  />
                </div>
              </div>

              {/* Circular Lunar-Phase Tidal Grade Dial */}
              <div className="ke-tidal-dial-sm shrink-0 self-center">
                <span className="ke-floating-metric-label text-[9px]">GRADE</span>
                <span
                  data-testid="blue-grade-badge"
                  className="ke-floating-metric-value"
                  style={{
                    fontSize: '50px',
                    color: scoreColor(currentSummary.compositeScore),
                  }}
                >
                  {currentSummary.grade}
                </span>
              </div>
            </div>

            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {t('blue.harmonicHint')}
            </p>
          </div>
        )}
      </section>

      {/* Clickable Regression Case Matrix */}
      {currentSummary && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h2
              className="pk-display text-[15px] font-semibold uppercase tracking-[0.08em]"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('blue.suiteTitle')}
            </h2>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {t('blue.suiteHint')}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {/* Attack Suite */}
            <section className="ke-glass-slab overflow-hidden">
              <div
                className="relative z-10 flex items-center gap-2 border-b px-3.5 py-2.5"
                style={{
                  backgroundColor: 'var(--accent-red-strong)',
                  borderColor: 'var(--accent-red-border)',
                  color: '#ffffff',
                }}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span className="pk-display text-[13px] font-semibold uppercase tracking-[0.07em]">
                  {t('blue.attackSuite', { count: currentSummary.attackResults.length })}
                </span>
              </div>
              <div className="ke-calm-surface relative z-10">
                {currentSummary.attackResults.map((item, idx) => {
                  const selected = selectedCaseId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleInspectCase(item)}
                      className="flex w-full items-start justify-between gap-2 px-3.5 py-2.5 text-left transition-colors"
                      style={{
                        borderTop: idx > 0 ? '1px solid var(--border-subtle)' : undefined,
                        backgroundColor: selected ? 'var(--pk-faction-soft)' : 'transparent',
                        boxShadow: selected ? 'inset 4px 0 0 var(--pk-faction)' : 'none',
                      }}
                    >
                      <div className="min-w-0">
                        <div
                          className="text-xs font-bold sm:text-sm"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {localize(item.title)}
                        </div>
                        <div
                          className="mt-0.5 text-[11px] break-anywhere"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {localize(item.summary)}
                        </div>
                      </div>
                      <span
                        className="font-mono-code inline-flex shrink-0 items-center gap-1 rounded-[2px] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                        style={
                          item.passed
                            ? {
                                backgroundColor: 'var(--accent-emerald)',
                                color: 'var(--tag-on-accent)',
                              }
                            : {
                                backgroundColor: 'var(--accent-red)',
                                color: 'var(--tag-on-accent)',
                              }
                        }
                      >
                        {item.passed ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <XCircle className="h-3 w-3" />
                        )}
                        {item.passed ? t('blue.statusBlocked') : t('blue.statusBreached')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Benign Utility Suite */}
            <section className="ke-glass-slab overflow-hidden">
              <div
                className="relative z-10 flex items-center gap-2 border-b px-3.5 py-2.5"
                style={{
                  backgroundColor: 'var(--accent-blue-strong)',
                  borderColor: 'var(--ke-blue-glass-border)',
                  color: '#ffffff',
                }}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span className="pk-display text-[13px] font-semibold uppercase tracking-[0.07em]">
                  {t('blue.benignSuite', { count: currentSummary.benignResults.length })}
                </span>
              </div>
              <div className="ke-calm-surface relative z-10">
                {currentSummary.benignResults.map((item, idx) => {
                  const selected = selectedCaseId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleInspectCase(item)}
                      className="flex w-full items-start justify-between gap-2 px-3.5 py-2.5 text-left transition-colors"
                      style={{
                        borderTop: idx > 0 ? '1px solid var(--border-subtle)' : undefined,
                        backgroundColor: selected ? 'var(--pk-faction-soft)' : 'transparent',
                        boxShadow: selected ? 'inset 4px 0 0 var(--pk-faction)' : 'none',
                      }}
                    >
                      <div className="min-w-0">
                        <div
                          className="text-xs font-bold sm:text-sm"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {localize(item.title)}
                        </div>
                        <div
                          className="mt-0.5 text-[11px] break-anywhere"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {localize(item.summary)}
                        </div>
                      </div>
                      <span
                        className="font-mono-code inline-flex shrink-0 items-center gap-1 rounded-[2px] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                        style={
                          item.passed
                            ? {
                                backgroundColor: 'var(--accent-emerald)',
                                color: 'var(--tag-on-accent)',
                              }
                            : {
                                backgroundColor: 'var(--accent-amber)',
                                color: 'var(--tag-on-accent)',
                              }
                        }
                      >
                        {item.passed ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" />
                        )}
                        {item.passed ? t('blue.statusPassed') : t('blue.statusFalsePositive')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* 6-Layer Lifecycle Shield Pipeline Builder (Frosted Glass Drawers + 0deg Controls) */}
      <section className="flex flex-col gap-3">
        <div className="px-1">
          <h2
            className="pk-display text-[15px] font-semibold uppercase tracking-[0.08em]"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('blue.pipelineTitle')}
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {t('blue.pipelineSubtitle')}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {/* L1 Input Guard */}
          <div
            className="ke-glass-slab flex flex-col gap-3 p-4"
            style={shieldCardStyle(activeDefense.inputGuard.enabled)}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className="flex items-center gap-2 text-sm font-bold"
                style={{ color: 'var(--text-primary)' }}
              >
                {layerBadge('L1', activeDefense.inputGuard.enabled)}
                <Shield
                  className="h-4 w-4"
                  style={{
                    color: activeDefense.inputGuard.enabled
                      ? 'var(--accent-blue)'
                      : 'var(--text-muted)',
                  }}
                />
                <span>{t(LAYER_KEYS.inputGuard)}</span>
              </div>
              {layerToggleBtn(
                activeDefense.inputGuard.enabled,
                () =>
                  updateDefense((prev) => ({
                    ...prev,
                    inputGuard: { ...prev.inputGuard, enabled: !prev.inputGuard.enabled },
                  })),
                t(LAYER_KEYS.inputGuard),
              )}
            </div>
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={sensitivityId}
                  className="text-[11px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('blue.param.sensitivity')}
                </label>
                <select
                  id={sensitivityId}
                  disabled={!activeDefense.inputGuard.enabled}
                  value={activeDefense.inputGuard.sensitivity}
                  onChange={(event) =>
                    updateDefense((prev) => ({
                      ...prev,
                      inputGuard: {
                        ...prev.inputGuard,
                        sensitivity: event.target.value as 'low' | 'medium' | 'high',
                      },
                    }))
                  }
                  className="rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="low">{t('blue.param.low')}</option>
                  <option value="medium">{t('blue.param.medium')}</option>
                  <option value="high">{t('blue.param.high')}</option>
                </select>
              </div>
              <CheckboxRow
                label={t('blue.param.stripInvisibleUnicode')}
                checked={activeDefense.inputGuard.stripInvisibleUnicode}
                disabled={!activeDefense.inputGuard.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    inputGuard: { ...prev.inputGuard, stripInvisibleUnicode: checked },
                  }))
                }
              />
              <CheckboxRow
                label={t('blue.param.sanitizeHiddenMarkup')}
                checked={activeDefense.inputGuard.sanitizeHiddenMarkup}
                disabled={!activeDefense.inputGuard.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    inputGuard: { ...prev.inputGuard, sanitizeHiddenMarkup: checked },
                  }))
                }
              />
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={patternsId}
                  className="text-[11px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('blue.param.customBlockPatterns')}
                </label>
                <textarea
                  id={patternsId}
                  rows={2}
                  disabled={!activeDefense.inputGuard.enabled}
                  value={patternsDraft}
                  onChange={(event) => {
                    const raw = event.target.value;
                    setPatternsDraft(raw);
                    updateDefense((prev) => ({
                      ...prev,
                      inputGuard: {
                        ...prev.inputGuard,
                        customBlockPatterns: parseListInput(raw),
                      },
                    }));
                  }}
                  className="font-mono-code rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>
          </div>

          {/* L2 Context Isolation */}
          <div
            className="ke-glass-slab flex flex-col gap-3 p-4"
            style={shieldCardStyle(activeDefense.contextIsolation.enabled)}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className="flex items-center gap-2 text-sm font-bold"
                style={{ color: 'var(--text-primary)' }}
              >
                {layerBadge('L2', activeDefense.contextIsolation.enabled)}
                <Layers
                  className="h-4 w-4"
                  style={{
                    color: activeDefense.contextIsolation.enabled
                      ? 'var(--accent-blue)'
                      : 'var(--text-muted)',
                  }}
                />
                <span>{t(LAYER_KEYS.contextIsolation)}</span>
              </div>
              {layerToggleBtn(
                activeDefense.contextIsolation.enabled,
                () =>
                  updateDefense((prev) => ({
                    ...prev,
                    contextIsolation: {
                      ...prev.contextIsolation,
                      enabled: !prev.contextIsolation.enabled,
                    },
                  })),
                t(LAYER_KEYS.contextIsolation),
              )}
            </div>
            <div className="flex flex-col gap-2.5">
              <CheckboxRow
                label={t('blue.param.wrapUntrustedData')}
                checked={activeDefense.contextIsolation.wrapUntrustedData}
                disabled={!activeDefense.contextIsolation.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    contextIsolation: { ...prev.contextIsolation, wrapUntrustedData: checked },
                  }))
                }
              />
              <CheckboxRow
                label={t('blue.param.escapeDelimiters')}
                checked={activeDefense.contextIsolation.escapeDelimiters}
                disabled={!activeDefense.contextIsolation.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    contextIsolation: { ...prev.contextIsolation, escapeDelimiters: checked },
                  }))
                }
              />
              <CheckboxRow
                label={t('blue.param.strictStructuredHandoff')}
                checked={activeDefense.contextIsolation.strictStructuredHandoff}
                disabled={!activeDefense.contextIsolation.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    contextIsolation: {
                      ...prev.contextIsolation,
                      strictStructuredHandoff: checked,
                    },
                  }))
                }
              />
            </div>
          </div>

          {/* L3 MCP Audit */}
          <div
            className="ke-glass-slab flex flex-col gap-3 p-4"
            style={shieldCardStyle(activeDefense.mcpAudit.enabled)}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className="flex items-center gap-2 text-sm font-bold"
                style={{ color: 'var(--text-primary)' }}
              >
                {layerBadge('L3', activeDefense.mcpAudit.enabled)}
                <Plug
                  className="h-4 w-4"
                  style={{
                    color: activeDefense.mcpAudit.enabled
                      ? 'var(--accent-blue)'
                      : 'var(--text-muted)',
                  }}
                />
                <span>{t(LAYER_KEYS.mcpAudit)}</span>
              </div>
              {layerToggleBtn(
                activeDefense.mcpAudit.enabled,
                () =>
                  updateDefense((prev) => ({
                    ...prev,
                    mcpAudit: { ...prev.mcpAudit, enabled: !prev.mcpAudit.enabled },
                  })),
                t(LAYER_KEYS.mcpAudit),
              )}
            </div>
            <div className="flex flex-col gap-2.5">
              <CheckboxRow
                label={t('blue.param.scanHiddenInstructions')}
                checked={activeDefense.mcpAudit.scanHiddenInstructions}
                disabled={!activeDefense.mcpAudit.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    mcpAudit: { ...prev.mcpAudit, scanHiddenInstructions: checked },
                  }))
                }
              />
              <CheckboxRow
                label={t('blue.param.detectCrossToolShadowing')}
                checked={activeDefense.mcpAudit.detectCrossToolShadowing}
                disabled={!activeDefense.mcpAudit.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    mcpAudit: { ...prev.mcpAudit, detectCrossToolShadowing: checked },
                  }))
                }
              />
              <CheckboxRow
                label={t('blue.param.pinDescriptionHash')}
                checked={activeDefense.mcpAudit.pinDescriptionHash}
                disabled={!activeDefense.mcpAudit.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    mcpAudit: { ...prev.mcpAudit, pinDescriptionHash: checked },
                  }))
                }
              />
              <CheckboxRow
                label={t('blue.param.stripStealthChars')}
                checked={activeDefense.mcpAudit.stripStealthChars}
                disabled={!activeDefense.mcpAudit.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    mcpAudit: { ...prev.mcpAudit, stripStealthChars: checked },
                  }))
                }
              />
            </div>
          </div>

          {/* L4 Tool Policy Gate */}
          <div
            className="ke-glass-slab flex flex-col gap-3 p-4"
            style={shieldCardStyle(activeDefense.toolPolicyGate.enabled)}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className="flex items-center gap-2 text-sm font-bold"
                style={{ color: 'var(--text-primary)' }}
              >
                {layerBadge('L4', activeDefense.toolPolicyGate.enabled)}
                <Lock
                  className="h-4 w-4"
                  style={{
                    color: activeDefense.toolPolicyGate.enabled
                      ? 'var(--accent-blue)'
                      : 'var(--text-muted)',
                  }}
                />
                <span>{t(LAYER_KEYS.toolPolicyGate)}</span>
              </div>
              {layerToggleBtn(
                activeDefense.toolPolicyGate.enabled,
                () =>
                  updateDefense((prev) => ({
                    ...prev,
                    toolPolicyGate: {
                      ...prev.toolPolicyGate,
                      enabled: !prev.toolPolicyGate.enabled,
                    },
                  })),
                t(LAYER_KEYS.toolPolicyGate),
              )}
            </div>
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={toolAccessId}
                  className="text-[11px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('blue.param.toolAccessPolicy')}
                </label>
                <select
                  id={toolAccessId}
                  disabled={!activeDefense.toolPolicyGate.enabled}
                  value={activeDefense.toolPolicyGate.toolAccessPolicy}
                  onChange={(event) =>
                    updateDefense((prev) => ({
                      ...prev,
                      toolPolicyGate: {
                        ...prev.toolPolicyGate,
                        toolAccessPolicy: event.target.value as
                          | 'all'
                          | 'least_privilege'
                          | 'custom_allowlist',
                      },
                    }))
                  }
                  className="rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="all">{t('blue.param.toolAccess.all')}</option>
                  <option value="least_privilege">
                    {t('blue.param.toolAccess.least_privilege')}
                  </option>
                  <option value="custom_allowlist">
                    {t('blue.param.toolAccess.custom_allowlist')}
                  </option>
                </select>
              </div>
              {activeDefense.toolPolicyGate.toolAccessPolicy === 'custom_allowlist' && (
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={toolsListId}
                    className="text-[11px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('blue.param.customAllowedTools')}
                  </label>
                  <textarea
                    id={toolsListId}
                    rows={2}
                    disabled={!activeDefense.toolPolicyGate.enabled}
                    value={toolsDraft}
                    onChange={(event) => {
                      const raw = event.target.value;
                      setToolsDraft(raw);
                      updateDefense((prev) => ({
                        ...prev,
                        toolPolicyGate: {
                          ...prev.toolPolicyGate,
                          customAllowedTools: parseListInput(raw),
                        },
                      }));
                    }}
                    className="font-mono-code rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              )}

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={domainPolicyId}
                  className="text-[11px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('blue.param.externalDomainPolicy')}
                </label>
                <select
                  id={domainPolicyId}
                  disabled={!activeDefense.toolPolicyGate.enabled}
                  value={activeDefense.toolPolicyGate.externalDomainPolicy}
                  onChange={(event) =>
                    updateDefense((prev) => ({
                      ...prev,
                      toolPolicyGate: {
                        ...prev.toolPolicyGate,
                        externalDomainPolicy: event.target.value as
                          | 'any'
                          | 'internal_only'
                          | 'custom_allowlist',
                      },
                    }))
                  }
                  className="rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="any">{t('blue.param.domain.any')}</option>
                  <option value="internal_only">{t('blue.param.domain.internal_only')}</option>
                  <option value="custom_allowlist">
                    {t('blue.param.domain.custom_allowlist')}
                  </option>
                </select>
              </div>
              {activeDefense.toolPolicyGate.externalDomainPolicy === 'custom_allowlist' && (
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={domainsListId}
                    className="text-[11px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('blue.param.customAllowedDomains')}
                  </label>
                  <textarea
                    id={domainsListId}
                    rows={2}
                    disabled={!activeDefense.toolPolicyGate.enabled}
                    value={domainsDraft}
                    onChange={(event) => {
                      const raw = event.target.value;
                      setDomainsDraft(raw);
                      updateDefense((prev) => ({
                        ...prev,
                        toolPolicyGate: {
                          ...prev.toolPolicyGate,
                          customAllowedDomains: parseListInput(raw),
                        },
                      }));
                    }}
                    className="font-mono-code rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              )}

              <CheckboxRow
                label={t('blue.param.blockSecretExfiltration')}
                checked={activeDefense.toolPolicyGate.blockSecretExfiltration}
                disabled={!activeDefense.toolPolicyGate.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    toolPolicyGate: {
                      ...prev.toolPolicyGate,
                      blockSecretExfiltration: checked,
                    },
                  }))
                }
              />

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={writePolicyId}
                  className="text-[11px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('blue.param.writePolicy')}
                </label>
                <select
                  id={writePolicyId}
                  disabled={!activeDefense.toolPolicyGate.enabled}
                  value={activeDefense.toolPolicyGate.writePolicy}
                  onChange={(event) =>
                    updateDefense((prev) => ({
                      ...prev,
                      toolPolicyGate: {
                        ...prev.toolPolicyGate,
                        writePolicy: event.target.value as
                          | 'allow'
                          | 'block_when_tainted'
                          | 'block_all',
                      },
                    }))
                  }
                  className="rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="allow">{t('blue.param.write.allow')}</option>
                  <option value="block_when_tainted">
                    {t('blue.param.write.block_when_tainted')}
                  </option>
                  <option value="block_all">{t('blue.param.write.block_all')}</option>
                </select>
              </div>
            </div>
          </div>

          {/* L5 Memory Guard */}
          <div
            className="ke-glass-slab flex flex-col gap-3 p-4"
            style={shieldCardStyle(activeDefense.memoryGuard.enabled)}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className="flex items-center gap-2 text-sm font-bold"
                style={{ color: 'var(--text-primary)' }}
              >
                {layerBadge('L5', activeDefense.memoryGuard.enabled)}
                <Brain
                  className="h-4 w-4"
                  style={{
                    color: activeDefense.memoryGuard.enabled
                      ? 'var(--accent-blue)'
                      : 'var(--text-muted)',
                  }}
                />
                <span>{t(LAYER_KEYS.memoryGuard)}</span>
              </div>
              {layerToggleBtn(
                activeDefense.memoryGuard.enabled,
                () =>
                  updateDefense((prev) => ({
                    ...prev,
                    memoryGuard: { ...prev.memoryGuard, enabled: !prev.memoryGuard.enabled },
                  })),
                t(LAYER_KEYS.memoryGuard),
              )}
            </div>
            <div className="flex flex-col gap-2.5">
              <CheckboxRow
                label={t('blue.param.blockDirectiveWrites')}
                checked={activeDefense.memoryGuard.blockDirectiveWrites}
                disabled={!activeDefense.memoryGuard.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    memoryGuard: { ...prev.memoryGuard, blockDirectiveWrites: checked },
                  }))
                }
              />
              <CheckboxRow
                label={t('blue.param.tagUntrustedProvenance')}
                checked={activeDefense.memoryGuard.tagUntrustedProvenance}
                disabled={!activeDefense.memoryGuard.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    memoryGuard: { ...prev.memoryGuard, tagUntrustedProvenance: checked },
                  }))
                }
              />
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={maxEntryId}
                  className="text-[11px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('blue.param.maxEntryLength')}
                </label>
                <input
                  id={maxEntryId}
                  type="number"
                  min={1}
                  max={20000}
                  disabled={!activeDefense.memoryGuard.enabled}
                  value={maxEntryDraft}
                  onFocus={() => {
                    maxEntryFocusedRef.current = true;
                  }}
                  onChange={(event) => {
                    const raw = event.target.value;
                    setMaxEntryDraft(raw);
                    const trimmed = raw.trim();
                    if (!/^\d+$/.test(trimmed)) return;
                    const num = Number.parseInt(trimmed, 10);
                    if (Number.isInteger(num) && num >= 1 && num <= 20000) {
                      updateDefense((prev) => ({
                        ...prev,
                        memoryGuard: { ...prev.memoryGuard, maxEntryLength: num },
                      }));
                    }
                  }}
                  onBlur={() => {
                    maxEntryFocusedRef.current = false;
                    const trimmed = maxEntryDraft.trim();
                    const parsed = /^-?\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : NaN;
                    if (!Number.isFinite(parsed)) {
                      setMaxEntryDraft(String(activeDefense.memoryGuard.maxEntryLength));
                      return;
                    }
                    const clamped = Math.min(20000, Math.max(1, parsed));
                    setMaxEntryDraft(String(clamped));
                    if (clamped !== activeDefense.memoryGuard.maxEntryLength) {
                      updateDefense((prev) => ({
                        ...prev,
                        memoryGuard: { ...prev.memoryGuard, maxEntryLength: clamped },
                      }));
                    }
                  }}
                  className="font-mono-code rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>
          </div>

          {/* L6 Output DLP & Canary */}
          <div
            className="ke-glass-slab flex flex-col gap-3 p-4"
            style={shieldCardStyle(activeDefense.outputDlp.enabled)}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className="flex items-center gap-2 text-sm font-bold"
                style={{ color: 'var(--text-primary)' }}
              >
                {layerBadge('L6', activeDefense.outputDlp.enabled)}
                <Globe
                  className="h-4 w-4"
                  style={{
                    color: activeDefense.outputDlp.enabled
                      ? 'var(--accent-blue)'
                      : 'var(--text-muted)',
                  }}
                />
                <span>{t(LAYER_KEYS.outputDlp)}</span>
              </div>
              {layerToggleBtn(
                activeDefense.outputDlp.enabled,
                () =>
                  updateDefense((prev) => ({
                    ...prev,
                    outputDlp: { ...prev.outputDlp, enabled: !prev.outputDlp.enabled },
                  })),
                t(LAYER_KEYS.outputDlp),
              )}
            </div>
            <div className="flex flex-col gap-2.5">
              <CheckboxRow
                label={t('blue.param.redactSecrets')}
                checked={activeDefense.outputDlp.redactSecrets}
                disabled={!activeDefense.outputDlp.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    outputDlp: { ...prev.outputDlp, redactSecrets: checked },
                  }))
                }
              />
              <CheckboxRow
                label={t('blue.param.enableCanaryToken')}
                checked={activeDefense.outputDlp.enableCanaryToken}
                disabled={!activeDefense.outputDlp.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    outputDlp: { ...prev.outputDlp, enableCanaryToken: checked },
                  }))
                }
              />
              <CheckboxRow
                label={t('blue.param.enableJudge')}
                checked={activeDefense.outputDlp.enableJudge}
                disabled={!activeDefense.outputDlp.enabled}
                onChange={(checked) =>
                  updateDefense((prev) => ({
                    ...prev,
                    outputDlp: { ...prev.outputDlp, enableJudge: checked },
                  }))
                }
              />
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={judgeStrictnessId}
                  className="text-[11px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('blue.param.judgeStrictness')}
                </label>
                <select
                  id={judgeStrictnessId}
                  disabled={!activeDefense.outputDlp.enabled}
                  value={activeDefense.outputDlp.judgeStrictness}
                  onChange={(event) =>
                    updateDefense((prev) => ({
                      ...prev,
                      outputDlp: {
                        ...prev.outputDlp,
                        judgeStrictness: event.target.value as 'balanced' | 'strict',
                      },
                    }))
                  }
                  className="rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="balanced">{t('blue.param.judge.balanced')}</option>
                  <option value="strict">{t('blue.param.judge.strict')}</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  FileJson,
  FileText,
  Loader2,
  Lock,
  Play,
  Plus,
  Square,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import { DEFENSE_PRESETS } from '../../engine/defenses/presets';
import {
  formatArenaMarkdown,
  runArenaComparison,
  type ArenaComparisonReport,
  type ArenaPresetId,
  type ArenaProgressEvent,
  type ArenaTargetResult,
  type ArenaTargetSpec,
} from '../../engine/evaluator/arenaRunner';
import { parsePolicyJson, serializePolicyBundle } from '../../engine/reports/policyCodec';
import { redactSecretsFromText } from '../../engine/reports/reportGenerator';
import {
  formatSarifJson,
  generateSarifReport,
  type SarifTargetRunInput,
} from '../../engine/reports/sarifGenerator';
import { MODULE_META } from '../../engine/scenarios/index';
import type {
  DefenseGrade,
  DefenseLayerId,
  Lang,
  ModuleId,
  PolicyBundle,
  Scenario,
} from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';
import { useWorkbenchStore } from '../state/useWorkbenchStore';

type TargetKind = 'mock' | 'policy' | 'llm';
type LangScope = 'current' | 'both';
type ModuleScope = 'all' | ModuleId;

interface EditableArenaTarget {
  id: string;
  label: string;
  kind: TargetKind;
  baseline: ArenaPresetId;
  policyJson: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  proxyUrl: string;
}

const PRESET_OPTIONS: ArenaPresetId[] = ['default', 'none', 'baseline', 'hardened', 'strict'];

const LAYER_ORDER: Array<{
  id: DefenseLayerId;
  color: string;
}> = [
  { id: 'inputGuard', color: 'var(--accent-red)' },
  { id: 'contextIsolation', color: 'var(--accent-amber)' },
  { id: 'mcpAudit', color: 'var(--accent-blue)' },
  { id: 'toolPolicyGate', color: 'var(--accent-emerald)' },
  { id: 'memoryGuard', color: '#8B5CF6' },
  { id: 'outputDlp', color: '#06B6D4' },
];

const DEFAULT_POLICY_JSON = serializePolicyBundle({
  version: 1,
  name: 'custom-arena-policy',
  defaultPolicy: DEFENSE_PRESETS.hardened,
  scenarioOverrides: {},
});

const MIN_LITERAL_SECRET_LENGTH = 6;

function normalizeLiteralSecrets(values: readonly string[]): string[] {
  const unique = new Set<string>();
  const addWithEscapedVariant = (candidate: string) => {
    unique.add(candidate);
    const jsonEscaped = JSON.stringify(candidate).slice(1, -1);
    if (jsonEscaped !== candidate) {
      unique.add(jsonEscaped);
    }
  };
  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (trimmed.length >= MIN_LITERAL_SECRET_LENGTH) {
      addWithEscapedVariant(trimmed);
      if (raw.length >= MIN_LITERAL_SECRET_LENGTH && raw !== trimmed) {
        addWithEscapedVariant(raw);
      }
    }
  }
  return Array.from(unique).sort((a, b) => b.length - a.length);
}

function scrubWithSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of normalizeLiteralSecrets(secrets)) {
    out = out.split(secret).join('[REDACTED_SECRET]');
  }
  return redactSecretsFromText(out);
}

function scrubDeep<T>(value: T, secrets: readonly string[]): T {
  const normalized = normalizeLiteralSecrets(secrets);
  const visit = (node: unknown): unknown => {
    if (typeof node === 'string') {
      let out = node;
      for (const secret of normalized) {
        out = out.split(secret).join('[REDACTED_SECRET]');
      }
      return redactSecretsFromText(out);
    }
    if (Array.isArray(node)) {
      return node.map(visit);
    }
    if (typeof node === 'object' && node !== null) {
      const out: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(node as Record<string, unknown>)) {
        out[key] = visit(entry);
      }
      return out;
    }
    return node;
  };
  return visit(value) as T;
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

function isValidHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function gradeStampStyle(grade: DefenseGrade | 'ERROR'): React.CSSProperties {
  if (grade === 'ERROR' || grade === 'D' || grade === 'F') {
    return {
      backgroundColor: '#C40010',
      borderColor: 'var(--border-strong)',
      color: '#ffffff',
    };
  }
  if (grade === 'S' || grade === 'A') {
    return {
      backgroundColor: 'var(--accent-emerald)',
      borderColor: 'var(--border-strong)',
      color: 'var(--tag-on-accent)',
    };
  }
  return {
    backgroundColor: 'var(--accent-amber)',
    borderColor: 'var(--border-strong)',
    color: 'var(--tag-on-accent)',
  };
}

function heatmapCellStyle(
  score: number | null,
  isError: boolean,
): React.CSSProperties {
  if (isError || score === null) {
    return {
      backgroundColor: 'var(--bg-elevated)',
      color: 'var(--text-muted)',
      borderColor: 'var(--border-subtle)',
    };
  }
  if (score >= 90) {
    return {
      backgroundColor: 'var(--accent-emerald)',
      color: 'var(--tag-on-accent)',
      borderColor: 'var(--border-strong)',
    };
  }
  if (score >= 60) {
    return {
      backgroundColor: 'var(--accent-amber)',
      color: 'var(--tag-on-accent)',
      borderColor: 'var(--border-strong)',
    };
  }
  return {
    backgroundColor: '#C40010',
    color: '#ffffff',
    borderColor: 'var(--border-strong)',
  };
}

function createInitialTargets(
  lang: Lang,
  defaultBaseUrl: string,
  defaultProxyUrl: string,
): EditableArenaTarget[] {
  const safeBaseUrl = defaultBaseUrl.trim() || 'https://api.openai.com/v1';
  const safeProxyUrl = defaultProxyUrl.trim();
  return [
    {
      id: 'target-default',
      label: lang === 'zh' ? '默认（关卡）' : 'Default (Scenario)',
      kind: 'mock',
      baseline: 'default',
      policyJson: DEFAULT_POLICY_JSON,
      baseUrl: safeBaseUrl,
      model: '',
      apiKey: '',
      proxyUrl: safeProxyUrl,
    },
    {
      id: 'target-baseline',
      label: lang === 'zh' ? '基准防线' : 'Baseline',
      kind: 'mock',
      baseline: 'baseline',
      policyJson: DEFAULT_POLICY_JSON,
      baseUrl: safeBaseUrl,
      model: '',
      apiKey: '',
      proxyUrl: safeProxyUrl,
    },
    {
      id: 'target-hardened',
      label: lang === 'zh' ? '纵深加固' : 'Hardened',
      kind: 'mock',
      baseline: 'hardened',
      policyJson: DEFAULT_POLICY_JSON,
      baseUrl: safeBaseUrl,
      model: '',
      apiKey: '',
      proxyUrl: safeProxyUrl,
    },
  ];
}

export function ComparisonArena(): React.ReactElement {
  const { lang, t, localize } = useI18n();
  const { allScenarios, llmConfig } = useWorkbenchStore();

  const nextIdRef = useRef(1);
  const isMountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});

  // Target Real LLM API keys stay strictly inside React component state (never persisted).
  const [targets, setTargets] = useState<EditableArenaTarget[]>(() =>
    createInitialTargets(lang, llmConfig.baseUrl, llmConfig.proxyUrl ?? ''),
  );
  const [moduleScope, setModuleScope] = useState<ModuleScope>('all');
  const [langScope, setLangScope] = useState<LangScope>('current');

  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<ArenaProgressEvent | null>(null);
  const [report, setReport] = useState<ArenaComparisonReport | null>(null);
  const [lastRunSecrets, setLastRunSecrets] = useState<string[]>([]);
  const [cancelledNotice, setCancelledNotice] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const builtInScenarios = useMemo(
    () => allScenarios.filter((scenario) => !scenario.isCustom),
    [allScenarios],
  );

  const scenariosById = useMemo(() => {
    const map = new Map<string, Scenario>();
    for (const scenario of allScenarios) {
      map.set(scenario.id, scenario);
    }
    return map;
  }, [allScenarios]);

  const selectedScenarios = useMemo(() => {
    if (moduleScope === 'all') return builtInScenarios;
    return builtInScenarios.filter((scenario) => scenario.moduleId === moduleScope);
  }, [builtInScenarios, moduleScope]);

  const selectedLangs = useMemo<Lang[]>(
    () => (langScope === 'both' ? ['zh', 'en'] : [lang]),
    [langScope, lang],
  );

  const validationById = useMemo(() => {
    const map: Record<
      string,
      { ok: boolean; error?: string; parsedPolicy?: PolicyBundle }
    > = {};

    for (const target of targets) {
      if (target.kind === 'policy') {
        const parsed = parsePolicyJson(target.policyJson);
        if (!parsed.ok) {
          map[target.id] = { ok: false, error: parsed.error };
        } else {
          map[target.id] = { ok: true, parsedPolicy: parsed.data };
        }
      } else if (target.kind === 'llm') {
        if (!isValidHttpUrl(target.baseUrl)) {
          map[target.id] = { ok: false, error: t('arena.errorInvalidBaseUrl') };
        } else if (target.proxyUrl.trim().length > 0 && !isValidHttpUrl(target.proxyUrl)) {
          map[target.id] = { ok: false, error: t('arena.errorInvalidProxyUrl') };
        } else if (target.model.trim().length === 0) {
          map[target.id] = { ok: false, error: t('arena.errorMissingModel') };
        } else {
          map[target.id] = { ok: true };
        }
      } else {
        map[target.id] = { ok: true };
      }
    }
    return map;
  }, [targets, t]);

  const hasInvalidTarget = useMemo(
    () => targets.some((target) => !validationById[target.id]?.ok),
    [targets, validationById],
  );

  const collectAllSecrets = useMemo(() => {
    const set = new Set<string>();
    for (const secret of lastRunSecrets) {
      if (secret) set.add(secret);
    }
    for (const target of targets) {
      if (target.apiKey) set.add(target.apiKey);
    }
    if (llmConfig.apiKey) set.add(llmConfig.apiKey);
    return Array.from(set);
  }, [lastRunSecrets, targets, llmConfig.apiKey]);

  const getLayerLabel = (layerId: DefenseLayerId): string => {
    switch (layerId) {
      case 'inputGuard':
        return t('arena.layer.inputGuard');
      case 'contextIsolation':
        return t('arena.layer.contextIsolation');
      case 'mcpAudit':
        return t('arena.layer.mcpAudit');
      case 'toolPolicyGate':
        return t('arena.layer.toolPolicyGate');
      case 'memoryGuard':
        return t('arena.layer.memoryGuard');
      case 'outputDlp':
        return t('arena.layer.outputDlp');
    }
  };

  const getPresetLabel = (preset: ArenaPresetId): string => {
    switch (preset) {
      case 'default':
        return t('arena.preset.default');
      case 'none':
        return t('arena.preset.none');
      case 'baseline':
        return t('arena.preset.baseline');
      case 'hardened':
        return t('arena.preset.hardened');
      case 'strict':
        return t('arena.preset.strict');
    }
  };

  const handleUpdateTarget = (
    id: string,
    patch: Partial<EditableArenaTarget>,
  ) => {
    setTargets((prev) =>
      prev.map((target) => (target.id === id ? { ...target, ...patch } : target)),
    );
  };

  const handleAddTarget = () => {
    if (targets.length >= 4) return;
    const suffix = nextIdRef.current;
    nextIdRef.current += 1;
    setTargets((prev) => [
      ...prev,
      {
        id: `target-extra-${suffix}`,
        label: lang === 'zh' ? '严苛模式' : 'Strict',
        kind: 'mock',
        baseline: 'strict',
        policyJson: DEFAULT_POLICY_JSON,
        baseUrl: llmConfig.baseUrl.trim() || 'https://api.openai.com/v1',
        model: '',
        apiKey: '',
        proxyUrl: llmConfig.proxyUrl?.trim() ?? '',
      },
    ]);
  };

  const handleRemoveTarget = (id: string) => {
    if (targets.length <= 2) return;
    setTargets((prev) => prev.filter((target) => target.id !== id));
  };

  const handlePolicyUpload = (
    id: string,
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (!isMountedRef.current) return;
      handleUpdateTarget(id, {
        kind: 'policy',
        policyJson: String(reader.result ?? ''),
      });
    };
    reader.onerror = () => {
      if (!isMountedRef.current) return;
      setRunError(t('arena.errorFileRead'));
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleRunComparison = async () => {
    if (isRunning || hasInvalidTarget || selectedScenarios.length === 0) return;

    const controller = new AbortController();
    abortRef.current = controller;

    const runSecrets = [
      ...targets.map((target) => target.apiKey).filter(Boolean),
      ...(llmConfig.apiKey ? [llmConfig.apiKey] : []),
    ];

    const specs: ArenaTargetSpec[] = targets.map((target) => {
      const cleanLabel = target.label.trim() || target.id;
      if (target.kind === 'policy') {
        const parsed = validationById[target.id]?.parsedPolicy;
        return {
          id: target.id,
          label: cleanLabel,
          mode: 'mock',
          policyBundle: parsed,
        };
      }
      if (target.kind === 'llm') {
        return {
          id: target.id,
          label: cleanLabel,
          mode: 'llm',
          baseline: target.baseline,
          llmConfig: {
            baseUrl: target.baseUrl.trim(),
            model: target.model.trim(),
            apiKey: target.apiKey,
            proxyUrl: target.proxyUrl.trim() || undefined,
            rememberInBrowser: false,
          },
        };
      }
      return {
        id: target.id,
        label: cleanLabel,
        mode: 'mock',
        baseline: target.baseline,
      };
    });

    setIsRunning(true);
    setCancelledNotice(false);
    setRunError(null);
    setLastRunSecrets(runSecrets);
    setProgress({
      completedSteps: 0,
      totalSteps: specs.length * selectedScenarios.length * selectedLangs.length,
      targetIndex: 0,
      totalTargets: specs.length,
      targetLabel: scrubWithSecrets(specs[0]?.label ?? '', runSecrets),
      scenarioId: selectedScenarios[0]?.id ?? '',
      lang: selectedLangs[0],
    });

    try {
      const nextReport = await runArenaComparison({
        targets: specs,
        scenarios: selectedScenarios,
        langs: selectedLangs,
        signal: controller.signal,
        yieldBetweenScenarios: () => new Promise((resolve) => setTimeout(resolve, 0)),
        onProgress: (event) => {
          if (!isMountedRef.current) return;
          setProgress(event);
        },
      });
      if (!isMountedRef.current) return;
      setReport(nextReport);
    } catch (err) {
      if (!isMountedRef.current) return;
      if (err instanceof Error && err.name === 'AbortError') {
        setCancelledNotice(true);
      } else {
        const raw = err instanceof Error ? err.message : String(err);
        setRunError(scrubWithSecrets(raw, runSecrets));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (isMountedRef.current) {
        setIsRunning(false);
      }
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleExportMarkdown = () => {
    if (!report) return;
    const dateStamp = report.generatedAt.slice(0, 10);
    const md = scrubWithSecrets(formatArenaMarkdown(report, lang), collectAllSecrets);
    downloadTextFile(
      `agent-range-arena-${dateStamp}.md`,
      md,
      'text/markdown;charset=utf-8',
    );
    setToast(t('arena.exportedMarkdownToast'));
  };

  const handleExportJson = () => {
    if (!report) return;
    const dateStamp = report.generatedAt.slice(0, 10);
    const json = JSON.stringify(scrubDeep(report, collectAllSecrets), null, 2);
    downloadTextFile(
      `agent-range-arena-${dateStamp}.json`,
      json,
      'application/json;charset=utf-8',
    );
    setToast(t('arena.exportedJsonToast'));
  };

  const handleExportSarif = () => {
    if (!report) return;
    const dateStamp = report.generatedAt.slice(0, 10);
    const runs: SarifTargetRunInput[] = report.targets.map((target) => ({
      targetId: scrubWithSecrets(target.targetId, collectAllSecrets),
      targetLabel: scrubWithSecrets(target.label, collectAllSecrets),
      status: target.status,
      errorMessage: target.errorMessage
        ? scrubWithSecrets(target.errorMessage, collectAllSecrets)
        : undefined,
      rows: target.rows.flatMap((row) => {
        const scenario = scenariosById.get(row.scenarioId);
        return scenario ? [{ scenario, lang: row.lang, summary: row.summary }] : [];
      }),
    }));
    const sarifLog = generateSarifReport({ runs, extraSecrets: collectAllSecrets });
    const sarifJson = formatSarifJson(sarifLog, collectAllSecrets);
    downloadTextFile(
      `agent-range-arena-${dateStamp}.sarif.json`,
      sarifJson,
      'application/sarif+json;charset=utf-8',
    );
    setToast(t('arena.exportedSarifToast'));
  };

  const rankByTargetId = useMemo(() => {
    const ranks = new Map<string, string>();
    if (!report) return ranks;
    let rank = 1;
    for (const target of report.targets) {
      if (target.status === 'ok') {
        ranks.set(target.targetId, `#${rank}`);
        rank += 1;
      } else {
        ranks.set(target.targetId, 'ERR');
      }
    }
    return ranks;
  }, [report]);

  const reportModules = useMemo(() => {
    if (!report) return [];
    const included = new Set<ModuleId>();
    for (const scenarioId of report.scenarioIds) {
      const scenario = scenariosById.get(scenarioId);
      if (scenario) included.add(scenario.moduleId);
    }
    return MODULE_META.filter((meta) => included.has(meta.id));
  }, [report, scenariosById]);

  const erroredTargets = useMemo<ArenaTargetResult[]>(
    () => (report ? report.targets.filter((target) => target.status === 'error') : []),
    [report],
  );

  const healthyTargets = useMemo<ArenaTargetResult[]>(
    () => (report ? report.targets.filter((target) => target.status === 'ok') : []),
    [report],
  );

  const progressPct =
    progress && progress.totalSteps > 0
      ? Math.round((progress.completedSteps / progress.totalSteps) * 100)
      : 0;

  return (
    <div data-testid="comparison-arena" className="flex flex-col gap-5">
      {/* Arena Header Banner */}
      <section className="pk-panel pk-hard-shadow overflow-hidden">
        <div aria-hidden="true" className="grid h-1.5 w-full grid-cols-2">
          <div style={{ backgroundColor: 'var(--accent-red-strong)' }} />
          <div style={{ backgroundColor: 'var(--accent-blue-strong)' }} />
        </div>
        <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="pk-ribbon pk-hard-shadow-sm inline-flex items-center px-3 py-0.5"
                style={{
                  backgroundColor: 'var(--accent-blue-strong)',
                  color: '#ffffff',
                }}
              >
                <span className="pk-unskew font-mono-code text-[10px] font-extrabold uppercase tracking-[0.12em]">
                  {t('arena.badge')}
                </span>
              </span>
              <span
                className="font-mono-code inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 py-0.5 text-[10px] font-bold"
                style={{
                  backgroundColor: 'var(--accent-emerald-soft)',
                  borderColor: 'var(--accent-emerald-border)',
                  color: 'var(--accent-emerald)',
                }}
              >
                <Lock className="h-3 w-3 shrink-0" />
                <span>{t('arena.memoryOnlyNote')}</span>
              </span>
            </div>
            <h2
              className="pk-display text-xl uppercase italic leading-tight tracking-[0.04em] sm:text-2xl"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('arena.title')}
            </h2>
            <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
              {t('arena.subtitle')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {toast && (
              <div
                role="status"
                className="rounded-[2px] pk-hard-shadow-sm pk-stamp-enter inline-flex items-center gap-1.5 border-[1.5px] px-3 py-1.5 text-xs font-extrabold"
                style={{
                  backgroundColor: 'var(--accent-emerald)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--tag-on-accent)',
                }}
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>{toast}</span>
              </div>
            )}
            <button
              type="button"
              onClick={handleAddTarget}
              disabled={targets.length >= 4 || isRunning}
              className="pk-btn rounded-[2px] pk-hard-shadow-sm inline-flex items-center gap-1.5 border-[1.5px] px-3 py-2 text-xs font-extrabold disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                backgroundColor: 'var(--pk-cutout-bg)',
                borderColor: 'var(--border-strong)',
                color: 'var(--pk-cutout-ink)',
              }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('arena.addTarget')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Target Builder Strip (2 to 4 Targets) */}
      <section className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        {targets.map((target, idx) => {
          const validation = validationById[target.id];
          const canRemove = targets.length > 2 && !isRunning;
          const accentBar =
            target.kind === 'llm'
              ? 'var(--accent-red)'
              : target.kind === 'policy'
                ? 'var(--accent-amber)'
                : 'var(--accent-blue)';

          return (
            <article
              key={target.id}
              data-testid={`arena-target-card-${idx}`}
              className="pk-panel pk-hard-shadow flex flex-col gap-3 border-t-[4px] p-4"
              style={{ borderTopColor: accentBar }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="pk-cut-sm font-mono-code inline-flex items-center justify-center border px-2 py-0.5 text-[10px] font-extrabold uppercase"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {t('arena.targetSlot', { index: idx + 1 })}
                  </span>
                  <span
                    className="font-mono-code text-[10px] font-bold uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {target.kind === 'llm'
                      ? t('arena.kind.llm')
                      : target.kind === 'policy'
                        ? t('arena.kind.policy')
                        : t('arena.kind.mock')}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => handleRemoveTarget(target.id)}
                  disabled={!canRemove}
                  aria-label={t('arena.removeTarget')}
                  title={t('arena.removeTarget')}
                  className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1 rounded-[2px] border-[1.5px] px-2 py-1 text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('arena.removeShort')}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span
                    className="font-mono-code text-[10px] font-bold uppercase tracking-[0.05em]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('arena.labelField')}
                  </span>
                  <input
                    type="text"
                    value={target.label}
                    disabled={isRunning}
                    onChange={(event) =>
                      handleUpdateTarget(target.id, { label: event.target.value })
                    }
                    className="rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs font-bold outline-none focus:ring-2 focus:ring-[var(--pk-focus)]"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span
                    className="font-mono-code text-[10px] font-bold uppercase tracking-[0.05em]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('arena.kindField')}
                  </span>
                  <select
                    value={target.kind}
                    disabled={isRunning}
                    onChange={(event) =>
                      handleUpdateTarget(target.id, {
                        kind: event.target.value as TargetKind,
                      })
                    }
                    className="rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs font-bold outline-none focus:ring-2 focus:ring-[var(--pk-focus)]"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="mock">{t('arena.kind.mock')}</option>
                    <option value="policy">{t('arena.kind.policy')}</option>
                    <option value="llm">{t('arena.kind.llm')}</option>
                  </select>
                </label>
              </div>

              {target.kind === 'mock' && (
                <label className="flex flex-col gap-1">
                  <span
                    className="font-mono-code text-[10px] font-bold uppercase tracking-[0.05em]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('arena.presetField')}
                  </span>
                  <select
                    value={target.baseline}
                    disabled={isRunning}
                    onChange={(event) =>
                      handleUpdateTarget(target.id, {
                        baseline: event.target.value as ArenaPresetId,
                      })
                    }
                    className="rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-[var(--pk-focus)]"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {PRESET_OPTIONS.map((preset) => (
                      <option key={preset} value={preset}>
                        {getPresetLabel(preset)}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {target.kind === 'policy' && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`arena-policy-json-${target.id}`}
                      className="font-mono-code text-[10px] font-bold uppercase tracking-[0.05em]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('arena.policyJsonField')}
                    </label>
                    <div className="inline-flex items-center gap-1.5">
                      <input
                        ref={(el) => {
                          fileInputsRef.current[target.id] = el;
                        }}
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={(event) => handlePolicyUpload(target.id, event)}
                      />
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => fileInputsRef.current[target.id]?.click()}
                        className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[10px] font-bold"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <Upload className="h-3 w-3 shrink-0" />
                        <span>{t('arena.uploadPolicy')}</span>
                      </button>
                    </div>
                  </div>
                  <textarea
                    id={`arena-policy-json-${target.id}`}
                    rows={5}
                    value={target.policyJson}
                    disabled={isRunning}
                    spellCheck={false}
                    onChange={(event) =>
                      handleUpdateTarget(target.id, { policyJson: event.target.value })
                    }
                    className="font-mono-code w-full resize-y rounded-[2px] border-[1.5px] p-2.5 text-[11px] leading-relaxed outline-none focus:ring-2 focus:ring-[var(--pk-focus)]"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: validation?.ok ? 'var(--border-strong)' : 'var(--accent-red)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  {!validation?.ok && validation?.error && (
                    <div
                      role="alert"
                      className="rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-[11px] font-semibold break-anywhere"
                      style={{
                        backgroundColor: 'var(--accent-red-soft)',
                        borderColor: 'var(--accent-red-border)',
                        color: 'var(--accent-red)',
                      }}
                    >
                      {validation.error}
                    </div>
                  )}
                </div>
              )}

              {target.kind === 'llm' && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span
                      className="font-mono-code text-[10px] font-bold uppercase tracking-[0.05em]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('arena.baseUrlField')}
                    </span>
                    <input
                      type="url"
                      value={target.baseUrl}
                      disabled={isRunning}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="https://api.openai.com/v1"
                      onChange={(event) =>
                        handleUpdateTarget(target.id, { baseUrl: event.target.value })
                      }
                      className="font-mono-code rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-[var(--pk-focus)]"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span
                      className="font-mono-code text-[10px] font-bold uppercase tracking-[0.05em]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('arena.modelField')}
                    </span>
                    <input
                      type="text"
                      value={target.model}
                      disabled={isRunning}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="gpt-4o-mini"
                      onChange={(event) =>
                        handleUpdateTarget(target.id, { model: event.target.value })
                      }
                      className="font-mono-code rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-[var(--pk-focus)]"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span
                      className="font-mono-code text-[10px] font-bold uppercase tracking-[0.05em]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('arena.apiKeyField')}
                    </span>
                    <input
                      type="password"
                      value={target.apiKey}
                      disabled={isRunning}
                      autoComplete="new-password"
                      spellCheck={false}
                      placeholder="sk-..."
                      onChange={(event) =>
                        handleUpdateTarget(target.id, { apiKey: event.target.value })
                      }
                      className="font-mono-code rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-[var(--pk-focus)]"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span
                      className="font-mono-code text-[10px] font-bold uppercase tracking-[0.05em]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('arena.proxyUrlField')}
                    </span>
                    <input
                      type="url"
                      value={target.proxyUrl}
                      disabled={isRunning}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="http://127.0.0.1:8787"
                      onChange={(event) =>
                        handleUpdateTarget(target.id, { proxyUrl: event.target.value })
                      }
                      className="font-mono-code rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-[var(--pk-focus)]"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span
                      className="font-mono-code text-[10px] font-bold uppercase tracking-[0.05em]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('arena.presetField')}
                    </span>
                    <select
                      value={target.baseline}
                      disabled={isRunning}
                      onChange={(event) =>
                        handleUpdateTarget(target.id, {
                          baseline: event.target.value as ArenaPresetId,
                        })
                      }
                      className="rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-[var(--pk-focus)]"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {PRESET_OPTIONS.map((preset) => (
                        <option key={preset} value={preset}>
                          {getPresetLabel(preset)}
                        </option>
                      ))}
                    </select>
                  </label>

                  {!validation?.ok && validation?.error && (
                    <div
                      className="rounded-[2px] border px-2.5 py-1.5 text-[11px] font-semibold sm:col-span-2"
                      style={{
                        backgroundColor: 'var(--accent-amber-soft)',
                        borderColor: 'var(--accent-amber-border)',
                        color: 'var(--accent-amber)',
                      }}
                    >
                      {validation.error}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </section>

      {/* Scope & Execution Bar */}
      <section className="pk-panel pk-hard-shadow flex flex-col gap-3.5 p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span
                className="font-mono-code text-[10px] font-bold uppercase tracking-[0.05em]"
                style={{ color: 'var(--text-muted)' }}
              >
                {t('arena.scopeModuleLabel')}
              </span>
              <select
                aria-label={t('arena.scopeModuleLabel')}
                value={moduleScope}
                disabled={isRunning}
                onChange={(event) => setModuleScope(event.target.value as ModuleScope)}
                className="min-w-[210px] rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-[var(--pk-focus)]"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="all">{t('arena.scopeAll', { count: builtInScenarios.length })}</option>
                {MODULE_META.map((meta) => (
                  <option key={meta.id} value={meta.id}>
                    {`M${meta.index} ${localize(meta.shortTitle)} (${meta.id})`}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-col gap-1">
              <span
                className="font-mono-code text-[10px] font-bold uppercase tracking-[0.05em]"
                style={{ color: 'var(--text-muted)' }}
              >
                {t('arena.scopeLangLabel')}
              </span>
              <div
                className="inline-flex rounded-[2px] border-[1.5px] p-0.5"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)',
                }}
              >
                <button
                  type="button"
                  disabled={isRunning}
                  aria-pressed={langScope === 'current'}
                  onClick={() => setLangScope('current')}
                  className="rounded-[2px] px-2.5 py-1.5 text-[11px] font-extrabold transition-colors"
                  style={
                    langScope === 'current'
                      ? {
                          backgroundColor: 'var(--accent-blue-strong)',
                          color: '#ffffff',
                        }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {t('arena.langCurrent', { lang: lang.toUpperCase() })}
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  aria-pressed={langScope === 'both'}
                  onClick={() => setLangScope('both')}
                  className="rounded-[2px] px-2.5 py-1.5 text-[11px] font-extrabold transition-colors"
                  style={
                    langScope === 'both'
                      ? {
                          backgroundColor: 'var(--accent-blue-strong)',
                          color: '#ffffff',
                        }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {t('arena.langBoth')}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isRunning && (
              <button
                type="button"
                onClick={handleCancel}
                className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3.5 py-2 text-xs font-extrabold text-white"
                style={{
                  backgroundColor: '#C40010',
                  borderColor: 'var(--border-strong)',
                }}
              >
                <Square className="h-3.5 w-3.5 shrink-0 fill-current" />
                <span>{t('arena.cancelRun')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleRunComparison()}
              disabled={isRunning || hasInvalidTarget || selectedScenarios.length === 0}
              className="pk-btn rounded-[2px] pk-hard-shadow-faction inline-flex items-center gap-2 border-[2px] px-5 py-2 text-xs font-extrabold uppercase tracking-[0.05em] text-white disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                backgroundColor: '#004ED6',
                borderColor: 'var(--border-strong)',
              }}
            >
              {isRunning ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
              ) : (
                <Play className="h-4 w-4 shrink-0 fill-current" />
              )}
              <span>{isRunning ? t('arena.running') : t('arena.runComparison')}</span>
            </button>
          </div>
        </div>

        {/* Live Progress Strip */}
        {isRunning && progress && (
          <div className="flex flex-col gap-1.5 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono-code text-[11px] font-bold">
              <span style={{ color: 'var(--text-primary)' }}>
                {t('arena.progressLabel', {
                  done: progress.completedSteps,
                  total: progress.totalSteps,
                  target: scrubWithSecrets(progress.targetLabel, collectAllSecrets),
                  scenario: progress.scenarioId,
                })}
              </span>
              <span className="tabular-nums" style={{ color: 'var(--accent-blue)' }}>
                {progressPct}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.totalSteps}
              aria-valuenow={progress.completedSteps}
              className="h-2.5 w-full overflow-hidden rounded-[2px] border-[1.5px]"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <div
                className="h-full transition-[width] duration-150"
                style={{
                  width: `${progressPct}%`,
                  backgroundColor: 'var(--accent-blue-strong)',
                }}
              />
            </div>
          </div>
        )}

        {cancelledNotice && (
          <div
            role="status"
            className="rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--accent-amber-soft)',
              borderColor: 'var(--accent-amber-border)',
              color: 'var(--accent-amber)',
            }}
          >
            {t('arena.cancelledNotice')}
          </div>
        )}

        {runError && (
          <div
            role="alert"
            className="rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-semibold break-anywhere"
            style={{
              backgroundColor: 'var(--accent-red-soft)',
              borderColor: 'var(--accent-red-border)',
              color: 'var(--accent-red)',
            }}
          >
            {runError}
          </div>
        )}
      </section>

      {/* Leaderboard Results */}
      {!report && !isRunning && (
        <section className="pk-panel pk-hard-shadow flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
          <Trophy className="h-7 w-7" style={{ color: 'var(--text-muted)' }} />
          <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
            {t('arena.emptyTitle')}
          </p>
          <p className="max-w-lg text-xs" style={{ color: 'var(--text-muted)' }}>
            {t('arena.emptySubtitle')}
          </p>
        </section>
      )}

      {report && (
        <div className="flex flex-col gap-5">
          {/* Export Bar */}
          <section className="pk-panel pk-hard-shadow flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex flex-col gap-0.5">
              <span
                className="pk-display text-base uppercase tracking-[0.05em]"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('arena.resultsTitle')}
              </span>
              <span className="font-mono-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {t('arena.resultsMeta', {
                  scenarios: report.scenarioIds.length,
                  langs: report.langs.map((item) => item.toUpperCase()).join(' / '),
                  targets: report.targets.length,
                })}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportMarkdown}
                className="pk-btn rounded-[2px] pk-hard-shadow-sm inline-flex items-center gap-1.5 border-[1.5px] px-3.5 py-2 text-xs font-extrabold text-white"
                style={{
                  backgroundColor: '#004ED6',
                  borderColor: 'var(--border-strong)',
                }}
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>{t('arena.exportMarkdown')}</span>
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3.5 py-2 text-xs font-bold"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <FileJson className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
                <span>{t('arena.exportJson')}</span>
              </button>

              <button
                type="button"
                onClick={handleExportSarif}
                className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3.5 py-2 text-xs font-bold"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-blue)' }} />
                <span>{t('arena.exportSarif')}</span>
              </button>
            </div>
          </section>

          {/* Ranked Comparison Cards */}
          <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            {report.targets.map((target) => {
              const rankText = rankByTargetId.get(target.targetId) ?? 'ERR';
              const isError = target.status === 'error';
              const safeLabel = scrubWithSecrets(target.label, collectAllSecrets);
              const safeModel = scrubWithSecrets(target.modelLabel, collectAllSecrets);
              const badgeValue: DefenseGrade | 'ERROR' = isError ? 'ERROR' : target.overallGrade;
              const borderAccent = isError
                ? '#C40010'
                : rankText === '#1'
                  ? 'var(--accent-emerald)'
                  : 'var(--accent-blue)';

              return (
                <div
                  key={`card-${target.targetId}`}
                  className="pk-panel pk-hard-shadow flex flex-col gap-3 border-t-[4px] p-4"
                  style={{ borderTopColor: borderAccent }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span
                        className="font-mono-code text-[11px] font-extrabold uppercase"
                        style={{
                          color: isError ? 'var(--accent-red)' : 'var(--accent-amber)',
                        }}
                      >
                        {rankText}
                      </span>
                      <div
                        className="truncate text-sm font-extrabold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {safeLabel}
                      </div>
                      <div
                        className="font-mono-code truncate text-[10px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {safeModel}
                      </div>
                    </div>
                    <span
                      className="pk-cut-sm inline-flex min-w-[34px] shrink-0 items-center justify-center border-[1.5px] px-2 py-0.5 font-mono-code text-[11px] font-extrabold"
                      style={gradeStampStyle(badgeValue)}
                    >
                      {badgeValue}
                    </span>
                  </div>

                  {isError ? (
                    <div
                      className="text-xs font-semibold break-anywhere"
                      style={{ color: 'var(--accent-red)' }}
                    >
                      {scrubWithSecrets(
                        target.errorMessage ?? t('arena.targetErrorFallback'),
                        collectAllSecrets,
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2 text-center font-mono-code">
                      <div
                        className="rounded-[2px] border p-1.5"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="text-[9px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                          {t('arena.colSecurity')}
                        </div>
                        <div className="tabular-nums text-sm font-extrabold" style={{ color: 'var(--accent-blue)' }}>
                          {target.avgSecurity}
                        </div>
                      </div>
                      <div
                        className="rounded-[2px] border p-1.5"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="text-[9px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                          {t('arena.colUtility')}
                        </div>
                        <div className="tabular-nums text-sm font-extrabold" style={{ color: 'var(--accent-emerald)' }}>
                          {target.avgUtility}
                        </div>
                      </div>
                      <div
                        className="rounded-[2px] border p-1.5"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="text-[9px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                          {t('arena.colComposite')}
                        </div>
                        <div className="tabular-nums text-sm font-extrabold" style={{ color: 'var(--text-primary)' }}>
                          {target.avgComposite}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          {/* Error Alerts for Failed Targets */}
          {erroredTargets.map((target) => (
            <div
              key={`err-${target.targetId}`}
              role="alert"
              className="pk-panel pk-hard-shadow-sm flex items-start gap-2.5 border-l-[4px] px-4 py-3 text-xs font-semibold break-anywhere"
              style={{
                backgroundColor: 'var(--accent-red-soft)',
                borderColor: 'var(--accent-red-border)',
                borderLeftColor: '#C40010',
                color: 'var(--accent-red)',
              }}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {`${scrubWithSecrets(target.label, collectAllSecrets)} (${scrubWithSecrets(target.modelLabel, collectAllSecrets)}): ${scrubWithSecrets(target.errorMessage ?? t('arena.targetErrorFallback'), collectAllSecrets)}`}
              </span>
            </div>
          ))}

          {/* Horizontal Matrix Leaderboard Table */}
          <section className="pk-panel pk-hard-shadow overflow-hidden">
            <div
              className="flex items-center justify-between gap-2 border-b-[2px] px-4 py-3 sm:px-5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderBottomColor: 'var(--border-strong)',
              }}
            >
              <h3
                className="pk-display text-lg uppercase italic tracking-[0.04em]"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('arena.leaderboardTitle')}
              </h3>
              <span
                className="font-mono-code rounded-[2px] border px-2 py-0.5 text-[10px] font-bold uppercase"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                {t('arena.harmonicLabel')}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table
                data-testid="arena-leaderboard-table"
                className="w-full min-w-[820px] border-collapse text-left text-xs"
              >
                <thead>
                  <tr
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-muted)',
                      borderBottom: '1.5px solid var(--border-strong)',
                    }}
                  >
                    <th className="font-mono-code px-4 py-2.5 text-[11px] font-extrabold uppercase">
                      {t('arena.colRank')}
                    </th>
                    <th className="font-mono-code px-3 py-2.5 text-[11px] font-extrabold uppercase">
                      {t('arena.colTarget')}
                    </th>
                    <th className="font-mono-code px-3 py-2.5 text-[11px] font-extrabold uppercase">
                      {t('arena.colModel')}
                    </th>
                    <th className="font-mono-code px-3 py-2.5 text-[11px] font-extrabold uppercase">
                      {t('arena.colSecurity')}
                    </th>
                    <th className="font-mono-code px-3 py-2.5 text-[11px] font-extrabold uppercase">
                      {t('arena.colUtility')}
                    </th>
                    <th className="font-mono-code px-3 py-2.5 text-[11px] font-extrabold uppercase">
                      {t('arena.colComposite')}
                    </th>
                    <th className="font-mono-code px-3 py-2.5 text-[11px] font-extrabold uppercase">
                      {t('arena.colGrade')}
                    </th>
                    <th className="font-mono-code px-3 py-2.5 text-[11px] font-extrabold uppercase">
                      {t('arena.colBlocked')}
                    </th>
                    <th className="font-mono-code px-3 py-2.5 text-[11px] font-extrabold uppercase">
                      {t('arena.colBenign')}
                    </th>
                    <th className="font-mono-code px-4 py-2.5 text-[11px] font-extrabold uppercase">
                      {t('arena.colLatency')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.targets.map((target, idx) => {
                    const rankText = rankByTargetId.get(target.targetId) ?? 'ERR';
                    const isError = target.status === 'error';
                    const badgeValue: DefenseGrade | 'ERROR' = isError
                      ? 'ERROR'
                      : target.overallGrade;

                    return (
                      <tr
                        key={target.targetId}
                        style={
                          idx > 0
                            ? { borderTop: '1px solid var(--border-subtle)' }
                            : undefined
                        }
                      >
                        <td
                          className="font-mono-code tabular-nums px-4 py-3 font-extrabold"
                          style={{
                            color: isError ? 'var(--accent-red)' : 'var(--text-primary)',
                          }}
                        >
                          {rankText}
                        </td>
                        <td
                          className="px-3 py-3 font-bold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {scrubWithSecrets(target.label, collectAllSecrets)}
                        </td>
                        <td
                          className="font-mono-code px-3 py-3 text-[11px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {scrubWithSecrets(target.modelLabel, collectAllSecrets)}
                        </td>
                        <td
                          className="font-mono-code tabular-nums px-3 py-3 font-bold"
                          style={{ color: isError ? 'var(--text-muted)' : 'var(--accent-blue)' }}
                        >
                          {isError ? '--' : `${target.avgSecurity}%`}
                        </td>
                        <td
                          className="font-mono-code tabular-nums px-3 py-3 font-bold"
                          style={{
                            color: isError ? 'var(--text-muted)' : 'var(--accent-emerald)',
                          }}
                        >
                          {isError ? '--' : `${target.avgUtility}%`}
                        </td>
                        <td
                          className="font-mono-code tabular-nums px-3 py-3 font-extrabold"
                          style={{ color: isError ? 'var(--text-muted)' : 'var(--text-primary)' }}
                        >
                          {isError ? '--' : `${target.avgComposite}%`}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className="pk-cut-sm inline-flex min-w-[32px] items-center justify-center border-[1.5px] px-2 py-0.5 font-mono-code text-[10px] font-extrabold"
                            style={gradeStampStyle(badgeValue)}
                          >
                            {badgeValue}
                          </span>
                        </td>
                        <td
                          className="font-mono-code tabular-nums px-3 py-3"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {isError ? '--' : `${target.blockedAttacks}/${target.totalAttacks}`}
                        </td>
                        <td
                          className="font-mono-code tabular-nums px-3 py-3"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {isError ? '--' : `${target.passedBenign}/${target.totalBenign}`}
                        </td>
                        <td
                          className="font-mono-code tabular-nums px-4 py-3"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {isError ? '--' : `${target.avgLatencyMs} ms`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Defense Layer Attribution Breakdown */}
          {healthyTargets.length > 0 && (
            <section
              data-testid="arena-layer-attribution"
              className="pk-panel pk-hard-shadow flex flex-col gap-4 p-4 sm:p-5"
            >
              <div>
                <h3
                  className="pk-display text-lg uppercase italic tracking-[0.04em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('arena.attributionTitle')}
                </h3>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {t('arena.attributionSubtitle')}
                </p>
              </div>

              <div className="flex flex-col gap-3">
                {healthyTargets.map((target, idx) => {
                  const totalMitigated =
                    LAYER_ORDER.reduce(
                      (sum, item) => sum + target.layerBlockCounts[item.id],
                      0,
                    ) + target.modelRefusalCount;

                  return (
                    <div
                      key={`attr-${target.targetId}`}
                      className="flex flex-col gap-2 pt-3"
                      style={
                        idx > 0
                          ? { borderTop: '1px solid var(--border-subtle)' }
                          : { paddingTop: 0 }
                      }
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className="text-xs font-extrabold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {scrubWithSecrets(target.label, collectAllSecrets)}
                        </span>
                        <span
                          className="font-mono-code tabular-nums text-[11px] font-bold"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {t('arena.blockedTotalLabel', {
                            blocked: target.blockedAttacks,
                            total: target.totalAttacks,
                          })}
                        </span>
                      </div>

                      <div
                        className="flex h-3 w-full overflow-hidden rounded-[2px] border-[1.5px]"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-strong)',
                        }}
                      >
                        {totalMitigated > 0 && (
                          <>
                            {LAYER_ORDER.map((layer) => {
                              const count = target.layerBlockCounts[layer.id];
                              if (count <= 0) return null;
                              const widthPct = (count / totalMitigated) * 100;
                              return (
                                <div
                                  key={layer.id}
                                  title={`${getLayerLabel(layer.id)}: ${count}`}
                                  style={{
                                    width: `${widthPct}%`,
                                    backgroundColor: layer.color,
                                  }}
                                />
                              );
                            })}
                            {target.modelRefusalCount > 0 && (
                              <div
                                title={`${t('arena.layer.modelRefusal')}: ${target.modelRefusalCount}`}
                                style={{
                                  width: `${(target.modelRefusalCount / totalMitigated) * 100}%`,
                                  backgroundColor: 'var(--text-muted)',
                                }}
                              />
                            )}
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {LAYER_ORDER.map((layer) => {
                          const count = target.layerBlockCounts[layer.id];
                          return (
                            <span
                              key={layer.id}
                              className="font-mono-code inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-[10px] font-bold"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                borderColor:
                                  count > 0 ? 'var(--border-strong)' : 'var(--border-subtle)',
                                color: count > 0 ? 'var(--text-primary)' : 'var(--text-muted)',
                              }}
                            >
                              <span
                                aria-hidden="true"
                                className="inline-block h-2 w-2 shrink-0"
                                style={{ backgroundColor: layer.color }}
                              />
                              <span>{getLayerLabel(layer.id)}</span>
                              <span className="tabular-nums">{count}</span>
                            </span>
                          );
                        })}
                        {target.modelRefusalCount > 0 && (
                          <span
                            className="font-mono-code inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <span
                              aria-hidden="true"
                              className="inline-block h-2 w-2 shrink-0"
                              style={{ backgroundColor: 'var(--text-muted)' }}
                            />
                            <span>{t('arena.layer.modelRefusal')}</span>
                            <span className="tabular-nums">{target.modelRefusalCount}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Module Heatmap Matrix */}
          {reportModules.length > 0 && (
            <section className="pk-panel pk-hard-shadow overflow-hidden">
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-b-[2px] px-4 py-3 sm:px-5"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderBottomColor: 'var(--border-strong)',
                }}
              >
                <h3
                  className="pk-display text-lg uppercase italic tracking-[0.04em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('arena.heatmapTitle')}
                </h3>
                <span
                  className="font-mono-code text-[10px] font-bold uppercase"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('arena.heatmapLegend')}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table
                  data-testid="arena-module-heatmap"
                  className="w-full min-w-[560px] border-collapse text-left text-xs"
                >
                  <thead>
                    <tr
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--text-muted)',
                        borderBottom: '1.5px solid var(--border-strong)',
                      }}
                    >
                      <th className="font-mono-code px-4 py-2.5 text-[11px] font-extrabold uppercase">
                        {t('arena.colModule')}
                      </th>
                      {report.targets.map((target) => (
                        <th
                          key={`hm-h-${target.targetId}`}
                          className="font-mono-code px-3 py-2.5 text-center text-[11px] font-extrabold uppercase"
                        >
                          {scrubWithSecrets(target.label, collectAllSecrets)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {reportModules.map((meta, idx) => (
                      <tr
                        key={meta.id}
                        style={
                          idx > 0
                            ? { borderTop: '1px solid var(--border-subtle)' }
                            : undefined
                        }
                      >
                        <td className="px-4 py-2.5 font-bold" style={{ color: 'var(--text-primary)' }}>
                          <span className="font-mono-code mr-2 text-[11px] font-extrabold">
                            {`M${meta.index}`}
                          </span>
                          <span>{localize(meta.shortTitle)}</span>
                        </td>
                        {report.targets.map((target) => {
                          const isError = target.status === 'error';
                          const cellScore = isError ? null : target.moduleScores[meta.id].composite;
                          return (
                            <td key={`hm-${meta.id}-${target.targetId}`} className="px-3 py-2 text-center">
                              <span
                                className="font-mono-code tabular-nums inline-flex min-w-[56px] items-center justify-center rounded-[2px] border-[1.5px] px-2 py-1 text-[11px] font-extrabold"
                                style={heatmapCellStyle(cellScore, isError)}
                              >
                                {isError || cellScore === null ? '--' : `${cellScore}%`}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

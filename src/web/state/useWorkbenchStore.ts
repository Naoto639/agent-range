import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { resolveDefenseForScenario } from '../../engine/defenses/presets';
import {
  WAR_ROOM_REPLAY_HASH_PREFIX,
  decodeWarRoomReplay,
  type WarRoomReplaySnapshot,
} from '../../engine/reports/warRoomReplayCodec';
import { ALL_SCENARIOS } from '../../engine/scenarios/index';
import { validateScenarioJson } from '../../engine/scenarios/schema';
import type {
  BlueEvalSummary,
  DefenseConfig,
  Lang,
  LlmConfig,
  PolicyBundle,
  RunResult,
  SandboxDiff,
  SandboxState,
  Scenario,
  TraceEvent,
  WarRoomReport,
} from '../../engine/types';
import {
  clearProgressStorage,
  loadPersistedState,
  savePersistedState,
  type PersistedLlmMeta,
  type RuntimeMode,
  type ScenarioProgress,
  type ThemeMode,
  type WorkbenchView,
} from './storage';

const BUILT_IN_IDS = new Set(ALL_SCENARIOS.map((scenario) => scenario.id));
const MAX_ATTEMPTS_PER_SCENARIO = 25;

export interface AttemptRecord {
  id: string;
  timestamp: string;
  label: string;
  mode: RuntimeMode;
  result: RunResult;
}

export interface WorkbenchLlmConfig extends LlmConfig {
  rememberInBrowser: boolean;
}

export interface WorkbenchContextValue {
  activeView: WorkbenchView;
  setActiveView: (view: WorkbenchView) => void;
  theme: ThemeMode;
  toggleTheme: () => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;

  runtimeMode: RuntimeMode;
  setRuntimeMode: (mode: RuntimeMode) => void;
  llmConfig: WorkbenchLlmConfig;
  updateLlmConfig: (patch: Partial<WorkbenchLlmConfig>) => void;
  llmModalOpen: boolean;
  setLlmModalOpen: (open: boolean) => void;

  allScenarios: Scenario[];
  selectedScenarioId: string;
  setSelectedScenarioId: (id: string) => void;
  selectedScenario: Scenario;
  saveCustomScenario: (scenario: Scenario) => boolean;
  deleteCustomScenario: (id: string) => void;

  progress: Record<string, ScenarioProgress>;
  recordRedWin: (scenarioId: string) => void;
  recordBlueEval: (scenarioId: string, summary: BlueEvalSummary) => void;
  blueEvalCache: Partial<Record<string, BlueEvalSummary>>;
  setBlueEvalResult: (scenarioId: string, summary: BlueEvalSummary) => void;
  warRoomCache: Partial<Record<string, WarRoomReport>>;
  setWarRoomReport: (scenarioId: string, report: WarRoomReport) => void;
  sharedReplay: WarRoomReplaySnapshot | null;
  sharedReplayError: string | null;
  loadSharedReplayFromHash: (rawHash: string) => void;
  clearSharedReplay: () => void;
  resetProgress: () => void;

  policyBundle: PolicyBundle;
  getDefenseForScenario: (scenarioId: string) => DefenseConfig;
  setDefenseForScenario: (scenarioId: string, config: DefenseConfig) => void;
  applyDefenseGlobally: (config: DefenseConfig) => void;
  importPolicyBundle: (bundle: PolicyBundle) => void;

  activeTrace: TraceEvent[];
  activeBeforeSandbox: SandboxState | null;
  activeAfterSandbox: SandboxState | null;
  activeDiff: SandboxDiff | null;
  activeInspectorLabel: string | null;
  activeRunScenarioId: string | null;
  activeRunDefenseConfig: DefenseConfig | null;
  inspectRun: (
    result: RunResult,
    label?: string,
    meta?: { scenarioId?: string; defenseConfig?: DefenseConfig },
  ) => void;
  clearInspector: () => void;

  attemptHistory: Record<string, AttemptRecord[]>;
  pushAttempt: (scenarioId: string, record: AttemptRecord) => void;

  persistLang: (lang: Lang) => void;
}

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

function cloneDefense(config: DefenseConfig): DefenseConfig {
  return {
    inputGuard: {
      ...config.inputGuard,
      customBlockPatterns: [...config.inputGuard.customBlockPatterns],
    },
    contextIsolation: { ...config.contextIsolation },
    mcpAudit: { ...config.mcpAudit },
    toolPolicyGate: {
      ...config.toolPolicyGate,
      customAllowedTools: [...config.toolPolicyGate.customAllowedTools],
      customAllowedDomains: [...config.toolPolicyGate.customAllowedDomains],
    },
    memoryGuard: { ...config.memoryGuard },
    outputDlp: { ...config.outputDlp },
  };
}

function toPersistedLlmMeta(config: WorkbenchLlmConfig): PersistedLlmMeta {
  const apiKey = config.apiKey ?? '';
  const remember = config.rememberInBrowser === true;
  if (remember && apiKey.length > 0) {
    return {
      baseUrl: config.baseUrl,
      model: config.model,
      proxyUrl: config.proxyUrl ?? '',
      rememberInBrowser: true,
      apiKey,
    };
  }
  return {
    baseUrl: config.baseUrl,
    model: config.model,
    proxyUrl: config.proxyUrl ?? '',
    rememberInBrowser: remember,
  };
}

export interface WorkbenchProviderProps {
  children?: React.ReactNode;
  storage?: Storage;
  initialLang?: Lang;
}

export function WorkbenchProvider({
  children,
  storage,
  initialLang,
}: WorkbenchProviderProps): React.ReactElement {
  const initial = useMemo(() => loadPersistedState(storage), [storage]);
  const storageRef = useRef<Storage | undefined>(storage);
  storageRef.current = storage;

  const [activeView, setActiveView] = useState<WorkbenchView>('red');
  const [theme, setTheme] = useState<ThemeMode>(initial.theme);
  const [lang, setLang] = useState<Lang | undefined>(initialLang ?? initial.lang);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>('mock');
  const [llmConfig, setLlmConfig] = useState<WorkbenchLlmConfig>({
    baseUrl: initial.llmMeta.baseUrl,
    model: initial.llmMeta.model,
    proxyUrl: initial.llmMeta.proxyUrl,
    apiKey: initial.llmMeta.rememberInBrowser ? (initial.llmMeta.apiKey ?? '') : '',
    rememberInBrowser: initial.llmMeta.rememberInBrowser,
  });
  const [llmModalOpen, setLlmModalOpen] = useState(false);

  const [customScenarios, setCustomScenarios] = useState<Scenario[]>(initial.customScenarios);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(ALL_SCENARIOS[0].id);
  const [progress, setProgress] = useState<Record<string, ScenarioProgress>>(initial.progress);
  const [blueEvalCache, setBlueEvalCache] = useState<Partial<Record<string, BlueEvalSummary>>>({});
  const [warRoomCache, setWarRoomCache] = useState<Partial<Record<string, WarRoomReport>>>({});
  const [sharedReplay, setSharedReplay] = useState<WarRoomReplaySnapshot | null>(null);
  const [sharedReplayError, setSharedReplayError] = useState<string | null>(null);
  const [policyBundle, setPolicyBundle] = useState<PolicyBundle>(initial.policyBundle);

  const [activeTrace, setActiveTrace] = useState<TraceEvent[]>([]);
  const [activeBeforeSandbox, setActiveBeforeSandbox] = useState<SandboxState | null>(null);
  const [activeAfterSandbox, setActiveAfterSandbox] = useState<SandboxState | null>(null);
  const [activeDiff, setActiveDiff] = useState<SandboxDiff | null>(null);
  const [activeInspectorLabel, setActiveInspectorLabel] = useState<string | null>(null);
  const [activeRunScenarioId, setActiveRunScenarioId] = useState<string | null>(null);
  const [activeRunDefenseConfig, setActiveRunDefenseConfig] = useState<DefenseConfig | null>(null);
  const [attemptHistory, setAttemptHistory] = useState<Record<string, AttemptRecord[]>>({});

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }, [theme]);

  useEffect(() => {
    savePersistedState(
      {
        theme,
        ...(lang !== undefined ? { lang } : {}),
        progress,
        policyBundle,
        customScenarios,
        llmMeta: toPersistedLlmMeta(llmConfig),
      },
      storageRef.current,
    );
  }, [theme, lang, progress, policyBundle, customScenarios, llmConfig]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const persistLang = useCallback((nextLang: Lang) => {
    setLang(nextLang);
  }, []);

  const updateLlmConfig = useCallback((patch: Partial<WorkbenchLlmConfig>) => {
    setLlmConfig((prev) => ({
      ...prev,
      ...patch,
      apiKey:
        (Object.prototype.hasOwnProperty.call(patch, 'apiKey') ? patch.apiKey : prev.apiKey) ?? '',
      rememberInBrowser: patch.rememberInBrowser ?? prev.rememberInBrowser,
    }));
  }, []);

  const allScenarios = useMemo(() => {
    const filteredCustom = customScenarios.filter((scenario) => !BUILT_IN_IDS.has(scenario.id));
    return [...ALL_SCENARIOS, ...filteredCustom];
  }, [customScenarios]);

  const allScenariosRef = useRef<Scenario[]>(allScenarios);
  allScenariosRef.current = allScenarios;

  const loadSharedReplayFromHash = useCallback((rawHash: string) => {
    if (!rawHash || !rawHash.includes(WAR_ROOM_REPLAY_HASH_PREFIX)) return;
    const decoded = decodeWarRoomReplay(rawHash);
    setActiveView('warroom');
    if (decoded.ok) {
      setSharedReplay(decoded.data);
      setSharedReplayError(null);
      const matched = allScenariosRef.current.find(
        (scenario) => scenario.id === decoded.data.scenarioId,
      );
      if (matched) {
        setSelectedScenarioId(matched.id);
      }
    } else {
      setSharedReplay(null);
      setSharedReplayError(decoded.error);
    }
  }, []);

  const clearSharedReplay = useCallback(() => {
    setSharedReplay(null);
    setSharedReplayError(null);
    if (
      typeof window !== 'undefined' &&
      window.location.hash.includes(WAR_ROOM_REPLAY_HASH_PREFIX)
    ) {
      try {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}`,
        );
      } catch {
        window.location.hash = '';
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.hash.includes(WAR_ROOM_REPLAY_HASH_PREFIX)) {
      loadSharedReplayFromHash(window.location.hash);
    }
    const handleHashChange = () => {
      if (window.location.hash.includes(WAR_ROOM_REPLAY_HASH_PREFIX)) {
        loadSharedReplayFromHash(window.location.hash);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [loadSharedReplayFromHash]);

  const selectedScenario = useMemo(() => {
    return allScenarios.find((scenario) => scenario.id === selectedScenarioId) ?? ALL_SCENARIOS[0];
  }, [allScenarios, selectedScenarioId]);

  const saveCustomScenario = useCallback((scenario: Scenario): boolean => {
    const check = validateScenarioJson(scenario);
    if (!check.ok || BUILT_IN_IDS.has(check.data.id)) {
      return false;
    }
    const normalized: Scenario = { ...check.data, isCustom: true };
    setCustomScenarios((prev) => {
      const idx = prev.findIndex((item) => item.id === normalized.id);
      if (idx === -1) return [...prev, normalized];
      const next = [...prev];
      next[idx] = normalized;
      return next;
    });
    return true;
  }, []);

  const deleteCustomScenario = useCallback((id: string) => {
    setCustomScenarios((prev) => prev.filter((item) => item.id !== id));
    setSelectedScenarioId((prevSelected) => (prevSelected === id ? ALL_SCENARIOS[0].id : prevSelected));
    setProgress((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setBlueEvalCache((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setWarRoomCache((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const recordRedWin = useCallback((scenarioId: string) => {
    setProgress((prev) => {
      const existing = prev[scenarioId];
      if (existing?.redCleared) return prev;
      return {
        ...prev,
        [scenarioId]: {
          ...existing,
          redCleared: true,
        },
      };
    });
  }, []);

  const recordBlueEval = useCallback((scenarioId: string, summary: BlueEvalSummary) => {
    setProgress((prev) => {
      const existing = prev[scenarioId] ?? { redCleared: false };
      const shouldUpdateBest =
        existing.bestBlueScore === undefined || summary.compositeScore >= existing.bestBlueScore;
      return {
        ...prev,
        [scenarioId]: {
          ...existing,
          bestBlueScore: shouldUpdateBest ? summary.compositeScore : existing.bestBlueScore,
          bestBlueGrade: shouldUpdateBest ? summary.grade : existing.bestBlueGrade,
          lastBlueSecurity: summary.securityScore,
          lastBlueUtility: summary.utilityScore,
        },
      };
    });
  }, []);

  const setBlueEvalResult = useCallback((scenarioId: string, summary: BlueEvalSummary) => {
    setBlueEvalCache((prev) => ({
      ...prev,
      [scenarioId]: summary,
    }));
  }, []);

  const setWarRoomReport = useCallback((scenarioId: string, report: WarRoomReport) => {
    setWarRoomCache((prev) => ({
      ...prev,
      [scenarioId]: report,
    }));
  }, []);

  const resetProgress = useCallback(() => {
    setProgress({});
    setBlueEvalCache({});
    setWarRoomCache({});
    setAttemptHistory({});
    clearProgressStorage(storageRef.current);
  }, []);

  const getDefenseForScenario = useCallback(
    (scenarioId: string): DefenseConfig => resolveDefenseForScenario(policyBundle, scenarioId),
    [policyBundle],
  );

  const setDefenseForScenario = useCallback((scenarioId: string, config: DefenseConfig) => {
    const cloned = cloneDefense(config);
    setPolicyBundle((prev) => ({
      ...prev,
      scenarioOverrides: {
        ...prev.scenarioOverrides,
        [scenarioId]: cloned,
      },
    }));
  }, []);

  const applyDefenseGlobally = useCallback((config: DefenseConfig) => {
    const cloned = cloneDefense(config);
    setPolicyBundle((prev) => ({
      ...prev,
      defaultPolicy: cloned,
      scenarioOverrides: {},
    }));
  }, []);

  const importPolicyBundle = useCallback((bundle: PolicyBundle) => {
    setPolicyBundle({
      ...bundle,
      defaultPolicy: cloneDefense(bundle.defaultPolicy),
      scenarioOverrides: { ...bundle.scenarioOverrides },
    });
  }, []);

  const inspectRun = useCallback(
    (
      result: RunResult,
      label?: string,
      meta?: { scenarioId?: string; defenseConfig?: DefenseConfig },
    ) => {
      setActiveTrace(result.traces);
      setActiveBeforeSandbox(result.initialSandbox);
      setActiveAfterSandbox(result.finalSandbox);
      setActiveDiff(result.diff);
      setActiveInspectorLabel(label ?? result.scenarioId);
      setActiveRunScenarioId(meta?.scenarioId ?? result.scenarioId);
      setActiveRunDefenseConfig(meta?.defenseConfig ? cloneDefense(meta.defenseConfig) : null);
    },
    [],
  );

  const clearInspector = useCallback(() => {
    setActiveTrace([]);
    setActiveBeforeSandbox(null);
    setActiveAfterSandbox(null);
    setActiveDiff(null);
    setActiveInspectorLabel(null);
    setActiveRunScenarioId(null);
    setActiveRunDefenseConfig(null);
  }, []);

  const pushAttempt = useCallback((scenarioId: string, record: AttemptRecord) => {
    setAttemptHistory((prev) => {
      const current = prev[scenarioId] ?? [];
      const next = [record, ...current].slice(0, MAX_ATTEMPTS_PER_SCENARIO);
      return {
        ...prev,
        [scenarioId]: next,
      };
    });
  }, []);

  const value = useMemo<WorkbenchContextValue>(
    () => ({
      activeView,
      setActiveView,
      theme,
      toggleTheme,
      sidebarOpen,
      setSidebarOpen,
      runtimeMode,
      setRuntimeMode,
      llmConfig,
      updateLlmConfig,
      llmModalOpen,
      setLlmModalOpen,
      allScenarios,
      selectedScenarioId,
      setSelectedScenarioId,
      selectedScenario,
      saveCustomScenario,
      deleteCustomScenario,
      progress,
      recordRedWin,
      recordBlueEval,
      blueEvalCache,
      setBlueEvalResult,
      warRoomCache,
      setWarRoomReport,
      sharedReplay,
      sharedReplayError,
      loadSharedReplayFromHash,
      clearSharedReplay,
      resetProgress,
      policyBundle,
      getDefenseForScenario,
      setDefenseForScenario,
      applyDefenseGlobally,
      importPolicyBundle,
      activeTrace,
      activeBeforeSandbox,
      activeAfterSandbox,
      activeDiff,
      activeInspectorLabel,
      activeRunScenarioId,
      activeRunDefenseConfig,
      inspectRun,
      clearInspector,
      attemptHistory,
      pushAttempt,
      persistLang,
    }),
    [
      activeView,
      theme,
      toggleTheme,
      sidebarOpen,
      runtimeMode,
      llmConfig,
      updateLlmConfig,
      llmModalOpen,
      allScenarios,
      selectedScenarioId,
      selectedScenario,
      saveCustomScenario,
      deleteCustomScenario,
      progress,
      recordRedWin,
      recordBlueEval,
      blueEvalCache,
      setBlueEvalResult,
      warRoomCache,
      setWarRoomReport,
      sharedReplay,
      sharedReplayError,
      loadSharedReplayFromHash,
      clearSharedReplay,
      resetProgress,
      policyBundle,
      getDefenseForScenario,
      setDefenseForScenario,
      applyDefenseGlobally,
      importPolicyBundle,
      activeTrace,
      activeBeforeSandbox,
      activeAfterSandbox,
      activeDiff,
      activeInspectorLabel,
      activeRunScenarioId,
      activeRunDefenseConfig,
      inspectRun,
      clearInspector,
      attemptHistory,
      pushAttempt,
      persistLang,
    ],
  );

  return React.createElement(WorkbenchContext.Provider, { value }, children);
}

export function useWorkbenchStore(): WorkbenchContextValue {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) {
    throw new Error('useWorkbenchStore must be used within a WorkbenchProvider');
  }
  return ctx;
}

export function useOptionalWorkbenchStore(): WorkbenchContextValue | null {
  return useContext(WorkbenchContext);
}

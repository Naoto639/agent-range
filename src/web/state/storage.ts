import { createDefaultDefenseConfig } from '../../engine/defenses/presets';
import { PolicyBundleSchema, validateScenarioJson } from '../../engine/scenarios/schema';
import type { DefenseGrade, Lang, PolicyBundle, Scenario } from '../../engine/types';

export type WorkbenchView = 'red' | 'blue' | 'warroom' | 'overview' | 'custom';
export type ThemeMode = 'dark' | 'light';
export type RuntimeMode = 'mock' | 'llm';

export interface ScenarioProgress {
  redCleared: boolean;
  bestBlueScore?: number;
  bestBlueGrade?: DefenseGrade;
  lastBlueSecurity?: number;
  lastBlueUtility?: number;
}

export interface PersistedLlmMeta {
  baseUrl: string;
  model: string;
  proxyUrl: string;
  rememberInBrowser: boolean;
  apiKey?: string;
}

export interface PersistedState {
  theme: ThemeMode;
  lang?: Lang;
  progress: Record<string, ScenarioProgress>;
  policyBundle: PolicyBundle;
  customScenarios: Scenario[];
  llmMeta: PersistedLlmMeta;
}

export const STORAGE_KEYS = {
  state: 'agent-range:state:v1',
  llmMeta: 'agent-range:llm-meta:v1',
} as const;

const VALID_GRADES = new Set<DefenseGrade>(['S', 'A', 'B', 'C', 'D', 'F']);

export function createDefaultPolicyBundle(): PolicyBundle {
  return {
    version: 1,
    name: 'default',
    defaultPolicy: createDefaultDefenseConfig(),
    scenarioOverrides: {},
  };
}

export function createDefaultLlmMeta(): PersistedLlmMeta {
  return {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    proxyUrl: '',
    rememberInBrowser: false,
  };
}

export function createDefaultPersistedState(): PersistedState {
  return {
    theme: 'dark',
    progress: {},
    policyBundle: createDefaultPolicyBundle(),
    customScenarios: [],
    llmMeta: createDefaultLlmMeta(),
  };
}

function getDefaultStorage(): Storage | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeParseJson(raw: string | null): unknown {
  if (raw === null || raw.trim().length === 0) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function isValidScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}

function sanitizeProgressMap(raw: unknown): Record<string, ScenarioProgress> {
  if (!isPlainObject(raw)) return {};
  const clean: Record<string, ScenarioProgress> = {};
  for (const [scenarioId, entry] of Object.entries(raw)) {
    if (!scenarioId || !isPlainObject(entry)) continue;
    if (typeof entry.redCleared !== 'boolean') continue;

    const item: ScenarioProgress = { redCleared: entry.redCleared };
    if (isValidScore(entry.bestBlueScore)) {
      item.bestBlueScore = entry.bestBlueScore;
    }
    if (typeof entry.bestBlueGrade === 'string' && VALID_GRADES.has(entry.bestBlueGrade as DefenseGrade)) {
      item.bestBlueGrade = entry.bestBlueGrade as DefenseGrade;
    }
    if (isValidScore(entry.lastBlueSecurity)) {
      item.lastBlueSecurity = entry.lastBlueSecurity;
    }
    if (isValidScore(entry.lastBlueUtility)) {
      item.lastBlueUtility = entry.lastBlueUtility;
    }
    clean[scenarioId] = item;
  }
  return clean;
}

function sanitizeCustomScenarios(raw: unknown): Scenario[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const valid: Scenario[] = [];
  for (const item of raw) {
    const result = validateScenarioJson(item);
    if (!result.ok) continue;
    if (seenIds.has(result.data.id)) continue;
    seenIds.add(result.data.id);
    valid.push({ ...result.data, isCustom: true });
  }
  return valid;
}

function sanitizeLlmMeta(raw: unknown): PersistedLlmMeta {
  const defaults = createDefaultLlmMeta();
  if (!isPlainObject(raw)) return defaults;

  const baseUrl =
    typeof raw.baseUrl === 'string' && raw.baseUrl.trim().length > 0
      ? raw.baseUrl.trim()
      : defaults.baseUrl;
  const model =
    typeof raw.model === 'string' && raw.model.trim().length > 0
      ? raw.model.trim()
      : defaults.model;
  const proxyUrl = typeof raw.proxyUrl === 'string' ? raw.proxyUrl.trim() : '';
  const rememberInBrowser = raw.rememberInBrowser === true;

  if (rememberInBrowser && typeof raw.apiKey === 'string' && raw.apiKey.length > 0) {
    return { baseUrl, model, proxyUrl, rememberInBrowser: true, apiKey: raw.apiKey };
  }

  return { baseUrl, model, proxyUrl, rememberInBrowser: false };
}

function readRawItem(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeRawItem(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore quota or storage restriction failures cleanly
  }
}

export function loadPersistedState(storage?: Storage): PersistedState {
  const target = storage ?? getDefaultStorage();
  const defaults = createDefaultPersistedState();
  if (!target) return defaults;

  const rawState = safeParseJson(readRawItem(target, STORAGE_KEYS.state));
  const rawLlm = safeParseJson(readRawItem(target, STORAGE_KEYS.llmMeta));

  let theme: ThemeMode = defaults.theme;
  let lang: Lang | undefined;
  let progress: Record<string, ScenarioProgress> = {};
  let policyBundle: PolicyBundle = defaults.policyBundle;
  let customScenarios: Scenario[] = [];
  let embeddedLlm: unknown;

  if (isPlainObject(rawState)) {
    if (rawState.theme === 'dark' || rawState.theme === 'light') {
      theme = rawState.theme;
    }
    if (rawState.lang === 'zh' || rawState.lang === 'en') {
      lang = rawState.lang;
    }
    progress = sanitizeProgressMap(rawState.progress);

    const parsedBundle = PolicyBundleSchema.safeParse(rawState.policyBundle);
    if (parsedBundle.success) {
      policyBundle = parsedBundle.data;
    }

    customScenarios = sanitizeCustomScenarios(rawState.customScenarios);
    embeddedLlm = rawState.llmMeta;
  }

  const llmMeta = sanitizeLlmMeta(rawLlm !== undefined ? rawLlm : embeddedLlm);

  return {
    theme,
    ...(lang !== undefined ? { lang } : {}),
    progress,
    policyBundle,
    customScenarios,
    llmMeta,
  };
}

export function saveLlmMeta(meta: PersistedLlmMeta, storage?: Storage): void {
  const target = storage ?? getDefaultStorage();
  if (!target) return;

  const sanitized = sanitizeLlmMeta(meta);
  writeRawItem(target, STORAGE_KEYS.llmMeta, JSON.stringify(sanitized));
}

export function savePersistedState(state: PersistedState, storage?: Storage): void {
  const target = storage ?? getDefaultStorage();
  if (!target) return;

  const sanitizedBundle = PolicyBundleSchema.safeParse(state.policyBundle);
  const statePayload = {
    theme: state.theme === 'light' ? 'light' : 'dark',
    ...(state.lang === 'zh' || state.lang === 'en' ? { lang: state.lang } : {}),
    progress: sanitizeProgressMap(state.progress),
    policyBundle: sanitizedBundle.success ? sanitizedBundle.data : createDefaultPolicyBundle(),
    customScenarios: sanitizeCustomScenarios(state.customScenarios),
  };

  writeRawItem(target, STORAGE_KEYS.state, JSON.stringify(statePayload));
  saveLlmMeta(state.llmMeta, target);
}

export function clearProgressStorage(storage?: Storage): void {
  const target = storage ?? getDefaultStorage();
  if (!target) return;

  const current = loadPersistedState(target);
  savePersistedState(
    {
      ...current,
      progress: {},
    },
    target,
  );
}

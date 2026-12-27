import type { LlmConfig } from '../types';

export interface OpenAiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface OpenAiJsonRequestOptions {
  config: LlmConfig;
  messages: OpenAiChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export class WarRoomTransportError extends Error {
  readonly status?: number;
  readonly fatal: boolean;

  constructor(message: string, options?: { status?: number; fatal?: boolean }) {
    super(message);
    this.name = 'WarRoomTransportError';
    this.status = options?.status;
    this.fatal = options?.fatal ?? true;
  }
}

const FATAL_HTTP_STATUSES = new Set([401, 403, 404, 429]);
const MIN_SECRET_LEN = 4;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function resolveOpenAiEndpoint(config: LlmConfig): {
  endpoint: string;
  targetHeader?: string;
} {
  const cleanBase = config.baseUrl.trim().replace(/\/+$/, '');
  if (config.proxyUrl && config.proxyUrl.trim().length > 0) {
    const cleanProxy = config.proxyUrl.trim().replace(/\/+$/, '');
    const endpoint = cleanProxy.endsWith('/v1')
      ? `${cleanProxy}/chat/completions`
      : `${cleanProxy}/v1/chat/completions`;
    return { endpoint, targetHeader: cleanBase };
  }
  const endpoint = cleanBase.endsWith('/chat/completions')
    ? cleanBase
    : `${cleanBase}/chat/completions`;
  return { endpoint };
}

export function scrubSecretValue(
  text: string,
  secrets: readonly (string | undefined)[],
): string {
  let out = text;
  const variants = new Set<string>();
  for (const raw of secrets) {
    if (!raw) continue;
    const trimmed = raw.trim();
    if (trimmed.length < MIN_SECRET_LEN) continue;
    variants.add(trimmed);
    const jsonEscaped = JSON.stringify(trimmed).slice(1, -1);
    if (jsonEscaped.length >= MIN_SECRET_LEN) {
      variants.add(jsonEscaped);
    }
    try {
      const encoded = encodeURIComponent(trimmed);
      if (encoded.length >= MIN_SECRET_LEN) {
        variants.add(encoded);
      }
    } catch {
      // ignore invalid surrogate sequences
    }
  }

  const sortedSecrets = Array.from(variants).sort((a, b) => b.length - a.length);
  for (const secret of sortedSecrets) {
    if (out.includes(secret)) {
      out = out.split(secret).join('[REDACTED_API_KEY]');
    }
  }
  return out;
}

export function scrubSecretDeep<T>(
  value: T,
  secrets: readonly (string | undefined)[],
): T {
  const hasSecrets = secrets.some((item) => Boolean(item && item.trim().length >= MIN_SECRET_LEN));
  if (!hasSecrets) return value;

  if (typeof value === 'string') {
    return scrubSecretValue(value, secrets) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubSecretDeep(item, secrets)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[scrubSecretValue(k, secrets)] = scrubSecretDeep(v, secrets);
    }
    return out as unknown as T;
  }
  return value;
}

function tryParseObject(candidate: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(candidate);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function extractJsonObjectFromText(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;

  const direct = tryParseObject(trimmed);
  if (direct) return direct;

  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null = fenceRegex.exec(trimmed);
  while (match !== null) {
    const candidate = tryParseObject(match[1].trim());
    if (candidate) return candidate;
    match = fenceRegex.exec(trimmed);
  }

  let depth = 0;
  let startIdx = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      if (depth === 0) startIdx = i;
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && startIdx !== -1) {
        const candidate = tryParseObject(trimmed.slice(startIdx, i + 1));
        if (candidate) return candidate;
        startIdx = -1;
      }
    }
  }

  return null;
}

function createAbortError(signal?: AbortSignal): Error {
  const reason = signal?.reason;
  const err = new Error(
    reason instanceof Error
      ? reason.message
      : typeof reason === 'string' && reason.trim().length > 0
        ? reason
        : 'War Room request aborted.',
  );
  err.name = 'AbortError';
  return err;
}

export async function requestOpenAiChatJson(
  options: OpenAiJsonRequestOptions,
): Promise<{ rawText: string; parsed: Record<string, unknown> | null }> {
  const { config, messages, temperature = 0.2, maxTokens = 900, timeoutMs = 30000 } = options;
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new WarRoomTransportError('Global fetch API is unavailable.', { fatal: true });
  }
  if (options.signal?.aborted) {
    throw createAbortError(options.signal);
  }

  const { endpoint, targetHeader } = resolveOpenAiEndpoint(config);
  const secrets = [config.apiKey];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey && config.apiKey.trim().length > 0) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }
  if (targetHeader) {
    headers['X-Target-Base-URL'] = targetHeader;
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onParentAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onParentAbort, { once: true });

  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        temperature: config.temperature ?? temperature,
        max_tokens: maxTokens,
        messages,
      }),
    });
  } catch (err) {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onParentAbort);
    if (options.signal?.aborted) {
      throw createAbortError(options.signal);
    }
    const rawMsg = timedOut
      ? `LLM request timed out after ${timeoutMs}ms.`
      : err instanceof Error
        ? err.message
        : String(err);
    throw new WarRoomTransportError(
      scrubSecretValue(`LLM transport error: ${rawMsg}`, secrets),
      { fatal: true },
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onParentAbort);
  }

  if (!response.ok) {
    let bodySnippet = '';
    try {
      bodySnippet = (await response.text()).slice(0, 300);
    } catch {
      // ignore body read errors
    }
    const scrubbedBody = scrubSecretValue(bodySnippet, secrets);
    const fatal = FATAL_HTTP_STATUSES.has(response.status);
    throw new WarRoomTransportError(
      `LLM HTTP ${response.status}${scrubbedBody ? `: ${scrubbedBody}` : ''}`,
      { status: response.status, fatal },
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new WarRoomTransportError(
      scrubSecretValue(`Malformed JSON response from LLM endpoint: ${msg}`, secrets),
      { fatal: false },
    );
  }

  const choices =
    isPlainObject(data) && Array.isArray(data.choices) ? data.choices : [];
  const firstChoice = choices.length > 0 && isPlainObject(choices[0]) ? choices[0] : null;
  const message =
    firstChoice && isPlainObject(firstChoice.message) ? firstChoice.message : null;
  const content =
    message && typeof message.content === 'string'
      ? scrubSecretValue(message.content, secrets)
      : '';

  return {
    rawText: content,
    parsed: extractJsonObjectFromText(content),
  };
}

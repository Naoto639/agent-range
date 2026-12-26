import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactSecretsFromText } from '../engine/reports/reportGenerator';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 8787;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const DRAIN_TIMEOUT_MS = 300;
const MIN_LITERAL_SECRET_LENGTH = 6;
const ALLOWED_METHODS = new Set(['GET', 'POST', 'OPTIONS']);
const ALLOWED_HEADERS = 'Content-Type, Authorization, X-Target-Base-Url';
const ALLOWED_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const IPV6_LINK_LOCAL_RE = /^fe[89ab][0-9a-f]:/i;

const BLOCKED_EXACT_HOSTS = new Set([
  '169.254.169.254',
  '169.254.170.2',
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.internal',
  'metadata.aws.internal',
  'fd00:ec2::254',
  '::a9fe:a9fe',
  '0.0.0.0',
  '::',
]);

export interface CorsProxyOptions {
  port?: number;
  host?: string;
  logger?: (msg: string) => void;
  fetchImpl?: typeof fetch;
}

export interface CorsProxyHandle {
  server: http.Server;
  start(): Promise<{ host: string; port: number }>;
  close(): Promise<void>;
}

function normalizeHost(rawHostname: string): string {
  const lower = rawHostname.toLowerCase().replace(/\.+$/, '');
  if (lower.startsWith('[') && lower.endsWith(']')) {
    return lower.slice(1, -1);
  }
  return lower;
}

function isBlockedIpv4OrMapped(host: string): boolean {
  if (host.startsWith('169.254.')) {
    return true;
  }
  if (host === '::a9fe:a9fe' || host.startsWith('::a9fe:')) {
    return true;
  }
  if (host.startsWith('::ffff:')) {
    const suffix = host.slice('::ffff:'.length);
    if (suffix === '0.0.0.0' || suffix === '0:0' || suffix.startsWith('169.254.')) {
      return true;
    }
    if (suffix.startsWith('a9fe:')) {
      return true;
    }
  }
  return false;
}

export function validateTargetBaseUrl(
  rawUrl: string,
): { ok: true; url: URL } | { ok: false; reason: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, reason: 'Target base URL is empty.' };
  }
  if (/[\r\n\t\0]/.test(trimmed)) {
    return { ok: false, reason: 'Target base URL contains control characters.' };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'Target base URL is not a valid URL.' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: `Disallowed URL protocol: ${url.protocol}. Only http: and https: are permitted.` };
  }

  if (url.username || url.password) {
    return { ok: false, reason: 'Embedded credentials in X-Target-Base-Url are not allowed.' };
  }

  const host = normalizeHost(url.hostname);
  if (
    BLOCKED_EXACT_HOSTS.has(host) ||
    host.endsWith('.metadata.google.internal') ||
    host.endsWith('.metadata.goog') ||
    IPV6_LINK_LOCAL_RE.test(host) ||
    isBlockedIpv4OrMapped(host)
  ) {
    return { ok: false, reason: `Blocked SSRF target host: ${host}.` };
  }

  return { ok: true, url };
}

function buildCorsHeaders(originHeader: string | string[] | undefined): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': ALLOWED_HEADERS,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };

  const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  if (!origin) {
    headers['Access-Control-Allow-Origin'] = '*';
  } else if (ALLOWED_ORIGIN_RE.test(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers.Vary = 'Origin';
  }
  return headers;
}

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  corsHeaders: Record<string, string>,
  payload: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...corsHeaders,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(body)),
    ...extraHeaders,
  });
  res.end(body);
}

function buildUpstreamUrl(targetUrl: URL, incomingRawUrl: string): URL | null {
  const raw = incomingRawUrl || '/';
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
    return null;
  }

  let incoming: URL;
  try {
    incoming = new URL(raw, 'http://127.0.0.1');
  } catch {
    return null;
  }

  if (incoming.origin !== 'http://127.0.0.1' || incoming.pathname.startsWith('//')) {
    return null;
  }

  const basePath = targetUrl.pathname.replace(/\/+$/, '');
  let relPath = incoming.pathname.startsWith('/') ? incoming.pathname : `/${incoming.pathname}`;
  if (basePath.endsWith('/v1') && (relPath === '/v1' || relPath.startsWith('/v1/'))) {
    relPath = relPath.slice(3);
  }

  try {
    const mergedParams = new URLSearchParams(targetUrl.search);
    if (incoming.search) {
      const incomingParams = new URLSearchParams(incoming.search);
      for (const key of new Set(incomingParams.keys())) {
        mergedParams.delete(key);
      }
      for (const [key, value] of incomingParams.entries()) {
        mergedParams.append(key, value);
      }
    }
    const mergedQuery = mergedParams.toString();
    const searchSuffix = mergedQuery.length > 0 ? `?${mergedQuery}` : '';
    const combined = new URL(`${targetUrl.origin}${basePath}${relPath}${searchSuffix}`);
    if (combined.origin !== targetUrl.origin) {
      return null;
    }
    return combined;
  } catch {
    return null;
  }
}

function sanitizeForLog(text: string, secretHeaderValue?: string): string {
  let cleaned = redactSecretsFromText(text);
  if (secretHeaderValue) {
    const trimmed = secretHeaderValue.trim();
    if (trimmed.length >= MIN_LITERAL_SECRET_LENGTH) {
      cleaned = cleaned.split(trimmed).join('[REDACTED_SECRET]');
    }
    const parts = trimmed.split(/\s+/);
    if (parts.length === 2 && parts[1].length >= MIN_LITERAL_SECRET_LENGTH) {
      cleaned = cleaned.split(parts[1]).join('[REDACTED_SECRET]');
    }
  }
  return cleaned;
}

function drainRequestBody(
  req: http.IncomingMessage,
  timeoutMs = DRAIN_TIMEOUT_MS,
): Promise<void> {
  if (req.complete || req.readableEnded || req.destroyed) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      req.off('end', finish);
      req.off('close', finish);
      req.off('error', finish);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    timer.unref?.();
    req.once('end', finish);
    req.once('close', finish);
    req.once('error', finish);
    req.resume();
  });
}

async function readRequestBody(
  req: http.IncomingMessage,
): Promise<{ ok: true; body: Buffer } | { ok: false; reason: 'too_large' | 'read_error' }> {
  const contentLengthHeader = req.headers['content-length'];
  if (typeof contentLengthHeader === 'string') {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      await drainRequestBody(req);
      return { ok: false, reason: 'too_large' };
    }
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        chunks.length = 0;
        void drainRequestBody(req).then(() => {
          resolve({ ok: false, reason: 'too_large' });
        });
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve({ ok: true, body: Buffer.concat(chunks) });
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, reason: 'read_error' });
    });
  });
}

function safePathnameForLog(rawUrl: string | undefined): string {
  try {
    return new URL(rawUrl || '/', 'http://127.0.0.1').pathname;
  } catch {
    return '/';
  }
}

export function createCorsProxyServer(options: CorsProxyOptions = {}): CorsProxyHandle {
  const port = options.port ?? DEFAULT_PORT;
  const logger = options.logger ?? ((msg: string) => process.stdout.write(`${msg}\n`));
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  const logSafe = (message: string, authValue?: string) => {
    logger(sanitizeForLog(message, authValue));
  };

  if (options.host && options.host !== DEFAULT_HOST) {
    logSafe(`Ignoring non-loopback host override; pinning proxy strictly to ${DEFAULT_HOST}.`);
  }

  const server = http.createServer(async (req, res) => {
    const startMs = Date.now();
    const method = (req.method ?? 'GET').toUpperCase();
    const logPath = safePathnameForLog(req.url);
    const corsHeaders = buildCorsHeaders(req.headers.origin);
    const rawAuth =
      typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;

    if (method === 'OPTIONS') {
      res.writeHead(204, corsHeaders);
      res.end();
      logSafe(`${method} ${logPath} -> 204 (${Date.now() - startMs}ms)`, rawAuth);
      return;
    }

    if (!ALLOWED_METHODS.has(method)) {
      sendJson(res, 405, corsHeaders, { error: `Method ${method} not allowed.` });
      logSafe(`${method} ${logPath} -> 405 (${Date.now() - startMs}ms)`, rawAuth);
      return;
    }

    const rawTargetHeader = req.headers['x-target-base-url'];
    const rawTarget = Array.isArray(rawTargetHeader) ? rawTargetHeader[0] : rawTargetHeader;
    if (!rawTarget || rawTarget.trim().length === 0) {
      sendJson(res, 400, corsHeaders, { error: 'Missing X-Target-Base-Url header.' });
      logSafe(`${method} ${logPath} -> 400 (${Date.now() - startMs}ms)`, rawAuth);
      return;
    }

    const validation = validateTargetBaseUrl(rawTarget);
    if (!validation.ok) {
      sendJson(res, 403, corsHeaders, { error: validation.reason });
      logSafe(`${method} ${logPath} -> 403 (${Date.now() - startMs}ms)`, rawAuth);
      return;
    }

    const upstreamUrl = buildUpstreamUrl(validation.url, req.url ?? '/');
    if (!upstreamUrl) {
      sendJson(res, 403, corsHeaders, { error: 'Invalid request path for target base URL.' });
      logSafe(`${method} ${logPath} -> 403 (${Date.now() - startMs}ms)`, rawAuth);
      return;
    }

    const upstreamHost = `${upstreamUrl.hostname}${upstreamUrl.port ? `:${upstreamUrl.port}` : ''}`;

    let requestBody: Buffer | undefined;
    if (method === 'POST') {
      const readResult = await readRequestBody(req);
      if (!readResult.ok) {
        if (readResult.reason === 'too_large') {
          sendJson(
            res,
            413,
            corsHeaders,
            { error: 'Request body exceeds 2 MB limit.' },
            { Connection: 'close' },
          );
          logSafe(`${method} ${logPath} -> ${upstreamHost} 413 (${Date.now() - startMs}ms)`, rawAuth);
          return;
        }
        sendJson(res, 400, corsHeaders, { error: 'Failed to read request body.' });
        logSafe(`${method} ${logPath} -> ${upstreamHost} 400 (${Date.now() - startMs}ms)`, rawAuth);
        return;
      }
      requestBody = readResult.body;
    }

    const upstreamHeaders: Record<string, string> = {};
    if (typeof req.headers['content-type'] === 'string') {
      upstreamHeaders['Content-Type'] = req.headers['content-type'];
    }
    if (typeof req.headers.accept === 'string') {
      upstreamHeaders.Accept = req.headers.accept;
    }
    if (rawAuth) {
      upstreamHeaders.Authorization = rawAuth;
    }

    try {
      const upstreamRes = await fetchFn(upstreamUrl.toString(), {
        method,
        headers: upstreamHeaders,
        redirect: 'manual',
        ...(method === 'POST' && requestBody !== undefined
          ? { body: new Uint8Array(requestBody) }
          : {}),
      });

      const responseBytes = Buffer.from(await upstreamRes.arrayBuffer());
      const outHeaders: Record<string, string> = {
        ...corsHeaders,
        'Content-Length': String(responseBytes.byteLength),
      };
      const upstreamContentType = upstreamRes.headers.get('content-type');
      if (upstreamContentType) {
        outHeaders['Content-Type'] = upstreamContentType;
      }

      res.writeHead(upstreamRes.status, outHeaders);
      res.end(responseBytes);
      logSafe(
        `${method} ${logPath} -> ${upstreamHost} ${upstreamRes.status} (${Date.now() - startMs}ms)`,
        rawAuth,
      );
    } catch (err) {
      const detail = sanitizeForLog(err instanceof Error ? err.message : String(err), rawAuth);
      sendJson(res, 502, corsHeaders, { error: `Upstream request failed: ${detail}` });
      logSafe(
        `${method} ${logPath} -> ${upstreamHost} 502 (${Date.now() - startMs}ms) ${detail}`,
        rawAuth,
      );
    }
  });

  return {
    server,
    start(): Promise<{ host: string; port: number }> {
      return new Promise((resolve, reject) => {
        const onError = (err: Error) => {
          server.off('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.off('error', onError);
          const addr = server.address();
          const boundPort = addr && typeof addr !== 'string' ? addr.port : port;
          resolve({ host: DEFAULT_HOST, port: boundPort });
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, DEFAULT_HOST);
      });
    },
    close(): Promise<void> {
      return new Promise((resolve, reject) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

function parseProxyCliArgs(argv: string[]): { port: number; help: boolean } {
  let port = DEFAULT_PORT;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') continue;
    if (token === '--help' || token === '-h') {
      help = true;
      continue;
    }
    let flag = token;
    let inlineValue: string | undefined;
    const eqIndex = token.indexOf('=');
    if (token.startsWith('--') && eqIndex !== -1) {
      flag = token.slice(0, eqIndex);
      inlineValue = token.slice(eqIndex + 1);
    }
    if (flag === '--port') {
      const raw = inlineValue ?? argv[++i];
      const parsed = Number(raw);
      if (!raw || !Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
        throw new Error('Invalid --port value. Expected an integer between 1 and 65535.');
      }
      port = parsed;
      continue;
    }
    if (flag === '--host') {
      const raw = inlineValue ?? argv[++i];
      if (!raw) {
        throw new Error('Missing value for --host.');
      }
      if (raw !== DEFAULT_HOST) {
        process.stderr.write(
          `Warning: ignoring non-loopback host "${raw}"; proxy binds strictly to ${DEFAULT_HOST}.\n`,
        );
      }
      continue;
    }
    throw new Error(`Unknown CLI flag: ${flag}. Run with --help for usage.`);
  }

  return { port, help };
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const resolvedEntry = path.resolve(entry);
    const currentFile = fileURLToPath(import.meta.url);
    return process.platform === 'win32'
      ? resolvedEntry.toLowerCase() === currentFile.toLowerCase()
      : resolvedEntry === currentFile;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  let parsed: { port: number; help: boolean };
  try {
    parsed = parseProxyCliArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
    return;
  }

  if (parsed.help) {
    process.stdout.write(
      [
        'AgentRange Localhost CORS Proxy',
        '',
        'Usage:',
        '  pnpm proxy [--port <1-65535>]',
        '',
        'Binds strictly to 127.0.0.1 and forwards GET/POST requests to the URL in X-Target-Base-Url.',
        'Blocks cloud metadata SSRF targets and never logs Authorization headers or bodies.',
      ].join('\n') + '\n',
    );
    return;
  }

  const proxy = createCorsProxyServer({ port: parsed.port });
  const started = await proxy.start();
  process.stdout.write(`AgentRange CORS proxy listening on http://${started.host}:${started.port}\n`);

  const shutdown = () => {
    void proxy.close().then(() => {
      process.exitCode = 0;
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (isMainModule()) {
  void main();
}

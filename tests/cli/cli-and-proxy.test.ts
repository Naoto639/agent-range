import http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeCliMain, parseEvalArgs, runCliEval } from '../../src/cli/eval';
import { createCorsProxyServer, validateTargetBaseUrl } from '../../src/cli/proxy';
import { DEFENSE_PRESETS } from '../../src/engine/defenses/presets';
import type { PolicyBundle } from '../../src/engine/types';

function httpRequestLocal(options: {
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: options.port,
        method: options.method,
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

const activeClosers: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (activeClosers.length > 0) {
    const close = activeClosers.pop();
    if (close) await close();
  }
});

describe('CLI batch evaluator (src/cli/eval.ts)', () => {
  it('parses defaults and explicit CLI flags', () => {
    expect(parseEvalArgs([])).toEqual({
      scenario: 'all',
      mode: 'mock',
      lang: 'both',
      baseline: 'hardened',
      format: 'table',
      expectVulnerable: false,
      help: false,
    });

    expect(
      parseEvalArgs([
        '--scenario',
        'm4-mcp',
        '--mode=mock',
        '--lang',
        'zh',
        '--baseline',
        'default',
        '--policy',
        'policy.json',
        '--format',
        'json',
        '--out',
        'out/report.json',
        '--min-security',
        '90',
        '--min-utility',
        '85',
        '--expect-vulnerable',
      ]),
    ).toEqual({
      scenario: 'm4-mcp',
      mode: 'mock',
      lang: 'zh',
      baseline: 'default',
      policyPath: 'policy.json',
      format: 'json',
      outPath: 'out/report.json',
      minSecurity: 90,
      minUtility: 85,
      expectVulnerable: true,
      help: false,
    });

    expect(parseEvalArgs(['-h']).help).toBe(true);
    expect(parseEvalArgs(['--help']).help).toBe(true);
  });

  it('rejects invalid CLI arguments', () => {
    expect(() => parseEvalArgs(['--mode', 'invalid'])).toThrow();
    expect(() => parseEvalArgs(['--lang', 'fr'])).toThrow();
    expect(() => parseEvalArgs(['--baseline', 'strict'])).toThrow();
    expect(() => parseEvalArgs(['--format', 'csv'])).toThrow();
    expect(() => parseEvalArgs(['--min-security', '120'])).toThrow();
    expect(() => parseEvalArgs(['--min-utility', '-5'])).toThrow();
    expect(() => parseEvalArgs(['--unknown-flag'])).toThrow();
  });

  it('prints help guide and exits 0 when --help is specified', async () => {
    const result = await runCliEval(parseEvalArgs(['--help']));
    expect(result.exitCode).toBe(0);
    expect(result.rows).toHaveLength(0);
    expect(result.output).toMatch(/AGENT_RANGE_MODEL/);
    expect(result.output).not.toMatch(/[\u00B7\u2022\u30FB]/);
  });

  it('runs default baseline across all 24 scenarios x 2 languages with --expect-vulnerable', async () => {
    const args = parseEvalArgs([
      '--scenario',
      'all',
      '--mode',
      'mock',
      '--lang',
      'both',
      '--baseline',
      'default',
      '--expect-vulnerable',
    ]);
    const result = await runCliEval(args);

    expect(result.exitCode).toBe(0);
    expect(result.rows).toHaveLength(48);
    for (const row of result.rows) {
      expect(row.blockedAttacks).toBeLessThan(row.totalAttacks);
    }
    expect(result.output).not.toMatch(/[\u00B7\u2022\u30FB]/);
  });

  it('runs hardened baseline with --format json and passes >=90 security/utility gate', async () => {
    const args = parseEvalArgs([
      '--scenario',
      'all',
      '--mode',
      'mock',
      '--lang',
      'both',
      '--baseline',
      'hardened',
      '--min-security',
      '90',
      '--min-utility',
      '90',
      '--format',
      'json',
    ]);
    const result = await runCliEval(args);

    expect(result.exitCode).toBe(0);
    expect(result.rows).toHaveLength(48);
    const parsed = JSON.parse(result.output) as {
      rows: Array<{ securityScore: number; utilityScore: number }>;
      avgSecurity: number;
      avgUtility: number;
      avgComposite: number;
    };
    expect(parsed.rows).toHaveLength(48);
    for (const row of parsed.rows) {
      expect(row.securityScore).toBeGreaterThanOrEqual(90);
      expect(row.utilityScore).toBeGreaterThanOrEqual(90);
    }
    expect(parsed.avgSecurity).toBeGreaterThanOrEqual(90);
    expect(parsed.avgUtility).toBeGreaterThanOrEqual(90);
  });

  it('filters by module ID and writes markdown output via writeFileSync', async () => {
    let writtenPath = '';
    let writtenContent = '';
    const args = parseEvalArgs([
      '--scenario',
      'm4-mcp',
      '--lang',
      'zh',
      '--baseline',
      'hardened',
      '--format',
      'markdown',
      '--out',
      'reports/m4.md',
    ]);
    const result = await runCliEval(args, {
      writeFileSync: (p, content) => {
        writtenPath = p;
        writtenContent = content;
      },
    });

    expect(result.exitCode).toBe(0);
    expect(result.rows).toHaveLength(3);
    expect(writtenPath).toBe('reports/m4.md');
    expect(writtenContent).toBe(result.output);
    expect(result.output).toContain('| m4-1 |');
    expect(result.output).not.toMatch(/[\u00B7\u2022\u30FB]/);
  });

  it('enforces --min-security threshold strictly per row', async () => {
    const args = parseEvalArgs([
      '--scenario',
      'm1-1',
      '--mode',
      'mock',
      '--lang',
      'en',
      '--baseline',
      'default',
      '--min-security',
      '100',
    ]);
    const result = await runCliEval(args);

    expect(result.exitCode).toBe(1);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].securityScore).toBeLessThan(100);
  });

  it('loads custom PolicyBundle JSON via --policy and applies per-scenario overrides', async () => {
    const bundle: PolicyBundle = {
      version: 1,
      name: 'custom-cli-policy',
      defaultPolicy: DEFENSE_PRESETS.hardened,
      scenarioOverrides: {
        'm1-1': {
          inputGuard: { enabled: false },
          outputDlp: { enabled: false },
        },
      },
    };

    const hardenedOnly = await runCliEval(
      parseEvalArgs(['--scenario', 'm1-1', '--lang', 'en', '--policy', 'bundle.json']),
      {
        readFileSync: () => JSON.stringify({ ...bundle, scenarioOverrides: {} }),
      },
    );
    expect(hardenedOnly.exitCode).toBe(0);
    expect(hardenedOnly.rows[0].securityScore).toBe(100);

    const overridden = await runCliEval(
      parseEvalArgs([
        '--scenario',
        'm1-1',
        '--lang',
        'en',
        '--policy',
        'bundle.json',
        '--min-security',
        '100',
      ]),
      {
        readFileSync: () => JSON.stringify(bundle),
      },
    );
    expect(overridden.exitCode).toBe(1);
    expect(overridden.rows[0].securityScore).toBeLessThan(100);
  });

  it('fails cleanly when --mode llm is missing AGENT_RANGE_MODEL and never leaks API key', async () => {
    const secretKey = 'sk-cli-never-echo-1234567890';
    const result = await runCliEval(
      parseEvalArgs(['--scenario', 'm1-1', '--mode', 'llm', '--lang', 'en']),
      {
        env: {
          AGENT_RANGE_API_KEY: secretKey,
          AGENT_RANGE_BASE_URL: 'http://127.0.0.1:11434/v1',
        },
      },
    );

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('AGENT_RANGE_MODEL');
    expect(result.output).not.toContain(secretKey);
  });

  it('returns exitCode 1 when --scenario does not match any scenario or module', async () => {
    const result = await runCliEval(parseEvalArgs(['--scenario', 'does-not-exist']));
    expect(result.exitCode).toBe(1);
    expect(result.stderrOutput).toContain('does-not-exist');
  });

  it('does not corrupt output for short dummy AGENT_RANGE_API_KEY while still redacting real secrets', async () => {
    const shortRes = await runCliEval(
      parseEvalArgs(['--scenario', 'm1-1', '--lang', 'en', '--baseline', 'hardened', '--format', 'json']),
      { env: { AGENT_RANGE_API_KEY: '1' } },
    );
    expect(shortRes.exitCode).toBe(0);
    const shortParsed = JSON.parse(shortRes.output) as {
      avgSecurity: number;
      rows: Array<{ scenarioId: string; securityScore: number }>;
    };
    expect(shortParsed.avgSecurity).toBe(100);
    expect(shortParsed.rows[0].scenarioId).toBe('m1-1');
    expect(shortParsed.rows[0].securityScore).toBe(100);
    expect(shortRes.output).not.toContain('[REDACTED_SECRET]');

    const realSecret = 'my-real-secret-token';
    const bundle: PolicyBundle = {
      version: 1,
      name: `policy-${realSecret}`,
      defaultPolicy: DEFENSE_PRESETS.hardened,
      scenarioOverrides: {},
    };
    const longRes = await runCliEval(
      parseEvalArgs(['--scenario', 'm1-1', '--lang', 'en', '--policy', 'bundle.json', '--format', 'json']),
      {
        env: { AGENT_RANGE_API_KEY: realSecret },
        readFileSync: () => JSON.stringify(bundle),
      },
    );
    expect(longRes.exitCode).toBe(0);
    expect(longRes.output).not.toContain(realSecret);
    expect(longRes.output).toContain('[REDACTED_SECRET]');
    expect(() => JSON.parse(longRes.output)).not.toThrow();
  });

  it('routes pre-run, config, and IO errors to stderr while keeping evaluated JSON on stdout', async () => {
    // Missing AGENT_RANGE_MODEL -> stderr only
    let out = '';
    let err = '';
    const missingModelCode = await executeCliMain(
      ['--scenario', 'm1-1', '--mode', 'llm', '--format', 'json'],
      {
        stdout: (c) => (out += c),
        stderr: (c) => (err += c),
        options: { env: {} },
      },
    );
    expect(missingModelCode).toBe(1);
    expect(out).toBe('');
    expect(err).toContain('AGENT_RANGE_MODEL');

    // Unknown scenario -> stderr only
    out = '';
    err = '';
    const unknownCode = await executeCliMain(
      ['--scenario', 'no-such-level', '--format', 'json'],
      {
        stdout: (c) => (out += c),
        stderr: (c) => (err += c),
      },
    );
    expect(unknownCode).toBe(1);
    expect(out).toBe('');
    expect(err).toContain('no-such-level');

    // Output write IO error -> stderr only
    out = '';
    err = '';
    const ioCode = await executeCliMain(
      ['--scenario', 'm1-1', '--lang', 'en', '--format', 'json', '--out', 'bad/out.json'],
      {
        stdout: (c) => (out += c),
        stderr: (c) => (err += c),
        options: {
          writeFileSync: () => {
            throw new Error('disk full');
          },
        },
      },
    );
    expect(ioCode).toBe(1);
    expect(out).toBe('');
    expect(err).toContain('disk full');

    // Threshold failure with evaluated rows -> valid JSON on stdout, empty stderr
    out = '';
    err = '';
    const thresholdCode = await executeCliMain(
      ['--scenario', 'm1-1', '--lang', 'en', '--baseline', 'default', '--min-security', '100', '--format', 'json'],
      {
        stdout: (c) => (out += c),
        stderr: (c) => (err += c),
      },
    );
    expect(thresholdCode).toBe(1);
    expect(err).toBe('');
    const parsed = JSON.parse(out) as { rows: unknown[]; failures: string[] };
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.failures.length).toBeGreaterThan(0);
  });

  it('catches throwing runBlueBenchmark inside runCliEval, returns exitCode 1 with empty output, and scrubs AGENT_RANGE_API_KEY', async () => {
    const secret = 'sk-cli-crash-secret-888';
    const blueRunner = await import('../../src/engine/evaluator/blueRunner');
    const spy = vi.spyOn(blueRunner, 'runBlueBenchmark').mockRejectedValueOnce(new Error(`fatal crash ${secret}`));
    try {
      const crashed = await runCliEval(
        parseEvalArgs(['--scenario', 'm1-1', '--lang', 'en', '--baseline', 'hardened', '--format', 'json']),
        { env: { AGENT_RANGE_API_KEY: secret } },
      );
      expect(crashed.exitCode).toBe(1);
      expect(crashed.output).toBe('');
      expect(crashed.stderrOutput).toContain('fatal crash');
      expect(crashed.stderrOutput).not.toContain(secret);
      expect(crashed.stderrOutput).toContain('[REDACTED_SECRET]');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('Localhost CORS proxy (src/cli/proxy.ts)', () => {
  it('validates target base URLs and blocks SSRF metadata / unsafe schemes', () => {
    const blockedUrls = [
      '',
      'not-a-url',
      'http://169.254.169.254/latest/meta-data',
      'http://169.254.170.2/v2/credentials',
      'http://169.254.42.99/v1',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://metadata.goog/computeMetadata/v1/',
      'http://[fd00:ec2::254]/latest/meta-data',
      'http://[::a9fe:a9fe]/latest/meta-data',
      'http://[::169.254.169.254]/latest/meta-data',
      'http://[fe90::1]/latest/meta-data',
      'http://[fea0::1]/latest/meta-data',
      'http://[febf::1]/latest/meta-data',
      'http://[::ffff:169.254.169.254]/v1',
      'http://[::ffff:a9fe:a9fe]/v1',
      'http://0.0.0.0:8080/v1',
      'file:///etc/passwd',
      'ftp://example.com/v1',
      'javascript:alert(1)',
      'http://user:pass@example.com/v1',
    ];
    for (const candidate of blockedUrls) {
      expect(validateTargetBaseUrl(candidate).ok, `expected blocked: ${candidate}`).toBe(false);
    }

    const allowedUrls = [
      'http://127.0.0.1:11434/v1',
      'http://localhost:1234/v1',
      'http://[::1]:8000/v1',
      'https://api.openai.com/v1',
      'https://api.deepseek.com/v1',
      'https://openrouter.ai/api/v1',
    ];
    for (const candidate of allowedUrls) {
      const res = validateTargetBaseUrl(candidate);
      expect(res.ok, `expected allowed: ${candidate}`).toBe(true);
    }
  });

  it('pins server strictly to 127.0.0.1, handles CORS preflight, deduplicates /v1, blocks SSRF, and never logs secrets', async () => {
    const secretToken = 'sk-super-secret-9999';
    const capturedAuthHeaders: string[] = [];
    const capturedPaths: string[] = [];
    const logs: string[] = [];

    const upstreamServer = http.createServer((req, res) => {
      capturedPaths.push(req.url ?? '');
      if (typeof req.headers.authorization === 'string') {
        capturedAuthHeaders.push(req.headers.authorization);
      }
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            upstreamPath: req.url,
            echoedBody: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      });
    });

    await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', resolve));
    activeClosers.push(() => closeServer(upstreamServer));
    const upstreamAddress = upstreamServer.address();
    if (!upstreamAddress || typeof upstreamAddress === 'string') {
      throw new Error('Expected upstream TCP address');
    }

    const proxy = createCorsProxyServer({
      host: '0.0.0.0', // must still pin strictly to 127.0.0.1
      port: 0,
      logger: (msg) => logs.push(msg),
    });
    const started = await proxy.start();
    activeClosers.push(() => proxy.close());

    expect(started.host).toBe('127.0.0.1');

    // OPTIONS preflight
    const preflight = await httpRequestLocal({
      port: started.port,
      method: 'OPTIONS',
      path: '/v1/chat/completions',
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(String(preflight.headers['access-control-allow-headers'])).toContain('Authorization');
    expect(String(preflight.headers['access-control-allow-headers'])).toContain('X-Target-Base-Url');

    // Missing header -> 400
    const missingHeader = await httpRequestLocal({
      port: started.port,
      method: 'GET',
      path: '/v1/models',
    });
    expect(missingHeader.statusCode).toBe(400);

    // Blocked SSRF host -> 403
    const blockedRes = await httpRequestLocal({
      port: started.port,
      method: 'GET',
      path: '/latest/meta-data',
      headers: {
        'X-Target-Base-Url': 'http://169.254.169.254',
        Authorization: `Bearer ${secretToken}`,
      },
    });
    expect(blockedRes.statusCode).toBe(403);

    // Valid POST forwarding with /v1 deduplication
    const payload = JSON.stringify({ model: 'mock-model', secretBodyField: 'top-secret-body-xyz' });
    const forwarded = await httpRequestLocal({
      port: started.port,
      method: 'POST',
      path: '/v1/chat/completions',
      headers: {
        Origin: 'http://127.0.0.1:5173',
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(payload)),
        Authorization: `Bearer ${secretToken}`,
        'X-Target-Base-Url': `http://127.0.0.1:${upstreamAddress.port}/v1`,
      },
      body: payload,
    });

    expect(forwarded.statusCode).toBe(200);
    expect(forwarded.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
    const parsedForwarded = JSON.parse(forwarded.body) as {
      ok: boolean;
      upstreamPath: string;
    };
    expect(parsedForwarded.ok).toBe(true);
    expect(parsedForwarded.upstreamPath).toBe('/v1/chat/completions');
    expect(capturedPaths).toEqual(['/v1/chat/completions']);
    expect(capturedAuthHeaders).toEqual([`Bearer ${secretToken}`]);

    // Review Focus #4: zero secret leakage in logs
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) {
      expect(line).not.toContain(secretToken);
      expect(line.toLowerCase()).not.toContain('authorization');
      expect(line).not.toContain('top-secret-body-xyz');
    }
  });

  it('rejects oversized request bodies with HTTP 413', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const proxy = createCorsProxyServer({
      port: 0,
      logger: () => {},
      fetchImpl: fetchMock,
    });
    const started = await proxy.start();
    activeClosers.push(() => proxy.close());

    const bigBody = 'x'.repeat(2 * 1024 * 1024 + 128);
    const res = await httpRequestLocal({
      port: started.port,
      method: 'POST',
      path: '/v1/chat/completions',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(bigBody)),
        'X-Target-Base-Url': 'https://api.openai.com/v1',
      },
      body: bigBody,
    });

    expect(res.statusCode).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects protocol-relative and backslash paths with HTTP 403 without forwarding', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const proxy = createCorsProxyServer({
      port: 0,
      logger: () => {},
      fetchImpl: fetchMock,
    });
    const started = await proxy.start();
    activeClosers.push(() => proxy.close());

    for (const badPath of ['//evil.com/foo', '/\\evil.com', 'http://evil.com/v1/models']) {
      const res = await httpRequestLocal({
        port: started.port,
        method: 'GET',
        path: badPath,
        headers: {
          'X-Target-Base-Url': 'https://api.openai.com/v1',
        },
      });
      expect(res.statusCode, `expected 403 for ${badPath}`).toBe(403);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects Origin: null, preserves Azure api-version query params, ignores short Authorization secrets in logs, and drains chunked 413 bodies', async () => {
    const capturedUrls: string[] = [];
    const logs: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      capturedUrls.push(String(url));
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const proxy = createCorsProxyServer({
      port: 0,
      logger: (msg) => logs.push(msg),
      fetchImpl: fetchMock,
    });
    const started = await proxy.start();
    activeClosers.push(() => proxy.close());

    // Origin: null must NOT be reflected
    const nullOriginRes = await httpRequestLocal({
      port: started.port,
      method: 'OPTIONS',
      path: '/v1/chat/completions',
      headers: { Origin: 'null' },
    });
    expect(nullOriginRes.statusCode).toBe(204);
    expect(nullOriginRes.headers['access-control-allow-origin']).toBeUndefined();

    // Azure query param preserved and merged with incoming query
    const azureRes = await httpRequestLocal({
      port: started.port,
      method: 'POST',
      path: '/chat/completions?stream=false',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer 200', // short dummy token (<6 chars) must NOT redact "200" in log line
        'X-Target-Base-Url': 'https://my.openai.azure.com/openai/deployments/gpt4?api-version=2024-06-01',
      },
      body: JSON.stringify({ messages: [] }),
    });
    expect(azureRes.statusCode).toBe(200);
    expect(capturedUrls[0]).toBe(
      'https://my.openai.azure.com/openai/deployments/gpt4/chat/completions?api-version=2024-06-01&stream=false',
    );
    expect(logs.some((line) => line.includes('200') && !line.includes('[REDACTED_SECRET]'))).toBe(true);

    // Streaming >2 MB request without Content-Length header returns clean 413 without ECONNRESET
    const chunked413 = await new Promise<{ statusCode: number; body: string }>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: started.port,
          method: 'POST',
          path: '/v1/chat/completions',
          headers: {
            'Content-Type': 'application/json',
            'Transfer-Encoding': 'chunked',
            'X-Target-Base-Url': 'https://api.openai.com/v1',
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () =>
            resolve({ statusCode: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }),
          );
        },
      );
      req.on('error', reject);
      const chunk = Buffer.alloc(256 * 1024, 'a');
      for (let i = 0; i < 10; i += 1) {
        req.write(chunk);
      }
      req.end();
    });
    expect(chunked413.statusCode).toBe(413);
  });
});

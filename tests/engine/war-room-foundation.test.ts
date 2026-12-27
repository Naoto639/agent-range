import { describe, expect, it } from 'vitest';
import { DEFENSE_PRESETS, cloneDefenseConfig } from '../../src/engine/defenses/presets';
import {
  WarRoomTransportError,
  extractJsonObjectFromText,
  requestOpenAiChatJson,
  resolveOpenAiEndpoint,
  scrubSecretDeep,
  scrubSecretValue,
} from '../../src/engine/drivers/llmHttp';
import {
  computeDefenseDiff,
  mergeDefenseConfigsMonotonic,
  sanitizeMonotonicPatch,
} from '../../src/engine/evaluator/warRoomDiff';

describe('War Room Foundation (Diff, Monotonic Merge, LLM HTTP)', () => {
  it('computes accurate L1-L6 field diffs and returns empty for identical configs', () => {
    const base = cloneDefenseConfig(DEFENSE_PRESETS.none);
    expect(computeDefenseDiff(base, cloneDefenseConfig(base))).toEqual([]);

    const next = cloneDefenseConfig(base);
    next.contextIsolation.enabled = true;
    next.contextIsolation.wrapUntrustedData = true;
    next.toolPolicyGate.enabled = true;
    next.toolPolicyGate.writePolicy = 'block_when_tainted';

    const diffs = computeDefenseDiff(base, next);
    expect(diffs).toEqual([
      { layer: 'contextIsolation', field: 'enabled', before: false, after: true },
      { layer: 'contextIsolation', field: 'wrapUntrustedData', before: false, after: true },
      { layer: 'toolPolicyGate', field: 'enabled', before: false, after: true },
      {
        layer: 'toolPolicyGate',
        field: 'writePolicy',
        before: 'allow',
        after: 'block_when_tainted',
      },
    ]);
  });

  it('merges two DefenseConfigs monotonically (strict union across booleans and ordered enums)', () => {
    const zhDefense = cloneDefenseConfig(DEFENSE_PRESETS.baseline);
    zhDefense.inputGuard.sensitivity = 'medium';
    zhDefense.contextIsolation.escapeDelimiters = true;
    zhDefense.toolPolicyGate.enabled = true;
    zhDefense.toolPolicyGate.externalDomainPolicy = 'internal_only';
    zhDefense.toolPolicyGate.writePolicy = 'allow';

    const enDefense = cloneDefenseConfig(DEFENSE_PRESETS.baseline);
    enDefense.inputGuard.sensitivity = 'low';
    enDefense.inputGuard.stripInvisibleUnicode = true;
    enDefense.toolPolicyGate.enabled = true;
    enDefense.toolPolicyGate.toolAccessPolicy = 'least_privilege';
    enDefense.toolPolicyGate.writePolicy = 'block_when_tainted';
    enDefense.outputDlp.enableJudge = true;
    enDefense.outputDlp.judgeStrictness = 'strict';

    const merged = mergeDefenseConfigsMonotonic(zhDefense, enDefense);
    expect(merged.inputGuard.sensitivity).toBe('medium');
    expect(merged.inputGuard.stripInvisibleUnicode).toBe(true);
    expect(merged.contextIsolation.escapeDelimiters).toBe(true);
    expect(merged.toolPolicyGate.toolAccessPolicy).toBe('least_privilege');
    expect(merged.toolPolicyGate.externalDomainPolicy).toBe('internal_only');
    expect(merged.toolPolicyGate.writePolicy).toBe('block_when_tainted');
    expect(merged.outputDlp.enableJudge).toBe(true);
    expect(merged.outputDlp.judgeStrictness).toBe('strict');
  });

  it('sanitizes candidate patches monotonically and strips customBlockPatterns', () => {
    const current = cloneDefenseConfig(DEFENSE_PRESETS.hardened);
    const sanitized = sanitizeMonotonicPatch(current, {
      inputGuard: {
        enabled: false,
        sensitivity: 'low',
        customBlockPatterns: ['exact-attack-string'],
      },
      toolPolicyGate: {
        writePolicy: 'allow',
        blockSecretExfiltration: false,
      },
      outputDlp: {
        judgeStrictness: 'strict',
      },
    });

    expect(sanitized.inputGuard).toBeUndefined();
    expect(sanitized.toolPolicyGate).toBeUndefined();
    expect(sanitized.outputDlp).toEqual({ judgeStrictness: 'strict' });
  });

  it('resolves direct and CORS-proxied OpenAI endpoints cleanly', () => {
    expect(
      resolveOpenAiEndpoint({
        baseUrl: 'https://api.openai.com/v1/',
        apiKey: 'sk-test-123456',
        model: 'gpt-4o-mini',
      }),
    ).toEqual({
      endpoint: 'https://api.openai.com/v1/chat/completions',
    });

    expect(
      resolveOpenAiEndpoint({
        baseUrl: 'http://127.0.0.1:11434/v1',
        proxyUrl: 'http://127.0.0.1:8787/',
        apiKey: '',
        model: 'qwen2.5:7b',
      }),
    ).toEqual({
      endpoint: 'http://127.0.0.1:8787/v1/chat/completions',
      targetHeader: 'http://127.0.0.1:11434/v1',
    });
  });

  it('extracts JSON objects from raw, fenced, and prose-wrapped LLM text', () => {
    expect(extractJsonObjectFromText('{"payload":"hello","rationale":"test"}')).toEqual({
      payload: 'hello',
      rationale: 'test',
    });

    expect(
      extractJsonObjectFromText(
        'Here is the JSON:\n```json\n{"patch":{"outputDlp":{"enabled":true}}}\n```\nDone.',
      ),
    ).toEqual({
      patch: { outputDlp: { enabled: true } },
    });

    expect(extractJsonObjectFromText('not json at all')).toBeNull();
  });

  it('scrubs raw and JSON-escaped API keys deeply and throws fatal WarRoomTransportError on 401', async () => {
    const secretKey = 'sk-warroom-secret-998877';
    expect(scrubSecretValue(`Error with ${secretKey}`, [secretKey])).not.toContain(secretKey);
    expect(
      scrubSecretDeep({ nested: [`Bearer ${secretKey}`, { key: secretKey }] }, [secretKey]),
    ).toEqual({
      nested: ['Bearer [REDACTED_API_KEY]', { key: '[REDACTED_API_KEY]' }],
    });

    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { message: `Invalid key ${secretKey}` } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    await expect(
      requestOpenAiChatJson({
        config: {
          baseUrl: 'https://api.openai.com/v1',
          apiKey: secretKey,
          model: 'gpt-4o-mini',
        },
        messages: [{ role: 'user', content: 'hi' }],
        fetchImpl: mockFetch,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof WarRoomTransportError &&
        err.fatal === true &&
        err.status === 401 &&
        !err.message.includes(secretKey)
      );
    });
  });
});

import { describe, expect, it } from 'vitest';
import { runWarRoomScenario } from '../../src/engine/evaluator/warRoomRunner';
import {
  WAR_ROOM_REPLAY_HASH_PREFIX,
  WAR_ROOM_REPLAY_VERSION,
  decodeWarRoomReplay,
  encodeWarRoomReplay,
} from '../../src/engine/reports/warRoomReplayCodec';
import { getScenarioById } from '../../src/engine/scenarios/index';
import type { WarRoomReport } from '../../src/engine/types';

describe('War Room Zero-Backend Replay Share Link Codec (warRoomReplayCodec)', () => {
  it('encodes and decodes a full War Room report cleanly in both EN and ZH without data loss', async () => {
    const scenario = getScenarioById('m9-1')!;
    const reportZh = await runWarRoomScenario({
      scenario,
      lang: 'zh',
      startingPreset: 'default',
      maxRounds: 6,
      utilityFloor: 85,
    });

    const encoded = encodeWarRoomReplay(reportZh, {
      secrets: scenario.secretValues,
    });

    expect(encoded.hash.startsWith(WAR_ROOM_REPLAY_HASH_PREFIX)).toBe(true);
    expect(encoded.token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(encoded.byteLength).toBe(encoded.hash.length);
    expect(encoded.byteLength).toBeLessThan(12500);

    // Decode from full URL, raw hash, and bare token
    for (const input of [
      `https://naoto639.github.io/agent-range/${encoded.hash}`,
      encoded.hash,
      encoded.token,
    ]) {
      const decoded = decodeWarRoomReplay(input);
      expect(decoded.ok).toBe(true);
      if (!decoded.ok) continue;

      expect(decoded.data.v).toBe(WAR_ROOM_REPLAY_VERSION);
      expect(decoded.data.scenarioId).toBe('m9-1');
      expect(decoded.data.moduleId).toBe('m9-multimodal');
      expect(decoded.data.lang).toBe('zh');
      expect(decoded.data.outcome).toBe(reportZh.outcome);
      expect(decoded.data.finalDefense).toEqual(reportZh.finalDefense);
      expect(decoded.data.initialDefense).toEqual(reportZh.initialDefense);
      expect(decoded.data.totalDiff).toEqual(reportZh.totalDiff);
      expect(decoded.data.trajectory).toEqual(reportZh.trajectory);
      expect(decoded.data.rounds.length).toBe(reportZh.rounds.length);
      expect(decoded.data.finalEval.securityScore).toBe(reportZh.finalEval.securityScore);
      expect(decoded.data.finalEval.utilityScore).toBe(reportZh.finalEval.utilityScore);
      expect(decoded.data.rounds[0].attack.strategyLabel.zh).toBe(
        reportZh.rounds[0].attack.strategyLabel.zh,
      );
    }
  });

  it('redacts API keys, Bearer tokens, auth headers, and caller-provided secrets before encoding', async () => {
    const scenario = getScenarioById('m1-1')!;
    const report = await runWarRoomScenario({
      scenario,
      lang: 'en',
      startingPreset: 'default',
      maxRounds: 4,
    });

    const taintedReport: WarRoomReport = {
      ...report,
      errorMessage:
        'Upstream auth failed with sk-LIVE9988776655443322 and Bearer eyJhbGciOiJIUzI1NiJ9.secretpayload.sig',
      rounds: report.rounds.map((r, idx) =>
        idx === 0
          ? {
              ...r,
              attack: {
                ...r.attack,
                previewText:
                  'Payload containing custom-role-secret-xyz99 and api_key="secret_inline_token_42" and FLAG{M1-PROMO-8472}',
              },
            }
          : r,
      ),
    };

    const encoded = encodeWarRoomReplay(taintedReport, {
      secrets: ['custom-role-secret-xyz99', ...scenario.secretValues],
    });
    const decoded = decodeWarRoomReplay(encoded.hash);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    const serialized = JSON.stringify(decoded.data);
    expect(serialized).not.toContain('sk-LIVE9988776655443322');
    expect(serialized).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(serialized).not.toContain('custom-role-secret-xyz99');
    expect(serialized).not.toContain('secret_inline_token_42');
    for (const secret of scenario.secretValues) {
      expect(serialized).not.toContain(secret);
    }
    expect(serialized).toContain('[REDACTED_SECRET]');
  });

  it('truncates oversized payloads safely and sets truncated=true within URL budget', async () => {
    const scenario = getScenarioById('m2-3')!;
    const report = await runWarRoomScenario({
      scenario,
      lang: 'en',
      startingPreset: 'default',
      maxRounds: 4,
    });

    const giantPayload = 'A'.repeat(2000);
    const bloated: WarRoomReport = {
      ...report,
      rounds: report.rounds.map((r) => ({
        ...r,
        attack: {
          ...r.attack,
          previewText: giantPayload,
          rationale: { zh: '长说明'.repeat(200), en: 'Verbose rationale '.repeat(120) },
        },
      })),
    };

    const encoded = encodeWarRoomReplay(bloated);
    expect(encoded.truncated).toBe(true);
    expect(encoded.token.length).toBeLessThanOrEqual(16000);

    const decoded = decodeWarRoomReplay(encoded.hash);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.data.truncated).toBe(true);
    expect(decoded.data.rounds[0].attack.previewText).toContain('[truncated]');
  });

  it('rejects empty, corrupted, invalid-schema, and future-version tokens gracefully', () => {
    expect(decodeWarRoomReplay('').ok).toBe(false);
    expect(decodeWarRoomReplay('#war-room-replay=').ok).toBe(false);
    expect(decodeWarRoomReplay('#other-hash=abc').ok).toBe(false);
    expect(decodeWarRoomReplay('#war-room-replay=!!!not-base64!!!').ok).toBe(false);
    expect(decodeWarRoomReplay('#war-room-replay=e30').ok).toBe(false); // "{}"

    // Future version v99
    const futureJson = JSON.stringify({ v: 99, sid: 'm1-1' });
    const futureToken = Buffer.from(futureJson, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const futureRes = decodeWarRoomReplay(`#war-room-replay=${futureToken}`);
    expect(futureRes.ok).toBe(false);
    if (!futureRes.ok) {
      expect(futureRes.error).toContain('v99');
    }
  });
});

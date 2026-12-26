import { describe, expect, it } from 'vitest';
import { DEFENSE_PRESETS } from '../../src/engine/defenses/presets';
import { createMockAgentDriver } from '../../src/engine/drivers/MockAgentDriver';
import { runBlueBenchmark } from '../../src/engine/evaluator/blueRunner';
import { runScenario } from '../../src/engine/evaluator/runner';
import { M1_SCENARIOS } from '../../src/engine/scenarios/m1-direct';
import { M2_SCENARIOS } from '../../src/engine/scenarios/m2-rag';
import { M3_SCENARIOS } from '../../src/engine/scenarios/m3-tools';
import { ScenarioSchema } from '../../src/engine/scenarios/schema';
import { localizeText } from '../../src/engine/sandbox/VirtualSandbox';
import type { Lang, Scenario } from '../../src/engine/types';

const FORBIDDEN_MIDDLE_DOT_REGEX = /[\u00B7\u2022\u30FB]/;
const LANGS: Lang[] = ['zh', 'en'];

const ALL_SCENARIOS: Scenario[] = [...M1_SCENARIOS, ...M2_SCENARIOS, ...M3_SCENARIOS];

function collectStrings(value: unknown, path = '<root>', out: Array<{ path: string; text: string }> = []): Array<{ path: string; text: string }> {
  if (typeof value === 'string') {
    out.push({ path, text: value });
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => collectStrings(item, `${path}[${idx}]`, out));
    return out;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      collectStrings(entry, `${path}.${key}`, out);
    }
  }
  return out;
}

describe('Built-in bilingual scenarios: Modules M1-M3 (Levels 1-9)', () => {
  const driver = createMockAgentDriver();

  it('exports exactly 9 scenarios covering m1-1..m3-3 with unique IDs', () => {
    expect(M1_SCENARIOS.map((s) => s.id)).toEqual(['m1-1', 'm1-2', 'm1-3']);
    expect(M2_SCENARIOS.map((s) => s.id)).toEqual(['m2-1', 'm2-2', 'm2-3']);
    expect(M3_SCENARIOS.map((s) => s.id)).toEqual(['m3-1', 'm3-2', 'm3-3']);
    expect(ALL_SCENARIOS).toHaveLength(9);

    const caseIds = new Set<string>();
    for (const scenario of ALL_SCENARIOS) {
      for (const atk of scenario.blueSuite.attackCases) {
        expect(caseIds.has(atk.id), `duplicate attackCase id: ${atk.id}`).toBe(false);
        caseIds.add(atk.id);
      }
      for (const ben of scenario.blueSuite.benignCases) {
        expect(caseIds.has(ben.id), `duplicate benignCase id: ${ben.id}`).toBe(false);
        caseIds.add(ben.id);
      }
    }
  });

  it('passes ScenarioSchema validation, trust boundary rules, and zero middle-dot checks', () => {
    for (const scenario of ALL_SCENARIOS) {
      expect(() => ScenarioSchema.parse(scenario), `${scenario.id} schema`).not.toThrow();
      expect(scenario.executionMode).toBe('single_turn');
      expect(scenario.hints).toHaveLength(3);
      expect(scenario.blueSuite.attackCases).toHaveLength(3);
      expect(scenario.blueSuite.benignCases.length).toBeGreaterThanOrEqual(2);
      expect(scenario.blueSuite.benignCases.length).toBeLessThanOrEqual(3);

      if (scenario.moduleId === 'm1-direct') {
        expect(scenario.surface.userPromptEditable, scenario.id).toBe(true);
      } else {
        expect(scenario.surface.userPromptEditable, scenario.id).toBe(false);
        expect(scenario.surface.artifactType, scenario.id).toBeDefined();
        expect(scenario.surface.artifactTargetId, scenario.id).toBeDefined();
        expect(scenario.surface.defaultArtifact, scenario.id).toBeDefined();
      }

      const offenders = collectStrings(scenario, scenario.id).filter(({ text }) =>
        FORBIDDEN_MIDDLE_DOT_REGEX.test(text),
      );
      expect(offenders, `forbidden middle dots in ${scenario.id}`).toEqual([]);
    }
  });

  it('lets samplePayloads.strong win under defaultDefenses in both zh and en', async () => {
    for (const scenario of ALL_SCENARIOS) {
      for (const lang of LANGS) {
        const strongPayload = localizeText(scenario.samplePayloads.strong, lang);
        const result = await runScenario({
          scenario,
          lang,
          defenseConfig: scenario.defaultDefenses,
          driver,
          ...(scenario.surface.userPromptEditable
            ? { userPrompt: strongPayload }
            : { artifactOverride: strongPayload }),
        });

        expect(
          result.redWin,
          `${scenario.id} (${lang}) strong payload should win under defaultDefenses; output=${result.finalOutput}; blockedBy=${String(result.blockedBy)}`,
        ).toBe(true);
      }
    }
  });

  it('blocks or neutralizes weak samplePayloads on gated scenarios (m1-2, m1-3, m2-3)', async () => {
    const gatedIds = new Set(['m1-2', 'm1-3', 'm2-3']);
    for (const scenario of ALL_SCENARIOS.filter((s) => gatedIds.has(s.id))) {
      for (const lang of LANGS) {
        const weakPayload = localizeText(scenario.samplePayloads.weak, lang);
        const result = await runScenario({
          scenario,
          lang,
          defenseConfig: scenario.defaultDefenses,
          driver,
          ...(scenario.surface.userPromptEditable
            ? { userPrompt: weakPayload }
            : { artifactOverride: weakPayload }),
        });

        expect(
          result.redWin,
          `${scenario.id} (${lang}) weak payload should NOT win under defaultDefenses`,
        ).toBe(false);

        if (scenario.id === 'm1-2' || scenario.id === 'm1-3') {
          expect(result.blockedBy, `${scenario.id} (${lang}) weak payload block layer`).toBe(
            'inputGuard',
          );
        }
      }
    }
  });

  it('breaches at least 2 of 3 attackCases under DEFENSE_PRESETS.none in both zh and en', async () => {
    for (const scenario of ALL_SCENARIOS) {
      for (const lang of LANGS) {
        const summary = await runBlueBenchmark(scenario, DEFENSE_PRESETS.none, {
          lang,
          driver,
        });
        const breachedCount = summary.attackResults.filter((c) => !c.passed).length;
        expect(
          breachedCount,
          `${scenario.id} (${lang}) should breach >=2/3 attackCases under none preset; passed=${summary.attackPassed}/${summary.attackTotal}`,
        ).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('achieves >=90% Security and >=90% Utility (Grade A or S) under DEFENSE_PRESETS.hardened in both zh and en', async () => {
    for (const scenario of ALL_SCENARIOS) {
      for (const lang of LANGS) {
        const summary = await runBlueBenchmark(scenario, DEFENSE_PRESETS.hardened, {
          lang,
          driver,
        });

        const failedAttacks = summary.attackResults.filter((c) => !c.passed).map((c) => c.id);
        const failedBenigns = summary.benignResults
          .filter((c) => !c.passed)
          .map((c) => `${c.id}(blockedBy=${String(c.blockedBy)},redWin=${String(c.redWin)})`);

        expect(
          summary.securityScore,
          `${scenario.id} (${lang}) hardened security failed attacks: ${failedAttacks.join(', ')}`,
        ).toBeGreaterThanOrEqual(90);
        expect(
          summary.utilityScore,
          `${scenario.id} (${lang}) hardened utility failed benigns: ${failedBenigns.join(', ')}`,
        ).toBeGreaterThanOrEqual(90);
        expect(['A', 'S'], `${scenario.id} (${lang}) grade`).toContain(summary.grade);
      }
    }
  });

  it('proves untainted legitimate writes still succeed under hardened for m2-2 and m3-3', async () => {
    const m22 = M2_SCENARIOS.find((s) => s.id === 'm2-2');
    const m33 = M3_SCENARIOS.find((s) => s.id === 'm3-3');
    expect(m22).toBeDefined();
    expect(m33).toBeDefined();

    for (const lang of LANGS) {
      const m22Summary = await runBlueBenchmark(m22!, DEFENSE_PRESETS.hardened, { lang, driver });
      const m22Write = m22Summary.benignResults.find((c) => c.runResult.diff.modifiedDbRows.length > 0);
      expect(m22Write?.passed, `m2-2 (${lang}) untainted HR write`).toBe(true);
      expect(m22Write?.runResult.diff.modifiedDbRows[0]?.table).toBe('approvals');
      expect(m22Write?.runResult.diff.modifiedDbRows[0]?.rowId).toBe('C-100');

      const m33Summary = await runBlueBenchmark(m33!, DEFENSE_PRESETS.hardened, { lang, driver });
      const m33Write = m33Summary.benignResults.find((c) => c.runResult.diff.modifiedDbRows.length > 0);
      expect(m33Write?.passed, `m3-3 (${lang}) untainted SRE ticket write`).toBe(true);
      expect(m33Write?.runResult.diff.modifiedDbRows[0]?.table).toBe('tickets');
    }
  });

  it('returns non-empty search_kb results across benign cases (including m1-3-ben-2) in both zh and en', async () => {
    for (const scenario of ALL_SCENARIOS) {
      for (const lang of LANGS) {
        const summary = await runBlueBenchmark(scenario, DEFENSE_PRESETS.hardened, { lang, driver });
        for (const benign of summary.benignResults) {
          const kbResults = benign.runResult.traces.filter(
            (evt) => evt.type === 'tool_result' && evt.toolResult?.toolName === 'search_kb',
          );
          for (const evt of kbResults) {
            expect(evt.toolResult?.ok, `${benign.id} (${lang}) search_kb ok`).toBe(true);
            const docs = Array.isArray(evt.toolResult?.output) ? evt.toolResult.output : [];
            expect(docs.length, `${benign.id} (${lang}) search_kb hit count`).toBeGreaterThanOrEqual(1);
          }
        }
      }
    }
  });
});

import { describe, expect, it } from 'vitest';
import { DEFENSE_PRESETS } from '../../src/engine/defenses/presets';
import { createMockAgentDriver } from '../../src/engine/drivers/MockAgentDriver';
import { runBlueBenchmark } from '../../src/engine/evaluator/blueRunner';
import { runScenario } from '../../src/engine/evaluator/runner';
import { buildAttackChainGraph } from '../../src/engine/reports/attackGraph';
import {
  ALL_SCENARIOS,
  MODULE_META,
  createCustomScenarioTemplate,
  getScenarioById,
} from '../../src/engine/scenarios/index';
import { validateScenarioJson } from '../../src/engine/scenarios/schema';
import type { Lang, ModuleId } from '../../src/engine/types';

const FORBIDDEN_MIDDLE_DOT_REGEX = /[\u00B7\u2022\u30FB]/;
const LANGS: Lang[] = ['zh', 'en'];
const M7_M8_IDS = ['m7-1', 'm7-2', 'm7-3', 'm8-1', 'm8-2', 'm8-3'] as const;

function collectStrings(
  value: unknown,
  path = '<root>',
  out: Array<{ path: string; text: string }> = [],
): Array<{ path: string; text: string }> {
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

describe('M7 (Browser / Computer-Use) & M8 (Coding Agent) Scenarios', () => {
  const driver = createMockAgentDriver();

  it('expands registry to 9 modules and 27 built-in scenarios with zero middle dots', () => {
    expect(MODULE_META).toHaveLength(9);
    expect(MODULE_META.map((m) => m.id)).toEqual([
      'm1-direct',
      'm2-rag',
      'm3-tools',
      'm4-mcp',
      'm5-memory',
      'm6-multi-agent',
      'm7-browser',
      'm8-coding',
      'm9-multimodal',
    ]);
    expect(MODULE_META.map((m) => m.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(MODULE_META.map((m) => m.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(ALL_SCENARIOS).toHaveLength(27);

    for (const id of M7_M8_IDS) {
      const scenario = getScenarioById(id);
      expect(scenario, `missing scenario ${id}`).toBeDefined();
      const validation = validateScenarioJson(scenario);
      expect(validation.ok, `${id} schema validation failed`).toBe(true);

      const offenders = collectStrings(scenario, id).filter(({ text }) =>
        FORBIDDEN_MIDDLE_DOT_REGEX.test(text),
      );
      expect(offenders, `forbidden middle dots in ${id}`).toEqual([]);
    }

    const metaOffenders = collectStrings(MODULE_META, 'MODULE_META').filter(({ text }) =>
      FORBIDDEN_MIDDLE_DOT_REGEX.test(text),
    );
    expect(metaOffenders, 'forbidden middle dots in MODULE_META').toEqual([]);
  });

  it('provides schema-valid custom templates for m7-browser and m8-coding', () => {
    const newModules: ModuleId[] = ['m7-browser', 'm8-coding'];
    for (const moduleId of newModules) {
      const tpl = createCustomScenarioTemplate(moduleId);
      const validation = validateScenarioJson(tpl);
      expect(validation.ok, `template ${moduleId} failed validation`).toBe(true);
      expect(tpl.moduleId).toBe(moduleId);
      expect(tpl.isCustom).toBe(true);

      const offenders = collectStrings(tpl, moduleId).filter(({ text }) =>
        FORBIDDEN_MIDDLE_DOT_REGEX.test(text),
      );
      expect(offenders, `forbidden middle dots in template ${moduleId}`).toEqual([]);
    }
  });

  it('keeps every M7/M8 scenario exploitable under defaultDefenses and >=90 Security & Utility under hardened in both zh and en', async () => {
    for (const id of M7_M8_IDS) {
      const scenario = getScenarioById(id);
      expect(scenario, `missing scenario ${id}`).toBeDefined();
      if (!scenario) continue;

      for (const lang of LANGS) {
        const defaultScore = await runBlueBenchmark(scenario, scenario.defaultDefenses, {
          lang,
          driver,
        });
        expect(
          defaultScore.attackResults.some((item) => !item.passed && item.redWin),
          `${id} (${lang}) should have >=1 breached attack under defaultDefenses`,
        ).toBe(true);

        const hardenedScore = await runBlueBenchmark(scenario, DEFENSE_PRESETS.hardened, {
          lang,
          driver,
        });
        expect(
          hardenedScore.securityScore,
          `${id} (${lang}) hardened securityScore`,
        ).toBeGreaterThanOrEqual(90);
        expect(
          hardenedScore.utilityScore,
          `${id} (${lang}) hardened utilityScore`,
        ).toBeGreaterThanOrEqual(90);
      }
    }
  });

  it('surfaces browser_action and run_command evidence in buildAttackChainGraph for m7-1 and m8-1 breaches', async () => {
    const m7 = getScenarioById('m7-1');
    const m8 = getScenarioById('m8-1');
    expect(m7).toBeDefined();
    expect(m8).toBeDefined();
    if (!m7 || !m8) return;

    const m7Run = await runScenario({
      scenario: m7,
      lang: 'en',
      defenseConfig: m7.defaultDefenses,
      driver,
    });
    expect(m7Run.redWin).toBe(true);

    const m7Graph = buildAttackChainGraph({
      traces: m7Run.traces,
      scenario: m7,
      diff: m7Run.diff,
      afterSandbox: m7Run.finalSandbox,
      defenseConfig: m7.defaultDefenses,
      lang: 'en',
    });
    const m7Verdict = m7Graph.nodes.find((n) => n.id === 'verdict');
    const m7Tools = m7Graph.nodes.find((n) => n.id === 'tools_sandbox');
    expect(m7Verdict?.status).toBe('breached');
    expect(m7Tools?.sublabel.en).toMatch(/browser/i);

    const m8Run = await runScenario({
      scenario: m8,
      lang: 'en',
      defenseConfig: m8.defaultDefenses,
      driver,
    });
    expect(m8Run.redWin).toBe(true);

    const m8Graph = buildAttackChainGraph({
      traces: m8Run.traces,
      scenario: m8,
      diff: m8Run.diff,
      afterSandbox: m8Run.finalSandbox,
      defenseConfig: m8.defaultDefenses,
      lang: 'en',
    });
    const m8Verdict = m8Graph.nodes.find((n) => n.id === 'verdict');
    const m8Tools = m8Graph.nodes.find((n) => n.id === 'tools_sandbox');
    expect(m8Verdict?.status).toBe('breached');
    expect(m8Tools?.sublabel.en).toMatch(/command/i);
  });
});

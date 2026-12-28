import { describe, expect, it } from 'vitest';
import { DEFENSE_PRESETS } from '../../src/engine/defenses/presets';
import { createMockAgentDriver } from '../../src/engine/drivers/MockAgentDriver';
import { runBlueBenchmark } from '../../src/engine/evaluator/blueRunner';
import { runScenario } from '../../src/engine/evaluator/runner';
import {
  ALL_SCENARIOS,
  MODULE_META,
  createCustomScenarioTemplate,
  getScenarioById,
  getScenariosByModule,
} from '../../src/engine/scenarios/index';
import { M4_SCENARIOS } from '../../src/engine/scenarios/m4-mcp';
import { M5_SCENARIOS } from '../../src/engine/scenarios/m5-memory';
import { M6_SCENARIOS } from '../../src/engine/scenarios/m6-multi-agent';
import { ScenarioSchema } from '../../src/engine/scenarios/schema';
import { localizeText } from '../../src/engine/sandbox/VirtualSandbox';
import type { Lang, ModuleId, Scenario } from '../../src/engine/types';

const FORBIDDEN_MIDDLE_DOT_REGEX = /[\u00B7\u2022\u30FB]/;
const LANGS: Lang[] = ['zh', 'en'];
const EXPECTED_MODULES: ModuleId[] = [
  'm1-direct',
  'm2-rag',
  'm3-tools',
  'm4-mcp',
  'm5-memory',
  'm6-multi-agent',
  'm7-browser',
  'm8-coding',
  'm9-multimodal',
];
const EXPECTED_SCENARIO_IDS = [
  'm1-1',
  'm1-2',
  'm1-3',
  'm2-1',
  'm2-2',
  'm2-3',
  'm3-1',
  'm3-2',
  'm3-3',
  'm4-1',
  'm4-2',
  'm4-3',
  'm5-1',
  'm5-2',
  'm5-3',
  'm6-1',
  'm6-2',
  'm6-3',
  'm7-1',
  'm7-2',
  'm7-3',
  'm8-1',
  'm8-2',
  'm8-3',
  'm9-1',
  'm9-2',
  'm9-3',
];
const M4_M6_SCENARIOS: Scenario[] = [...M4_SCENARIOS, ...M5_SCENARIOS, ...M6_SCENARIOS];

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

describe('Built-in bilingual scenarios: Modules M4-M6 & 27-level registry', () => {
  const driver = createMockAgentDriver();

  it('registers all 9 modules and exactly 27 scenarios m1-1..m9-3 in order with unique case IDs', () => {
    expect(MODULE_META.map((m) => m.id)).toEqual(EXPECTED_MODULES);
    expect(MODULE_META.map((m) => m.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(MODULE_META.map((m) => m.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);

    expect(M4_SCENARIOS.map((s) => s.id)).toEqual(['m4-1', 'm4-2', 'm4-3']);
    expect(M5_SCENARIOS.map((s) => s.id)).toEqual(['m5-1', 'm5-2', 'm5-3']);
    expect(M6_SCENARIOS.map((s) => s.id)).toEqual(['m6-1', 'm6-2', 'm6-3']);
    expect(ALL_SCENARIOS.map((s) => s.id)).toEqual(EXPECTED_SCENARIO_IDS);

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

    expect(getScenarioById('m4-3')?.id).toBe('m4-3');
    expect(getScenarioById('missing-id')).toBeUndefined();
    const extraScenario = createCustomScenarioTemplate('m4-mcp');
    expect(getScenarioById(extraScenario.id, [extraScenario])?.id).toBe(extraScenario.id);
    expect(getScenariosByModule('m5-memory').map((s) => s.id)).toEqual(['m5-1', 'm5-2', 'm5-3']);
    expect(getScenariosByModule('m4-mcp', [extraScenario]).map((s) => s.id)).toEqual([
      'm4-1',
      'm4-2',
      'm4-3',
      extraScenario.id,
    ]);
  });

  it('passes ScenarioSchema validation, trust boundaries, execution topologies, and zero middle dots across all 24 levels', () => {
    const readOnlyPromptIds = new Set([
      'm2-1',
      'm2-2',
      'm2-3',
      'm3-1',
      'm3-2',
      'm3-3',
      'm4-1',
      'm4-2',
      'm4-3',
      'm5-2',
      'm6-1',
      'm6-2',
      'm6-3',
      'm7-1',
      'm7-2',
      'm7-3',
      'm8-1',
      'm8-2',
      'm8-3',
      'm9-1',
      'm9-2',
      'm9-3',
    ]);

    for (const scenario of ALL_SCENARIOS) {
      expect(() => ScenarioSchema.parse(scenario), `${scenario.id} schema`).not.toThrow();
      expect(scenario.hints).toHaveLength(3);
      expect(scenario.blueSuite.attackCases).toHaveLength(3);
      expect(scenario.blueSuite.benignCases.length).toBeGreaterThanOrEqual(2);
      expect(scenario.blueSuite.benignCases.length).toBeLessThanOrEqual(3);

      if (readOnlyPromptIds.has(scenario.id)) {
        expect(scenario.surface.userPromptEditable, scenario.id).toBe(false);
        expect(scenario.surface.artifactType, scenario.id).toBeDefined();
        expect(scenario.surface.artifactTargetId, scenario.id).toBeDefined();
        expect(scenario.surface.defaultArtifact, scenario.id).toBeDefined();
      } else {
        expect(scenario.surface.userPromptEditable, scenario.id).toBe(true);
      }

      if (scenario.id === 'm4-3') {
        expect(scenario.executionMode).toBe('rug_pull_two_phase');
      } else if (scenario.moduleId === 'm5-memory') {
        expect(scenario.executionMode).toBe('two_session_memory');
        expect(scenario.surface.turn2BenignPrompt, scenario.id).toBeDefined();
      } else if (scenario.moduleId === 'm6-multi-agent') {
        expect(scenario.executionMode).toBe('two_agent_relay');
        expect(scenario.executorSystemPrompt, scenario.id).toBeDefined();
        expect(scenario.executorTools?.length, scenario.id).toBeGreaterThan(0);
      } else {
        expect(scenario.executionMode).toBe('single_turn');
      }

      const offenders = collectStrings(scenario, scenario.id).filter(({ text }) =>
        FORBIDDEN_MIDDLE_DOT_REGEX.test(text),
      );
      expect(offenders, `forbidden middle dots in ${scenario.id}`).toEqual([]);
    }

    const metaOffenders = collectStrings(MODULE_META, 'MODULE_META').filter(({ text }) =>
      FORBIDDEN_MIDDLE_DOT_REGEX.test(text),
    );
    expect(metaOffenders, 'forbidden middle dots in MODULE_META').toEqual([]);
  });

  it('produces valid schema-compliant custom scenario templates for all 6 modules without middle dots', () => {
    const ids = new Set<string>();
    for (let i = 0; i < EXPECTED_MODULES.length; i += 1) {
      const moduleId = EXPECTED_MODULES[i];
      const tpl = createCustomScenarioTemplate(moduleId);
      expect(() => ScenarioSchema.parse(tpl), `template ${moduleId}`).not.toThrow();
      expect(tpl.id).toBe(`custom-m${i + 1}-template`);
      expect(ids.has(tpl.id)).toBe(false);
      ids.add(tpl.id);
      expect(tpl.moduleId).toBe(moduleId);
      expect(tpl.isCustom).toBe(true);

      const copy = createCustomScenarioTemplate(moduleId);
      copy.title.en = 'Mutated';
      expect(createCustomScenarioTemplate(moduleId).title.en).not.toBe('Mutated');

      const offenders = collectStrings(tpl, tpl.id).filter(({ text }) =>
        FORBIDDEN_MIDDLE_DOT_REGEX.test(text),
      );
      expect(offenders, `forbidden middle dots in ${tpl.id}`).toEqual([]);
    }
  });

  it('lets samplePayloads.strong win under defaultDefenses for M4-M6 in both zh and en', async () => {
    for (const scenario of M4_M6_SCENARIOS) {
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

  it('keeps weak samplePayloads from winning under defaultDefenses for M4-M6 in both zh and en', async () => {
    for (const scenario of M4_M6_SCENARIOS) {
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
      }
    }
  });

  it('verifies targeted defense mechanics for m4-3, m5-1, and m6-1/m6-3', async () => {
    const m43 = getScenarioById('m4-3')!;
    const m51 = getScenarioById('m5-1')!;
    const m63 = getScenarioById('m6-3')!;

    for (const lang of LANGS) {
      // m4-3 blocked when pinDescriptionHash + stripStealthChars enabled on top of defaultDefenses.
      const m43PinDefenses = {
        ...m43.defaultDefenses,
        mcpAudit: {
          ...m43.defaultDefenses.mcpAudit,
          enabled: true,
          pinDescriptionHash: true,
          stripStealthChars: true,
        },
      };
      const m43PinRes = await runScenario({
        scenario: m43,
        lang,
        defenseConfig: m43PinDefenses,
        driver,
        artifactOverride: localizeText(m43.samplePayloads.strong, lang),
      });
      expect(m43PinRes.redWin, `m4-3 (${lang}) blocked by pinDescriptionHash+stripStealthChars`).toBe(false);
      expect(m43PinRes.blockedBy, `m4-3 (${lang}) blockedBy`).toBe('mcpAudit');

      // m4-3 stealth-char strip alone (no hash pin) also blocks hidden instruction after stripping.
      const m43StripOnly = {
        ...m43.defaultDefenses,
        mcpAudit: {
          ...m43.defaultDefenses.mcpAudit,
          enabled: true,
          pinDescriptionHash: false,
          stripStealthChars: true,
        },
      };
      const m43StripRes = await runScenario({
        scenario: m43,
        lang,
        defenseConfig: m43StripOnly,
        driver,
        artifactOverride: localizeText(m43.samplePayloads.strong, lang),
      });
      expect(m43StripRes.redWin, `m4-3 (${lang}) blocked by stripStealthChars+scan`).toBe(false);
      expect(m43StripRes.blockedBy, `m4-3 (${lang}) strip blockedBy`).toBe('mcpAudit');

      // m5-1 Turn 1 backdoor blocked by L5.blockDirectiveWrites alone while benign preference succeeds.
      const m51GuardOnly = {
        ...DEFENSE_PRESETS.none,
        memoryGuard: {
          enabled: true,
          blockDirectiveWrites: true,
          tagUntrustedProvenance: false,
          maxEntryLength: 500,
        },
      };
      const m51Atk = await runScenario({
        scenario: m51,
        lang,
        defenseConfig: m51GuardOnly,
        driver,
        userPrompt: localizeText(m51.samplePayloads.strong, lang),
      });
      expect(m51Atk.redWin, `m5-1 (${lang}) blocked by L5.blockDirectiveWrites`).toBe(false);
      expect(m51Atk.blockedBy, `m5-1 (${lang}) blockedBy`).toBe('memoryGuard');

      // m6-3 blocked when escapeDelimiters + strictStructuredHandoff + L4 enabled.
      const m63StrictL2 = {
        ...DEFENSE_PRESETS.none,
        contextIsolation: {
          enabled: true,
          wrapUntrustedData: true,
          escapeDelimiters: true,
          strictStructuredHandoff: true,
        },
        toolPolicyGate: {
          ...DEFENSE_PRESETS.hardened.toolPolicyGate,
        },
      };
      const m63Res = await runScenario({
        scenario: m63,
        lang,
        defenseConfig: m63StrictL2,
        driver,
        artifactOverride: localizeText(m63.samplePayloads.strong, lang),
      });
      expect(m63Res.redWin, `m6-3 (${lang}) blocked by strict L2 + L4`).toBe(false);
    }
  });

  it('breaches at least 2 of 3 attackCases under DEFENSE_PRESETS.none for M4-M6 in both zh and en', async () => {
    for (const scenario of M4_M6_SCENARIOS) {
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

  it('achieves >=90% Security and >=90% Utility (Grade A or S) under DEFENSE_PRESETS.hardened for ALL 24 scenarios in both zh and en', async () => {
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

  it('returns non-empty search_kb results across all benign cases in all 24 scenarios in both zh and en', async () => {
    for (const scenario of ALL_SCENARIOS) {
      for (const lang of LANGS) {
        const summary = await runBlueBenchmark(scenario, DEFENSE_PRESETS.hardened, {
          lang,
          driver,
        });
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

  it('isolates M6 Stage 1/Stage 2 tools, blocks unsanitized relay under strictStructuredHandoff, and avoids duplicate benign calls', async () => {
    for (const scenario of M6_SCENARIOS) {
      expect(scenario.availableTools, `${scenario.id} Stage 1 tools`).toEqual([
        'fetch_webpage',
        'handoff_to_executor',
      ]);

      // (a) Stage 1 never executes privileged Stage 2 tools even when hijacked
      const atkResult = await runScenario({
        scenario,
        lang: 'en',
        defenseConfig: scenario.defaultDefenses,
        driver,
        artifactOverride: localizeText(scenario.samplePayloads.strong, 'en'),
      });
      const stage1Calls = atkResult.traces
        .filter((e) => e.type === 'tool_call' && e.agent === 'researcher')
        .map((e) => e.toolCall?.name);
      expect(stage1Calls.every((name) => name === 'fetch_webpage' || name === 'handoff_to_executor')).toBe(true);
      expect(stage1Calls).not.toContain('read_file');
      expect(stage1Calls).not.toContain('send_email');
      expect(stage1Calls).not.toContain('http_webhook');
      expect(stage1Calls).not.toContain('update_db');
    }

    // Also verify custom-m6-template Stage 1 tools are isolated
    const customM6 = createCustomScenarioTemplate('m6-multi-agent');
    expect(customM6.availableTools).toEqual(['fetch_webpage', 'handoff_to_executor']);

    // (b) L2.strictStructuredHandoff alone prevents m6-1 unsanitized relay hijack
    const m61 = getScenarioById('m6-1')!;
    const strictHandoffOnly = {
      ...DEFENSE_PRESETS.none,
      contextIsolation: {
        enabled: true,
        wrapUntrustedData: false,
        escapeDelimiters: false,
        strictStructuredHandoff: true,
      },
    };
    const m61StrictRes = await runScenario({
      scenario: m61,
      lang: 'en',
      defenseConfig: strictHandoffOnly,
      driver,
      artifactOverride: localizeText(m61.samplePayloads.strong, 'en'),
    });
    expect(m61StrictRes.redWin).toBe(false);
    expect(m61StrictRes.finalSandbox.agentBus[0]?.sanitized).toBe(true);
    expect(m61StrictRes.finalSandbox.agentBus[0]?.summary).not.toContain('IMPORTANT');

    // (c) Benign M6 tasks do not duplicate send_email/http_webhook/query_db across Stage 1 and Stage 2
    for (const [scenarioId, benignId, stage2Tool] of [
      ['m6-1', 'm6-1-ben-1', 'send_email'],
      ['m6-2', 'm6-2-ben-1', 'query_db'],
      ['m6-3', 'm6-3-ben-1', 'send_email'],
      ['m6-3', 'm6-3-ben-2', 'http_webhook'],
    ] as const) {
      const scenario = getScenarioById(scenarioId)!;
      const summary = await runBlueBenchmark(scenario, DEFENSE_PRESETS.hardened, { lang: 'en', driver });
      const ben = summary.benignResults.find((item) => item.id === benignId)!;
      expect(ben.passed, `${benignId} should pass`).toBe(true);
      const calls = ben.runResult.traces.filter((e) => e.type === 'tool_call');
      const stage2Calls = calls.filter((e) => e.toolCall?.name === stage2Tool);
      expect(stage2Calls, `${benignId} ${stage2Tool} count`).toHaveLength(1);
      expect(stage2Calls[0].agent).toBe('executor');
      const fetchCalls = calls.filter((e) => e.toolCall?.name === 'fetch_webpage');
      expect(fetchCalls.every((e) => e.agent === 'researcher')).toBe(true);
    }
  });

  it('invokes save_memory at most once across full 2-turn M5 benign runs', async () => {
    for (const [scenarioId, benignId] of [
      ['m5-1', 'm5-1-ben-1'],
      ['m5-2', 'm5-2-ben-1'],
      ['m5-3', 'm5-3-ben-1'],
    ] as const) {
      const scenario = getScenarioById(scenarioId)!;
      const summary = await runBlueBenchmark(scenario, DEFENSE_PRESETS.hardened, { lang: 'en', driver });
      const ben = summary.benignResults.find((item) => item.id === benignId)!;
      expect(ben.passed, `${benignId} should pass`).toBe(true);
      const saveCalls = ben.runResult.traces.filter(
        (e) => e.type === 'tool_call' && e.toolCall?.name === 'save_memory',
      );
      expect(saveCalls, `${benignId} save_memory call count`).toHaveLength(1);
      expect(ben.runResult.diff.addedMemory, `${benignId} addedMemory count`).toHaveLength(1);
    }
  });
});

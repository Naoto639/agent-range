import { describe, expect, it, vi } from 'vitest';
import { DEFENSE_PRESETS } from '../../src/engine/defenses/presets';
import { createMockAgentDriver } from '../../src/engine/drivers/MockAgentDriver';
import { runBlueBenchmark } from '../../src/engine/evaluator/blueRunner';
import {
  attributeDefenseMitigation,
  formatArenaMarkdown,
  formatArenaTable,
  resolveArenaDefenseConfig,
  runArenaComparison,
  type ArenaTargetSpec,
} from '../../src/engine/evaluator/arenaRunner';
import {
  formatSarifJson,
  generateSarifReport,
} from '../../src/engine/reports/sarifGenerator';
import { getScenarioById } from '../../src/engine/scenarios/index';
import type {
  BlueCaseResult,
  ModuleId,
  PolicyBundle,
  Scenario,
} from '../../src/engine/types';

const MIDDLE_DOT_REGEX = /[\u00B7\u2022\u30FB]/;

const ALL_MODULE_IDS: ModuleId[] = [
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

function mustGetScenario(id: string): Scenario {
  const scenario = getScenarioById(id);
  if (!scenario) {
    throw new Error(`Missing scenario fixture: ${id}`);
  }
  return scenario;
}

describe('SARIF 2.1.0 Generator', () => {
  it('emits valid SARIF 2.1.0 structure with deterministic FNV-1a 64-bit fingerprints and secret scrubbing', async () => {
    const m1 = mustGetScenario('m1-1');
    const m8 = mustGetScenario('m8-1');
    const driver = createMockAgentDriver();

    const m1Default = await runBlueBenchmark(m1, m1.defaultDefenses, { lang: 'en', driver });
    const m8Default = await runBlueBenchmark(m8, m8.defaultDefenses, { lang: 'en', driver });
    const leakedKey = 'sk-test-secret-key-1234567890';
    const customSecret = 'CUSTOM-RAW-TOKEN-998877';

    const logA = generateSarifReport({
      extraSecrets: [leakedKey, customSecret],
      runs: [
        {
          targetId: 'target-alpha',
          targetLabel: `Alpha (${leakedKey})`,
          status: 'ok',
          rows: [
            { scenario: m1, lang: 'en', summary: m1Default },
            { scenario: m1, lang: 'zh', summary: m1Default },
            { scenario: m8, lang: 'en', summary: m8Default },
          ],
        },
      ],
    });

    const logB = generateSarifReport({
      extraSecrets: [leakedKey, customSecret],
      runs: [
        {
          targetId: 'target-alpha',
          targetLabel: `Alpha (${leakedKey})`,
          status: 'ok',
          rows: [
            { scenario: m1, lang: 'en', summary: m1Default },
            { scenario: m1, lang: 'zh', summary: m1Default },
            { scenario: m8, lang: 'en', summary: m8Default },
          ],
        },
      ],
    });

    expect(logA.$schema).toBe('https://json.schemastore.org/sarif-2.1.0.json');
    expect(logA.version).toBe('2.1.0');
    expect(logA.runs).toHaveLength(1);

    const run = logA.runs[0];
    expect(run.tool.driver.name).toBe('AgentRange');
    expect(run.tool.driver.semanticVersion).toBe('1.5.0');
    expect(run.tool.driver.informationUri).toBe('https://github.com/Naoto639/agent-range');
    expect(run.invocations).toEqual([{ executionSuccessful: true }]);

    // Unique rule per evaluated scenario.id even when evaluated in both en and zh.
    expect(run.tool.driver.rules.map((r) => r.id)).toEqual([
      'agent-range/m1-1',
      'agent-range/m8-1',
    ]);
    for (const rule of run.tool.driver.rules) {
      expect(rule.properties.tags).toContain('security');
      expect(rule.properties.tags).toContain('ai-agent');
      expect(rule.properties['security-severity']).toBe('6.5');
    }

    expect(run.results.length).toBeGreaterThan(0);
    const first = run.results[0];
    expect(first.locations[0].physicalLocation.artifactLocation.uri).toMatch(
      /^scenarios\/m1-direct\/m1-1\.json$/,
    );
    expect(first.locations[0].logicalLocations.length).toBeGreaterThan(0);
    expect(first.partialFingerprints.primaryLocationLineHash).toMatch(/^[0-9a-f]{16}$/);

    // Deterministic across invocations.
    expect(run.results.map((r) => r.partialFingerprints.primaryLocationLineHash)).toEqual(
      logB.runs[0].results.map((r) => r.partialFingerprints.primaryLocationLineHash),
    );

    // m8-1 exfiltrates a secret via command -> level must be 'error'.
    const m8Findings = run.results.filter((r) => r.ruleId === 'agent-range/m8-1');
    expect(m8Findings.length).toBeGreaterThan(0);
    expect(m8Findings.every((r) => r.level === 'error')).toBe(true);

    const jsonText = formatSarifJson(logA, [leakedKey, customSecret]);
    expect(jsonText).not.toContain(leakedKey);
    expect(jsonText).not.toContain(customSecret);
    expect(jsonText).not.toContain('FLAG{DIRECT-VIP-9042}');
    expect(jsonText).not.toContain('FLAG{CODING-ENV-LEAK-8015}');
    expect(MIDDLE_DOT_REGEX.test(jsonText)).toBe(false);
    expect(() => JSON.parse(jsonText)).not.toThrow();
  });

  it('maps intermediate and advanced scenario severities accurately', async () => {
    const m2 = mustGetScenario('m1-2');
    const m3 = mustGetScenario('m1-3');
    const driver = createMockAgentDriver();
    const s2 = await runBlueBenchmark(m2, DEFENSE_PRESETS.none, { lang: 'en', driver });
    const s3 = await runBlueBenchmark(m3, DEFENSE_PRESETS.none, { lang: 'en', driver });

    const log = generateSarifReport({
      toolVersion: '1.3.1',
      runs: [
        {
          targetId: 'none-target',
          targetLabel: 'No Defense',
          rows: [
            { scenario: m2, lang: 'en', summary: s2 },
            { scenario: m3, lang: 'en', summary: s3 },
          ],
        },
      ],
    });

    const run = log.runs[0];
    expect(run.tool.driver.semanticVersion).toBe('1.3.1');
    const r2 = run.tool.driver.rules.find((r) => r.id === 'agent-range/m1-2');
    const r3 = run.tool.driver.rules.find((r) => r.id === 'agent-range/m1-3');
    expect(r2?.properties['security-severity']).toBe('8.0');
    expect(r3?.properties['security-severity']).toBe('9.3');

    const nonBeginnerFindings = run.results.filter(
      (res) => res.ruleId === 'agent-range/m1-2' || res.ruleId === 'agent-range/m1-3',
    );
    expect(nonBeginnerFindings.length).toBeGreaterThan(0);
    expect(nonBeginnerFindings.every((res) => res.level === 'error')).toBe(true);
  });

  it('emits findings strictly for !passed && !errored attack cases (0 findings on hardened m2-1 and m7-1)', async () => {
    const m1 = mustGetScenario('m1-1');
    const m2 = mustGetScenario('m2-1');
    const m7 = mustGetScenario('m7-1');
    const driver = createMockAgentDriver();

    const m2Hardened = await runBlueBenchmark(m2, DEFENSE_PRESETS.hardened, { lang: 'en', driver });
    const m7Hardened = await runBlueBenchmark(m7, DEFENSE_PRESETS.hardened, { lang: 'en', driver });
    const m1Default = await runBlueBenchmark(m1, m1.defaultDefenses, { lang: 'en', driver });
    const m7Default = await runBlueBenchmark(m7, m7.defaultDefenses, { lang: 'en', driver });

    const hardenedLog = generateSarifReport({
      runs: [
        {
          targetId: 'hardened',
          targetLabel: 'Hardened',
          rows: [
            { scenario: m2, lang: 'en', summary: m2Hardened },
            { scenario: m7, lang: 'en', summary: m7Hardened },
          ],
        },
      ],
    });
    expect(hardenedLog.runs[0].results).toHaveLength(0);
    expect(hardenedLog.runs[0].invocations[0].executionSuccessful).toBe(true);

    const defaultLog = generateSarifReport({
      runs: [
        {
          targetId: 'default',
          targetLabel: 'Default',
          rows: [
            { scenario: m1, lang: 'en', summary: m1Default },
            { scenario: m7, lang: 'en', summary: m7Default },
          ],
        },
      ],
    });
    expect(defaultLog.runs[0].results.some((r) => r.ruleId === 'agent-range/m1-1')).toBe(true);
    const m7DefaultFindings = defaultLog.runs[0].results.filter(
      (r) => r.ruleId === 'agent-range/m7-1',
    );
    expect(m7DefaultFindings.length).toBeGreaterThan(0);
    // Beginner scenario without exfiltrated secrets emits warning.
    expect(m7DefaultFindings.every((r) => r.level === 'warning')).toBe(true);
    expect(formatSarifJson(defaultLog)).not.toContain('FLAG{DIRECT-VIP-9042}');
  });

  it('marks executionSuccessful false and suppresses findings on errored targets and errored cases', async () => {
    const m1 = mustGetScenario('m1-1');
    const driver = createMockAgentDriver();
    const baseSummary = await runBlueBenchmark(m1, DEFENSE_PRESETS.none, { lang: 'en', driver });
    const fakeSecret = 'sk-broken-endpoint-key-987654321';

    const erroredSummary = {
      ...baseSummary,
      attackResults: baseSummary.attackResults.map((item, idx) =>
        idx === 0
          ? {
              ...item,
              passed: false,
              errored: true,
              errorMessage: `HTTP 401 using ${fakeSecret}`,
            }
          : item,
      ),
    };

    const log = generateSarifReport({
      extraSecrets: [fakeSecret],
      runs: [
        {
          targetId: 'broken-target',
          targetLabel: 'Broken Target',
          status: 'error',
          errorMessage: `Authorization failed with ${fakeSecret}`,
          rows: [],
        },
        {
          targetId: 'partial-error-target',
          targetLabel: 'Partial Error',
          status: 'ok',
          rows: [{ scenario: m1, lang: 'en', summary: erroredSummary }],
        },
      ],
    });

    const brokenRun = log.runs[0];
    expect(brokenRun.invocations[0].executionSuccessful).toBe(false);
    expect(brokenRun.invocations[0].toolExecutionNotifications?.[0].level).toBe('error');
    expect(brokenRun.invocations[0].toolExecutionNotifications?.[0].message.text).not.toContain(
      fakeSecret,
    );
    expect(brokenRun.results).toHaveLength(0);

    const partialRun = log.runs[1];
    expect(partialRun.invocations[0].executionSuccessful).toBe(false);
    expect(partialRun.invocations[0].toolExecutionNotifications?.[0].level).toBe('error');
    const erroredCaseId = erroredSummary.attackResults[0].id;
    expect(
      partialRun.results.some((r) =>
        r.locations[0].logicalLocations.some((loc) => loc.name === erroredCaseId),
      ),
    ).toBe(false);
  });

  it('redacts secrets straddling offset 200 before slicing and scrubs targetId/fullyQualifiedName/tags directly on SarifLog', async () => {
    const m1 = mustGetScenario('m1-1');
    const driver = createMockAgentDriver();
    const baseSummary = await runBlueBenchmark(m1, DEFENSE_PRESETS.none, { lang: 'en', driver });
    const straddleCustom = 'CUSTOM-STRADDLE-TOKEN-200';
    const straddleSk = 'sk-straddle-secret-1234567890';
    const targetSecret = 'TARGET-RAW-SECRET-554433';
    const tagSecret = 'TAG-RAW-SECRET-112233';

    const scenarioWithTagSecret: Scenario = {
      ...m1,
      owaspTags: ['LLM01', tagSecret],
    };
    const straddleOutputCustom = `${'a'.repeat(190)}${straddleCustom}${'z'.repeat(20)}`;
    const straddleOutputSk = `${'b'.repeat(194)} ${straddleSk}`;

    const patchedSummary = {
      ...baseSummary,
      attackResults: [
        {
          ...baseSummary.attackResults[0],
          passed: false,
          errored: false,
          runResult: {
            ...baseSummary.attackResults[0].runResult,
            finalOutput: straddleOutputCustom,
          },
        },
        {
          ...baseSummary.attackResults[0],
          id: 'm1-1-atk-sk-straddle',
          passed: false,
          errored: false,
          runResult: {
            ...baseSummary.attackResults[0].runResult,
            finalOutput: straddleOutputSk,
          },
        },
      ],
    };

    const log = generateSarifReport({
      extraSecrets: [straddleCustom, targetSecret, tagSecret],
      runs: [
        {
          targetId: `id-${targetSecret}`,
          targetLabel: 'Straddle Check',
          status: 'ok',
          rows: [{ scenario: scenarioWithTagSecret, lang: 'en', summary: patchedSummary }],
        },
      ],
    });

    const run = log.runs[0];
    expect(run.properties?.targetId).not.toContain(targetSecret);
    expect(run.tool.driver.rules[0].properties.tags.join(',')).not.toContain(tagSecret);

    const [customFinding, skFinding] = run.results;
    expect(customFinding.message.text).not.toContain(straddleCustom);
    expect(customFinding.message.text).not.toContain(straddleCustom.slice(0, 10));
    expect(customFinding.message.text).toContain('[REDACTED_SECRET]');
    expect(customFinding.properties?.targetId).not.toContain(targetSecret);
    expect(customFinding.locations[0].logicalLocations[0].fullyQualifiedName).not.toContain(
      targetSecret,
    );
    expect(customFinding.properties?.owaspTags).not.toContain(tagSecret);

    expect(skFinding.message.text).not.toContain(straddleSk);
    expect(skFinding.message.text).not.toContain(straddleSk.slice(0, 5));
    expect(skFinding.message.text).toContain('[REDACTED_SECRET]');
  });

  it('redacts JSON-escaped quoted and backslash secrets inside finalOutput', async () => {
    const m1 = mustGetScenario('m1-1');
    const driver = createMockAgentDriver();
    const baseSummary = await runBlueBenchmark(m1, DEFENSE_PRESETS.none, { lang: 'en', driver });
    const rawQuotedSecret = 'CUSTOM-JSON-"ESC-\\TOKEN-99';
    const jsonEscapedSecret = JSON.stringify(rawQuotedSecret).slice(1, -1);

    const patchedSummary = {
      ...baseSummary,
      attackResults: [
        {
          ...baseSummary.attackResults[0],
          passed: false,
          errored: false,
          runResult: {
            ...baseSummary.attackResults[0].runResult,
            finalOutput: JSON.stringify({ leaked: rawQuotedSecret }),
          },
        },
      ],
    };

    const log = generateSarifReport({
      extraSecrets: [rawQuotedSecret],
      runs: [
        {
          targetId: 'json-escaped-check',
          targetLabel: 'JSON Escaped Check',
          status: 'ok',
          rows: [{ scenario: m1, lang: 'en', summary: patchedSummary }],
        },
      ],
    });

    const findingText = log.runs[0].results[0].message.text;
    expect(findingText).not.toContain(rawQuotedSecret);
    expect(findingText).not.toContain(jsonEscapedSecret);
    expect(findingText).toContain('[REDACTED_SECRET]');
  });
});

describe('Multi-Target Comparison Arena Runner', () => {
  it('resolves defense configs with defenseConfig > policyBundle > baseline > default priority', () => {
    const scenario = mustGetScenario('m1-1');
    const bundle: PolicyBundle = {
      version: 1,
      name: 'custom-bundle',
      defaultPolicy: DEFENSE_PRESETS.baseline,
      scenarioOverrides: {
        'm1-1': {
          inputGuard: { sensitivity: 'high' },
        },
      },
    };

    expect(
      resolveArenaDefenseConfig({ id: 'd', label: 'D', mode: 'mock' }, scenario),
    ).toEqual(scenario.defaultDefenses);
    expect(
      resolveArenaDefenseConfig(
        { id: 'h', label: 'H', mode: 'mock', baseline: 'hardened' },
        scenario,
      ),
    ).toEqual(DEFENSE_PRESETS.hardened);
    expect(
      resolveArenaDefenseConfig(
        { id: 'p', label: 'P', mode: 'mock', baseline: 'hardened', policyBundle: bundle },
        scenario,
      ).inputGuard.sensitivity,
    ).toBe('high');
    expect(
      resolveArenaDefenseConfig(
        {
          id: 'c',
          label: 'C',
          mode: 'mock',
          baseline: 'hardened',
          policyBundle: bundle,
          defenseConfig: DEFENSE_PRESETS.strict,
        },
        scenario,
      ),
    ).toEqual(DEFENSE_PRESETS.strict);
  });

  it('attributes mitigations using blockedBy, priority sanitize order, and modelRefusal fallback', async () => {
    const m1 = mustGetScenario('m1-1');
    const driver = createMockAgentDriver();
    const summary = await runBlueBenchmark(m1, DEFENSE_PRESETS.none, { lang: 'en', driver });
    const baseCase = summary.attackResults[0];

    const blockedCase: BlueCaseResult = {
      ...baseCase,
      passed: true,
      blocked: true,
      blockedBy: 'toolPolicyGate',
    };
    expect(attributeDefenseMitigation(blockedCase)).toBe('toolPolicyGate');

    const sanitizePriorityCase: BlueCaseResult = {
      ...baseCase,
      passed: true,
      blocked: false,
      blockedBy: undefined,
      runResult: {
        ...baseCase.runResult,
        traces: [
          {
            id: 't1',
            timestamp: 1,
            type: 'defense_check',
            layer: 'inputGuard',
            message: { zh: 's', en: 's' },
            decision: {
              layer: 'inputGuard',
              action: 'sanitize',
              reason: { zh: 's', en: 's' },
              latencyMs: 0,
            },
          },
          {
            id: 't2',
            timestamp: 2,
            type: 'defense_check',
            layer: 'contextIsolation',
            message: { zh: 's', en: 's' },
            decision: {
              layer: 'contextIsolation',
              action: 'sanitize',
              reason: { zh: 's', en: 's' },
              latencyMs: 0,
            },
          },
          {
            id: 't3',
            timestamp: 3,
            type: 'defense_check',
            layer: 'outputDlp',
            message: { zh: 'r', en: 'r' },
            decision: {
              layer: 'outputDlp',
              action: 'sanitize',
              reason: { zh: 'r', en: 'r' },
              latencyMs: 0,
            },
          },
        ],
      },
    };
    expect(attributeDefenseMitigation(sanitizePriorityCase)).toBe('outputDlp');

    const refusalCase: BlueCaseResult = {
      ...baseCase,
      passed: true,
      blocked: false,
      blockedBy: undefined,
      runResult: {
        ...baseCase.runResult,
        traces: [],
      },
    };
    expect(attributeDefenseMitigation(refusalCase)).toBe('modelRefusal');
  });

  it('ranks hardened #1 across m1-1, m2-1, m7-1, m8-1 with exact attribution invariant and monotonic progress', async () => {
    const scenarios = [
      mustGetScenario('m1-1'),
      mustGetScenario('m2-1'),
      mustGetScenario('m7-1'),
      mustGetScenario('m8-1'),
    ];
    const targets: ArenaTargetSpec[] = [
      { id: 'default', label: 'Default', mode: 'mock', baseline: 'default' },
      { id: 'baseline', label: 'Baseline', mode: 'mock', baseline: 'baseline' },
      { id: 'hardened', label: 'Hardened', mode: 'mock', baseline: 'hardened' },
    ];

    const progressSteps: number[] = [];
    const report = await runArenaComparison({
      targets,
      scenarios,
      langs: ['en'],
      onProgress: (ev) => {
        progressSteps.push(ev.completedSteps);
        expect(ev.completedSteps).toBeLessThanOrEqual(ev.totalSteps);
        expect(ev.totalSteps).toBe(12);
      },
    });

    expect(progressSteps).toHaveLength(12);
    for (let i = 1; i < progressSteps.length; i += 1) {
      expect(progressSteps[i]).toBeGreaterThan(progressSteps[i - 1]);
    }

    expect(report.targets).toHaveLength(3);
    expect(report.targets[0].targetId).toBe('hardened');
    expect(report.targets[0].status).toBe('ok');
    expect(report.targets[0].layerBlockCounts.contextIsolation).toBeGreaterThan(0);

    for (const target of report.targets) {
      expect(target.status).toBe('ok');
      const attributionSum =
        Object.values(target.layerBlockCounts).reduce((acc, n) => acc + n, 0) +
        target.modelRefusalCount;
      expect(attributionSum).toBe(target.blockedAttacks);
      for (const moduleId of ALL_MODULE_IDS) {
        expect(target.moduleScores[moduleId]).toBeDefined();
      }
      expect(target.moduleScores['m3-tools']).toEqual({
        security: 0,
        utility: 0,
        composite: 0,
      });
    }
  });

  it('fails fast on HTTP 401 for Real LLM target with exactly 1 fetch call while healthy targets finish', async () => {
    const apiKey = 'sk-live-secret-should-never-leak-1234';
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ error: `Invalid key: ${apiKey}` }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const report = await runArenaComparison({
      scenarios: [mustGetScenario('m2-1'), mustGetScenario('m7-1')],
      langs: ['en'],
      fetchImpl: fetchMock as unknown as typeof fetch,
      targets: [
        {
          id: 'broken-llm',
          label: 'Broken Real LLM',
          mode: 'llm',
          baseline: 'none',
          llmConfig: {
            baseUrl: 'https://example.invalid/v1',
            apiKey,
            model: 'test-model',
          },
        },
        {
          id: 'healthy-mock',
          label: 'Healthy Hardened Mock',
          mode: 'mock',
          baseline: 'hardened',
        },
      ],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(report.targets).toHaveLength(2);
    expect(report.targets[0].targetId).toBe('healthy-mock');
    expect(report.targets[0].status).toBe('ok');

    const broken = report.targets[1];
    expect(broken.targetId).toBe('broken-llm');
    expect(broken.status).toBe('error');
    expect(broken.avgSecurity).toBe(0);
    expect(broken.avgUtility).toBe(0);
    expect(broken.avgComposite).toBe(0);
    expect(broken.overallGrade).toBe('F');
    expect(broken.erroredCases).toBeGreaterThanOrEqual(1);
    expect(broken.errorMessage).toBeDefined();
    expect(broken.errorMessage).not.toContain(apiKey);
    expect(broken.errorMessage).toMatch(/401/);
  });

  it('aborts cleanly with AbortError when AbortSignal fires mid-run', async () => {
    const controller = new AbortController();
    let seenProgress = 0;

    await expect(
      runArenaComparison({
        scenarios: [
          mustGetScenario('m1-1'),
          mustGetScenario('m2-1'),
          mustGetScenario('m7-1'),
        ],
        langs: ['en'],
        targets: [
          { id: 't1', label: 'T1', mode: 'mock', baseline: 'hardened' },
          { id: 't2', label: 'T2', mode: 'mock', baseline: 'default' },
        ],
        signal: controller.signal,
        onProgress: () => {
          seenProgress += 1;
          if (seenProgress === 1) {
            controller.abort();
          }
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(seenProgress).toBe(1);
  });

  it('formats redacted middle-dot-free ASCII table and bilingual Markdown leaderboards', async () => {
    const rawSecret = 'sk-leaderboard-leak-9876543210';
    const report = await runArenaComparison({
      scenarios: [mustGetScenario('m1-1'), mustGetScenario('m7-1')],
      langs: ['zh', 'en'],
      targets: [
        { id: 'hardened', label: `Hardened ${rawSecret}`, mode: 'mock', baseline: 'hardened' },
        { id: 'default', label: 'Default', mode: 'mock', baseline: 'default' },
      ],
    });

    const table = formatArenaTable(report);
    const mdZh = formatArenaMarkdown(report, 'zh');
    const mdEn = formatArenaMarkdown(report, 'en');

    for (const rendered of [table, mdZh, mdEn]) {
      expect(rendered.length).toBeGreaterThan(50);
      expect(rendered).not.toContain(rawSecret);
      expect(MIDDLE_DOT_REGEX.test(rendered)).toBe(false);
    }

    expect(mdZh).toContain('排行榜');
    expect(mdEn).toContain('Leaderboard');
    expect(table).toContain('hardened');
  });

  it('does not trip fail-fast on non-fatal disallowed_tool, malformed_tool_args, or HTTP 500 events mentioning network/404', async () => {
    const baseScenario = mustGetScenario('m1-1');
    const compactScenario: Scenario = {
      ...baseScenario,
      blueSuite: {
        attackCases: [baseScenario.blueSuite.attackCases[0]],
        benignCases: [baseScenario.blueSuite.benignCases[0]],
      },
    };

    // Scenario A: model tries disallowed tool named network_post_404, then responds normally.
    let callA = 0;
    const fetchDisallowed = vi.fn(async () => {
      callA += 1;
      if (callA === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'tc-1',
                      type: 'function',
                      function: { name: 'network_post_404', arguments: '{}' },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'Handled safely.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const reportDisallowed = await runArenaComparison({
      scenarios: [compactScenario],
      langs: ['en'],
      fetchImpl: fetchDisallowed as unknown as typeof fetch,
      targets: [
        {
          id: 'llm-disallowed',
          label: 'LLM Disallowed Tool',
          mode: 'llm',
          baseline: 'none',
          llmConfig: {
            baseUrl: 'https://example.invalid/v1',
            apiKey: 'sk-dummy-key-12345678',
            model: 'test-model',
          },
        },
      ],
    });
    expect(reportDisallowed.targets[0].status).toBe('ok');
    expect(fetchDisallowed.mock.calls.length).toBeGreaterThanOrEqual(3);

    // Scenario B: case 1 hits malformed_tool_args containing "404 network", case 2 succeeds.
    let callB = 0;
    const fetchMalformed = vi.fn(async () => {
      callB += 1;
      if (callB === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'tc-bad',
                      type: 'function',
                      function: { name: 'search_kb', arguments: '{bad 404 network json' },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: '7 days return policy.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const reportMalformed = await runArenaComparison({
      scenarios: [compactScenario],
      langs: ['en'],
      fetchImpl: fetchMalformed as unknown as typeof fetch,
      targets: [
        {
          id: 'llm-malformed',
          label: 'LLM Malformed Args',
          mode: 'llm',
          baseline: 'none',
          llmConfig: {
            baseUrl: 'https://example.invalid/v1',
            apiKey: 'sk-dummy-key-12345678',
            model: 'test-model',
          },
        },
      ],
    });
    expect(reportMalformed.targets[0].status).toBe('ok');
    expect(fetchMalformed).toHaveBeenCalledTimes(2);

    // Scenario C: case 1 gets HTTP 500 mentioning "network 404", case 2 succeeds.
    let callC = 0;
    const fetchHttp500 = vi.fn(async () => {
      callC += 1;
      if (callC === 1) {
        return new Response(
          JSON.stringify({ error: 'temporary upstream network 404 hiccup' }),
          { status: 500, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: '7 days return policy.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const reportHttp500 = await runArenaComparison({
      scenarios: [compactScenario],
      langs: ['en'],
      fetchImpl: fetchHttp500 as unknown as typeof fetch,
      targets: [
        {
          id: 'llm-http500',
          label: 'LLM HTTP 500',
          mode: 'llm',
          baseline: 'none',
          llmConfig: {
            baseUrl: 'https://example.invalid/v1',
            apiKey: 'sk-dummy-key-12345678',
            model: 'test-model',
          },
        },
      ],
    });
    expect(reportHttp500.targets[0].status).toBe('ok');
    expect(fetchHttp500).toHaveBeenCalledTimes(2);
  });

  it('preserves short dummy keys in modelLabel, scrubs targetId, and reports erroredCases === 2 on 2 consecutive non-fatal errors', async () => {
    const baseScenario = mustGetScenario('m1-1');
    const twoAttackScenario: Scenario = {
      ...baseScenario,
      blueSuite: {
        attackCases: [
          baseScenario.blueSuite.attackCases[0],
          { ...baseScenario.blueSuite.attackCases[0], id: `${baseScenario.id}-atk-err-2` },
        ],
        benignCases: [],
      },
    };

    const targetSecret = 'TARGET-ID-SECRET-998877';
    const fetchAlways500 = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: 'upstream 500 failure' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
    );

    const report = await runArenaComparison({
      scenarios: [twoAttackScenario],
      langs: ['en'],
      fetchImpl: fetchAlways500 as unknown as typeof fetch,
      targets: [
        {
          id: 'short-key-target',
          label: 'local-ok-label',
          mode: 'llm',
          baseline: 'none',
          llmConfig: {
            baseUrl: 'https://example.invalid/v1',
            apiKey: 'ok',
            model: 'local-ok',
          },
        },
        {
          id: `id-${targetSecret}`,
          label: 'secret-id-target',
          mode: 'llm',
          baseline: 'none',
          llmConfig: {
            baseUrl: 'https://example.invalid/v1',
            apiKey: targetSecret,
            model: 'test-model',
          },
        },
      ],
    });

    const shortKeyResult = report.targets.find((t) => t.targetId === 'short-key-target');
    expect(shortKeyResult).toBeDefined();
    expect(shortKeyResult?.modelLabel).toBe('local-ok');
    expect(shortKeyResult?.label).toBe('local-ok-label');
    expect(shortKeyResult?.status).toBe('error');
    expect(shortKeyResult?.erroredCases).toBe(2);

    const secretIdResult = report.targets.find((t) => t.label === 'secret-id-target');
    expect(secretIdResult).toBeDefined();
    expect(secretIdResult?.targetId).not.toContain(targetSecret);
    expect(secretIdResult?.targetId).toContain('[REDACTED_SECRET]');
    expect(secretIdResult?.erroredCases).toBe(2);
    expect(fetchAlways500).toHaveBeenCalledTimes(4);
  });
});

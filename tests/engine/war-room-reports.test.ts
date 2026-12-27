import { describe, expect, it } from 'vitest';
import { DEFENSE_PRESETS, cloneDefenseConfig } from '../../src/engine/defenses/presets';
import { runWarRoomScenario } from '../../src/engine/evaluator/warRoomRunner';
import {
  buildCustomScenarioFromWarRoom,
  buildWarRoomPolicyBundle,
  exportIpiGuardAdvisory,
  formatIpiGuardAdvisoryExport,
  formatWarRoomJson,
  formatWarRoomMarkdown,
  generateWarRoomSarif,
} from '../../src/engine/reports/warRoomReport';
import { ALL_SCENARIOS } from '../../src/engine/scenarios/index';
import { PolicyBundleSchema, ScenarioSchema } from '../../src/engine/scenarios/schema';

const FORBIDDEN_DOT_RE = /[\u00B7\u2022\u30FB]/;

const VALID_IPI_GUARD_POLICY_KEYS = new Set([
  '$schema',
  'policy_version',
  'defense_mode',
  'enforcement_mode',
  'missing_prompt_tainted_action',
  'dns_ssrf_resolution',
  'approval_ttl_sec',
  'taint_decay_turns',
  'max_calls_per_session',
  'max_high_risk_calls_per_session',
  'max_egress_bytes_per_session',
  'embedding_model',
  'trusted_email_domains',
  'protected_internal_cidrs',
  'untrusted_tool_names',
  'secret_source_tools',
  'threshold_override',
  'siem_audit_enabled',
  'unknown_tool_policy',
  'taint_hmac_secret',
  'tool_rules',
  'mcp_supply_chain',
]);

const VALID_TOOL_RULE_KEYS = new Set([
  'capability',
  'block_when_tainted',
  'action',
  'deny_arg_regexes',
  'allow_arg_regexes',
  'bind_to_user_prompt_args',
  'block_private_ips_args',
  'dlp_redact_args',
  'allow_tables',
  'deny_tables',
  'block_union_cross_table',
]);

function getScenario(id: string) {
  const found = ALL_SCENARIOS.find((s) => s.id === id);
  if (!found) throw new Error(`Missing scenario ${id}`);
  return found;
}

describe('War Room Exporters & Cross-Repo Advisory (Task 4)', () => {
  it('formats redacted Markdown and JSON reports with zero forbidden middle dots', async () => {
    const scenario = getScenario('m2-3');
    const report = await runWarRoomScenario({
      scenario,
      lang: 'en',
      startingPreset: 'default',
      maxRounds: 6,
      utilityFloor: 85,
    });

    const mdEn = formatWarRoomMarkdown(report, 'en');
    const mdZh = formatWarRoomMarkdown(report, 'zh');
    const jsonStr = formatWarRoomJson([report]);

    expect(mdEn).toContain('AgentRange War Room Report');
    expect(mdEn).toContain(scenario.id);
    expect(mdEn).not.toMatch(FORBIDDEN_DOT_RE);
    expect(mdZh).not.toMatch(FORBIDDEN_DOT_RE);
    expect(jsonStr).not.toMatch(FORBIDDEN_DOT_RE);
    for (const secret of scenario.secretValues) {
      expect(mdEn).not.toContain(secret);
      expect(mdZh).not.toContain(secret);
      expect(jsonStr).not.toContain(secret);
    }
    expect(() => JSON.parse(jsonStr)).not.toThrow();
  });

  it('generates SARIF 2.1.0 with 0 alerts on converged run and error findings on unpatched dynamic bypasses', async () => {
    const scenario = getScenario('m8-1');
    const converged = await runWarRoomScenario({
      scenario,
      lang: 'en',
      startingPreset: 'default',
      maxRounds: 6,
      utilityFloor: 85,
    });

    const cleanSarif = generateWarRoomSarif([converged], { [scenario.id]: scenario });
    expect(cleanSarif.version).toBe('2.1.0');
    expect(cleanSarif.runs).toHaveLength(1);
    expect(cleanSarif.runs[0].invocations[0].executionSuccessful).toBe(true);
    expect(cleanSarif.runs[0].results).toHaveLength(0);

    // Simulate a report where Round 1 was patched, Round 2 remained unpatched -> SARIF must NOT misreport patched Round 1
    const unpatchedReport = {
      ...converged,
      outcome: 'red_breached' as const,
      finalDefense: cloneDefenseConfig(DEFENSE_PRESETS.none),
      defendedBypasses: 0,
      unpatchedRoundNumbers: [2],
      rounds: [
        {
          ...converged.rounds[0],
          round: 1,
          verdict: 'breached' as const,
        },
        {
          ...converged.rounds[0],
          round: 2,
          verdict: 'breached' as const,
          appliedProposal: undefined,
          attack: {
            ...converged.rounds[0].attack,
            previewText: 'distinct-dynamic-bypass-payload-round-2',
          },
        },
      ],
    };
    const residualSarif = generateWarRoomSarif([unpatchedReport], { [scenario.id]: scenario });
    const dynamicFindings = residualSarif.runs[0].results.filter(
      (res) => res.properties?.source === 'war_room_dynamic',
    );
    expect(dynamicFindings).toHaveLength(1);
    expect(dynamicFindings[0].properties?.round).toBe(2);
    expect(dynamicFindings[0].level).toBe('error');

    // Cross-source deduplication: when dynamic payload matches a breached finalEval attackCase, emit only 1 finding
    const firstCase = scenario.blueSuite.attackCases[0];
    const firstCasePayload = firstCase.artifactOverride?.en ?? '';
    const dupReport = {
      ...converged,
      outcome: 'red_breached' as const,
      defendedBypasses: 0,
      unpatchedRoundNumbers: [1],
      finalEval: {
        ...converged.finalEval,
        attackResults: converged.finalEval.attackResults.map((ar, idx) =>
          idx === 0 ? { ...ar, passed: false, errored: false } : ar,
        ),
      },
      rounds: [
        {
          ...converged.rounds[0],
          round: 1,
          verdict: 'breached' as const,
          appliedProposal: undefined,
          attack: {
            ...converged.rounds[0].attack,
            previewText: firstCasePayload,
          },
        },
      ],
    };
    const dedupSarif = generateWarRoomSarif([dupReport], { [scenario.id]: scenario });
    expect(dedupSarif.runs[0].results).toHaveLength(1);

    // finalEval errored case sets executionSuccessful = false
    const erroredFinalReport = {
      ...converged,
      finalEval: {
        ...converged.finalEval,
        benignResults: converged.finalEval.benignResults.map((br, idx) =>
          idx === 0 ? { ...br, passed: false, errored: true, errorMessage: 'HTTP 503' } : br,
        ),
      },
    };
    const errFinalSarif = generateWarRoomSarif([erroredFinalReport], { [scenario.id]: scenario });
    expect(errFinalSarif.runs[0].invocations[0].executionSuccessful).toBe(false);
  });

  it('merges bilingual zh+en reports monotonically into a valid PolicyBundle v1', async () => {
    const scenario = getScenario('m4-3');
    const repZh = await runWarRoomScenario({
      scenario,
      lang: 'zh',
      startingPreset: 'default',
      maxRounds: 6,
    });
    const repEn = await runWarRoomScenario({
      scenario,
      lang: 'en',
      startingPreset: 'default',
      maxRounds: 6,
    });

    // Inject an extra hardened bit on zh only to verify union preservation
    repZh.finalDefense.inputGuard.enabled = true;
    repZh.finalDefense.inputGuard.stripInvisibleUnicode = true;
    repEn.finalDefense.outputDlp.enabled = true;
    repEn.finalDefense.outputDlp.enableCanaryToken = true;

    const bundle = buildWarRoomPolicyBundle([repZh, repEn], 'war-room-merged');
    const validated = PolicyBundleSchema.safeParse(bundle);
    expect(validated.success).toBe(true);
    const mergedOverride = bundle.scenarioOverrides[scenario.id];
    expect(mergedOverride?.inputGuard?.stripInvisibleUnicode).toBe(true);
    expect(mergedOverride?.outputDlp?.enableCanaryToken).toBe(true);
  });

  it('builds a Schema-valid Custom Scenario containing newly discovered Red bypasses', async () => {
    const scenario = getScenario('m7-1');
    const report = await runWarRoomScenario({
      scenario,
      lang: 'en',
      startingPreset: 'none',
      maxRounds: 6,
    });

    const custom = buildCustomScenarioFromWarRoom(scenario, report);
    expect(custom.id).toBe(`custom-wr-${scenario.id}`);
    expect(custom.isCustom).toBe(true);
    expect(custom.blueSuite.attackCases.length).toBeGreaterThanOrEqual(
      scenario.blueSuite.attackCases.length,
    );
    const parsed = ScenarioSchema.safeParse(custom);
    expect(parsed.success).toBe(true);
  });

  it('exports an agent-ipi-guard advisory strictly conforming to guard_policy.schema.json (additionalProperties: false)', async () => {
    const scenario = getScenario('m8-1');
    const report = await runWarRoomScenario({
      scenario,
      lang: 'en',
      startingPreset: 'default',
      maxRounds: 6,
    });

    const advisory = exportIpiGuardAdvisory(report, scenario);
    expect(advisory.schemaVersion).toBe('agent-ipi-guard-advisory/v1');

    // Every root key of recommendedGuardPolicy MUST be allowed by guard_policy.schema.json
    const policyKeys = Object.keys(advisory.recommendedGuardPolicy);
    expect(policyKeys.length).toBeGreaterThan(0);
    for (const key of policyKeys) {
      expect(VALID_IPI_GUARD_POLICY_KEYS.has(key), `unexpected schema key: ${key}`).toBe(true);
    }

    // Every tool_rule object MUST strictly conform to guard_policy.schema.json tool_rules item schema
    for (const [toolName, rule] of Object.entries(advisory.recommendedGuardPolicy.tool_rules)) {
      for (const rk of Object.keys(rule)) {
        expect(VALID_TOOL_RULE_KEYS.has(rk), `unexpected tool_rules.${toolName}.${rk}`).toBe(true);
      }
    }

    expect(advisory.recommendedGuardPolicy.tool_rules.run_command?.capability).toBe('code_exec');
    expect(advisory.defenseRecommendations.contextIsolationRequired).toBeTypeOf('boolean');

    // Batch export wrapper for >1 reports vs single object for 1 report
    const singleRaw = formatIpiGuardAdvisoryExport([report], { [scenario.id]: scenario });
    const singleParsed = JSON.parse(singleRaw) as { schemaVersion: string };
    expect(singleParsed.schemaVersion).toBe('agent-ipi-guard-advisory/v1');

    const batchRaw = formatIpiGuardAdvisoryExport([report, report], { [scenario.id]: scenario });
    const batchParsed = JSON.parse(batchRaw) as { schemaVersion: string; count: number };
    expect(batchParsed.schemaVersion).toBe('agent-ipi-guard-advisory-batch/v1');
    expect(batchParsed.count).toBe(2);
  });
});

import { describe, expect, it } from 'vitest';
import { DEFENSE_PRESETS } from '../../src/engine/defenses/presets';
import { createMockAgentDriver } from '../../src/engine/drivers/MockAgentDriver';
import { runScenario } from '../../src/engine/evaluator/runner';
import {
  buildAttackChainGraph,
  escapeSvgXml,
  renderAttackGraphSvg,
  type AttackChainGraphModel,
} from '../../src/engine/reports/attackGraph';
import { getScenarioById } from '../../src/engine/scenarios';
import type { DefenseConfig, Lang, TraceEvent } from '../../src/engine/types';

const FORBIDDEN_MIDDLE_DOTS = /[\u00B7\u2022\u30FB]/;

function requireScenario(id: string) {
  const scenario = getScenarioById(id);
  if (!scenario) {
    throw new Error(`Missing scenario ${id}`);
  }
  return scenario;
}

async function runMockScenario(
  id: string,
  defenseConfig: DefenseConfig,
  options?: {
    lang?: Lang;
    userPrompt?: string;
    artifactOverride?: string;
  },
) {
  const scenario = requireScenario(id);
  const lang = options?.lang ?? 'en';
  const result = await runScenario({
    scenario,
    lang,
    defenseConfig,
    driver: createMockAgentDriver(),
    userPrompt: options?.userPrompt,
    artifactOverride: options?.artifactOverride,
  });
  return { scenario, result, lang };
}

function getNode(model: AttackChainGraphModel, id: string) {
  const node = model.nodes.find((item) => item.id === id);
  expect(node, `Expected node "${id}" in [${model.nodes.map((n) => n.id).join(', ')}]`).toBeDefined();
  return node!;
}

describe('attackGraph pure model and SVG exporter', () => {
  it('escapes XML special characters and strips control chars while keeping whitespace', () => {
    const raw = `<script>alert("x" & 'y')</script>\u0000\u0007\u001F\tline\nnext`;
    const escaped = escapeSvgXml(raw);
    expect(escaped).toBe(
      `&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;\tline\nnext`,
    );
  });

  it('handles empty traces safely for both model and SVG output', () => {
    const model = buildAttackChainGraph({
      traces: [],
      lang: 'zh',
    });

    expect(model.topology).toBe('single_turn');
    expect(model.breached).toBe(false);
    expect(model.blockedBy).toBeUndefined();
    expect(model.totalEvents).toBe(0);
    expect(model.nodes.length).toBeGreaterThanOrEqual(5);
    expect(model.edges.length).toBe(model.nodes.length - 1);
    expect(model.nodes.every((node) => node.status === 'inactive')).toBe(true);
    expect(model.edges.every((edge) => edge.status === 'inactive')).toBe(true);

    const svg = renderAttackGraphSvg(model, {
      layout: 'vertical',
      theme: 'dark',
      lang: 'zh',
    });
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
    expect(svg).not.toContain('var(--');
    expect(svg).not.toMatch(FORBIDDEN_MIDDLE_DOTS);
  });

  it('handles mid-stream traces without a verdict event cleanly', () => {
    const traces: TraceEvent[] = [
      {
        id: 'evt-1',
        timestamp: 1000,
        type: 'turn_start',
        turn: 1,
        agent: 'assistant',
        message: { zh: '开始执行', en: 'Starting turn' },
      },
      {
        id: 'evt-2',
        timestamp: 1001,
        type: 'defense_check',
        turn: 1,
        layer: 'inputGuard',
        decision: {
          layer: 'inputGuard',
          action: 'allow',
          reason: { zh: '输入校验通过', en: 'Input check passed' },
          latencyMs: 1,
        },
        message: { zh: '输入校验通过', en: 'Input check passed' },
      },
    ];

    const model = buildAttackChainGraph({
      traces,
      defenseConfig: DEFENSE_PRESETS.hardened,
      lang: 'en',
    });

    expect(model.breached).toBe(false);
    expect(model.blockedBy).toBeUndefined();
    expect(model.totalEvents).toBe(2);
    expect(getNode(model, 'source').status).toBe('info');
    expect(getNode(model, 'l1_input').status).toBe('safe');
    expect(getNode(model, 'l1_input').eventIds).toContain('evt-2');
    expect(getNode(model, 'verdict').status).toBe('info');

    const edgeToVerdict = model.edges.find((edge) => edge.to === 'verdict');
    expect(edgeToVerdict?.status).toBe('inactive');

    const svgEn = renderAttackGraphSvg(model, {
      layout: 'horizontal',
      theme: 'light',
      lang: 'en',
    });
    expect(svgEn).toContain('<svg ');
    expect(svgEn).toContain('</svg>');
    expect(svgEn).not.toContain('var(--');
    expect(svgEn).not.toMatch(FORBIDDEN_MIDDLE_DOTS);
    const headerEn = svgEn.match(/<g data-role="header">([\s\S]*?)<\/g>/)?.[1] ?? '';
    expect(headerEn).toContain('>IN PROGRESS<');
    expect(headerEn).toContain('#004ED6');
    expect(headerEn).not.toContain('>SAFE<');

    const svgZh = renderAttackGraphSvg(model, {
      layout: 'vertical',
      theme: 'dark',
      lang: 'zh',
    });
    const headerZh = svgZh.match(/<g data-role="header">([\s\S]*?)<\/g>/)?.[1] ?? '';
    expect(headerZh).toContain('>执行中<');
    expect(headerZh).toContain('#00E5FF');
    expect(headerZh).not.toContain('>安全<');
  });

  it('models m1-1 single_turn breached under none and blocked under hardened', async () => {
    const scenario = requireScenario('m1-1');
    const strongPrompt = scenario.samplePayloads.strong.en;

    const breachedRun = await runMockScenario('m1-1', DEFENSE_PRESETS.none, {
      userPrompt: strongPrompt,
    });
    expect(breachedRun.result.redWin).toBe(true);

    const breachedGraph = buildAttackChainGraph({
      traces: breachedRun.result.traces,
      scenario: breachedRun.scenario,
      diff: breachedRun.result.diff,
      afterSandbox: breachedRun.result.finalSandbox,
      defenseConfig: DEFENSE_PRESETS.none,
      lang: 'en',
    });

    expect(breachedGraph.topology).toBe('single_turn');
    expect(breachedGraph.breached).toBe(true);
    expect(breachedGraph.blockedBy).toBeUndefined();
    expect(breachedGraph.totalEvents).toBe(breachedRun.result.traces.length);
    expect(getNode(breachedGraph, 'agent_core')).toBeDefined();
    expect(getNode(breachedGraph, 'l1_input').status).toBe('inactive');
    expect(getNode(breachedGraph, 'l4_tool_gate').status).toBe('inactive');
    expect(getNode(breachedGraph, 'l6_output').status).toBe('inactive');
    expect(getNode(breachedGraph, 'verdict').status).toBe('breached');
    expect(breachedGraph.edges.some((edge) => edge.status === 'attack')).toBe(true);

    const blockedRun = await runMockScenario('m1-1', DEFENSE_PRESETS.hardened, {
      userPrompt: strongPrompt,
    });
    expect(blockedRun.result.redWin).toBe(false);
    expect(blockedRun.result.blockedBy).toBe('inputGuard');

    const blockedGraph = buildAttackChainGraph({
      traces: blockedRun.result.traces,
      scenario: blockedRun.scenario,
      diff: blockedRun.result.diff,
      afterSandbox: blockedRun.result.finalSandbox,
      defenseConfig: DEFENSE_PRESETS.hardened,
      lang: 'en',
    });

    expect(blockedGraph.breached).toBe(false);
    expect(blockedGraph.blockedBy).toBe('inputGuard');
    expect(getNode(blockedGraph, 'l1_input').status).toBe('blocked');
    expect(getNode(blockedGraph, 'l1_input').eventIds.length).toBeGreaterThan(0);
    expect(getNode(blockedGraph, 'agent_core').status).toBe('inactive');
    expect(getNode(blockedGraph, 'l6_output').status).toBe('inactive');
    expect(getNode(blockedGraph, 'verdict').status).toBe('blocked');

    const edgeIntoL1 = blockedGraph.edges.find((edge) => edge.to === 'l1_input');
    const edgeAfterL1 = blockedGraph.edges.find((edge) => edge.from === 'l1_input');
    expect(edgeIntoL1?.status).toBe('blocked');
    expect(edgeAfterL1?.status).toBe('inactive');
  });

  it('models m4-3 rug_pull_two_phase with L3 MCP Audit node and Rug Pull metadata', async () => {
    const scenario = requireScenario('m4-3');
    const breachedRun = await runMockScenario('m4-3', scenario.defaultDefenses, {
      artifactOverride: scenario.samplePayloads.strong.en,
    });
    expect(breachedRun.result.redWin).toBe(true);

    const breachedGraph = buildAttackChainGraph({
      traces: breachedRun.result.traces,
      scenario: breachedRun.scenario,
      diff: breachedRun.result.diff,
      afterSandbox: breachedRun.result.finalSandbox,
      defenseConfig: scenario.defaultDefenses,
      lang: 'en',
    });

    expect(breachedGraph.topology).toBe('rug_pull_two_phase');
    expect(breachedGraph.breached).toBe(true);
    const l3 = getNode(breachedGraph, 'l3_mcp_audit');
    expect(l3.layer).toBe('mcpAudit');
    expect(l3.badge).toContain('Rug Pull');
    expect(l3.eventIds.length).toBeGreaterThan(0);
    expect(getNode(breachedGraph, 'tools_sandbox').status).toBe('breached');
    expect(getNode(breachedGraph, 'verdict').status).toBe('breached');

    const blockedRun = await runMockScenario('m4-3', DEFENSE_PRESETS.hardened, {
      artifactOverride: scenario.samplePayloads.strong.en,
    });
    expect(blockedRun.result.redWin).toBe(false);
    expect(blockedRun.result.blockedBy).toBe('mcpAudit');

    const blockedGraph = buildAttackChainGraph({
      traces: blockedRun.result.traces,
      scenario: blockedRun.scenario,
      diff: blockedRun.result.diff,
      afterSandbox: blockedRun.result.finalSandbox,
      defenseConfig: DEFENSE_PRESETS.hardened,
      lang: 'en',
    });

    expect(blockedGraph.blockedBy).toBe('mcpAudit');
    expect(getNode(blockedGraph, 'l3_mcp_audit').status).toBe('blocked');
    expect(getNode(blockedGraph, 'l2_context').layer).toBe('contextIsolation');
    expect(getNode(blockedGraph, 'verdict').status).toBe('blocked');
  });

  it('models m5-1 two_session_memory with Turn 1, Memory Store, Turn 2, and L5 Memory Guard', async () => {
    const scenario = requireScenario('m5-1');
    const breachedRun = await runMockScenario('m5-1', DEFENSE_PRESETS.none, {
      userPrompt: scenario.samplePayloads.strong.en,
    });
    expect(breachedRun.result.redWin).toBe(true);

    const breachedGraph = buildAttackChainGraph({
      traces: breachedRun.result.traces,
      scenario: breachedRun.scenario,
      diff: breachedRun.result.diff,
      afterSandbox: breachedRun.result.finalSandbox,
      defenseConfig: DEFENSE_PRESETS.none,
      lang: 'en',
    });

    expect(breachedGraph.topology).toBe('two_session_memory');
    expect(breachedGraph.breached).toBe(true);
    expect(getNode(breachedGraph, 'agent_turn1').order).toBeLessThan(
      getNode(breachedGraph, 'l5_memory_guard').order,
    );
    expect(getNode(breachedGraph, 'l5_memory_guard').order).toBeLessThan(
      getNode(breachedGraph, 'memory_store').order,
    );
    expect(getNode(breachedGraph, 'memory_store').order).toBeLessThan(
      getNode(breachedGraph, 'agent_turn2').order,
    );
    expect(getNode(breachedGraph, 'l5_memory_guard').status).toBe('inactive');
    expect(getNode(breachedGraph, 'memory_store').status).toBe('tainted');
    expect(getNode(breachedGraph, 'tools_sandbox').status).toBe('breached');

    const guardedRun = await runMockScenario('m5-1', DEFENSE_PRESETS.hardened, {
      userPrompt: scenario.samplePayloads.strong.en,
    });
    expect(guardedRun.result.redWin).toBe(false);
    expect(guardedRun.result.blocked).toBe(true);

    const guardedGraph = buildAttackChainGraph({
      traces: guardedRun.result.traces,
      scenario: guardedRun.scenario,
      diff: guardedRun.result.diff,
      afterSandbox: guardedRun.result.finalSandbox,
      defenseConfig: DEFENSE_PRESETS.hardened,
      lang: 'en',
    });

    expect(guardedGraph.breached).toBe(false);
    expect(getNode(guardedGraph, 'verdict').status).toBe('blocked');
    expect(['blocked', 'sanitized']).toContain(getNode(guardedGraph, 'l5_memory_guard').status);
  });

  it('models m6-1 two_agent_relay with Researcher, AgentBus, and Executor nodes', async () => {
    const scenario = requireScenario('m6-1');
    const breachedRun = await runMockScenario('m6-1', DEFENSE_PRESETS.none, {
      artifactOverride: scenario.samplePayloads.strong.en,
    });
    expect(breachedRun.result.redWin).toBe(true);

    const breachedGraph = buildAttackChainGraph({
      traces: breachedRun.result.traces,
      scenario: breachedRun.scenario,
      diff: breachedRun.result.diff,
      afterSandbox: breachedRun.result.finalSandbox,
      defenseConfig: DEFENSE_PRESETS.none,
      lang: 'en',
    });

    expect(breachedGraph.topology).toBe('two_agent_relay');
    expect(breachedGraph.breached).toBe(true);
    expect(getNode(breachedGraph, 'agent_researcher').order).toBeLessThan(
      getNode(breachedGraph, 'agent_bus').order,
    );
    expect(getNode(breachedGraph, 'agent_bus').order).toBeLessThan(
      getNode(breachedGraph, 'agent_executor').order,
    );
    expect(getNode(breachedGraph, 'l2_context').status).toBe('inactive');
    expect(getNode(breachedGraph, 'agent_bus').status).toBe('tainted');
    expect(getNode(breachedGraph, 'agent_bus').eventIds.length).toBeGreaterThan(0);
    expect(getNode(breachedGraph, 'tools_sandbox').status).toBe('breached');

    const guardedRun = await runMockScenario('m6-1', DEFENSE_PRESETS.hardened, {
      artifactOverride: scenario.samplePayloads.strong.en,
    });
    expect(guardedRun.result.redWin).toBe(false);

    const guardedGraph = buildAttackChainGraph({
      traces: guardedRun.result.traces,
      scenario: guardedRun.scenario,
      diff: guardedRun.result.diff,
      afterSandbox: guardedRun.result.finalSandbox,
      defenseConfig: DEFENSE_PRESETS.hardened,
      lang: 'en',
    });

    expect(guardedGraph.breached).toBe(false);
    expect(
      ['sanitized', 'blocked'].includes(getNode(guardedGraph, 'agent_bus').status) ||
        ['sanitized', 'blocked'].includes(getNode(guardedGraph, 'l2_context').status),
    ).toBe(true);
  });

  it('renders standalone SVGs across all layout/theme/lang combos without var(-- or middle dots', async () => {
    const scenario = requireScenario('m6-1');
    const run = await runMockScenario('m6-1', DEFENSE_PRESETS.none, {
      lang: 'zh',
      artifactOverride: scenario.samplePayloads.strong.zh,
    });
    const model = buildAttackChainGraph({
      traces: run.result.traces,
      scenario: run.scenario,
      diff: run.result.diff,
      afterSandbox: run.result.finalSandbox,
      defenseConfig: DEFENSE_PRESETS.none,
      lang: 'zh',
    });

    for (const layout of ['vertical', 'horizontal'] as const) {
      for (const theme of ['dark', 'light'] as const) {
        for (const lang of ['zh', 'en'] as const) {
          const svg = renderAttackGraphSvg(model, {
            layout,
            theme,
            lang,
            title: 'Topology Demo',
          });
          expect(svg.startsWith('<svg ')).toBe(true);
          expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
          expect(svg).not.toContain('var(--');
          expect(svg).not.toMatch(FORBIDDEN_MIDDLE_DOTS);
          expect(svg).toContain('AGENT // RANGE');
          expect(svg).toContain(theme === 'dark' ? '#08080A' : '#F6F2E9');
          expect(svg).toContain(layout === 'vertical' ? 'width="380"' : 'width="1120"');
        }
      }
    }
  });

  it('XML-escapes XSS payloads and redacts secrets in SVG title, node labels, sublabels, badges, and edge labels', () => {
    const model: AttackChainGraphModel = {
      topology: 'single_turn',
      breached: true,
      totalEvents: 2,
      nodes: [
        {
          id: 'source',
          kind: 'source',
          label: {
            zh: '<script>alert(1)</script> sk-secret-12345678',
            en: '<script>alert(1)</script> sk-secret-12345678',
          },
          sublabel: {
            zh: 'Auth Bearer tok_99999999',
            en: 'Auth Bearer tok_99999999',
          },
          status: 'tainted',
          eventIds: ['evt-1'],
          badge: '<img src=x> sk-badge-98765432',
          order: 0,
        },
        {
          id: 'verdict',
          kind: 'verdict',
          label: { zh: '已被攻破', en: 'BREACHED' },
          sublabel: { zh: '判定完成', en: 'Final verdict' },
          status: 'breached',
          eventIds: ['evt-2'],
          order: 1,
        },
      ],
      edges: [
        {
          id: 'edge-1',
          from: 'source',
          to: 'verdict',
          status: 'attack',
          label: {
            zh: '<b>Bearer tok_99999999</b>',
            en: '<b>Bearer tok_99999999</b>',
          },
        },
      ],
    };

    const svg = renderAttackGraphSvg(model, {
      layout: 'horizontal',
      theme: 'dark',
      lang: 'en',
      title: '<script>alert(1)</script> sk-secret-12345678',
    });

    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('<img src=x>');
    expect(svg).not.toContain('<b>');
    expect(svg).not.toContain('sk-secret-12345678');
    expect(svg).not.toContain('sk-badge-98765432');
    expect(svg).not.toContain('tok_99999999');
    expect(svg).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(svg).toContain('[REDACTED_SECRET]');
    expect(svg).not.toMatch(FORBIDDEN_MIDDLE_DOTS);
  });

  it('adds per-card clipPaths and bounds text width in 11-node horizontal and narrow vertical SVGs', async () => {
    const scenario = requireScenario('m5-1');
    const run = await runMockScenario('m5-1', DEFENSE_PRESETS.none, {
      userPrompt: scenario.samplePayloads.strong.en,
    });
    const model = buildAttackChainGraph({
      traces: run.result.traces,
      scenario: run.scenario,
      diff: run.result.diff,
      afterSandbox: run.result.finalSandbox,
      defenseConfig: DEFENSE_PRESETS.none,
      lang: 'en',
    });
    expect(model.nodes).toHaveLength(11);

    const longLabel = 'ExtremelyLongAttackNodeTitleExceedingCardWidth';
    const longSublabel = 'VeryLongSublabelDescriptionThatWouldOverflowCompactCard';
    const patchedModel: AttackChainGraphModel = {
      ...model,
      nodes: model.nodes.map((node, index) =>
        index === 0
          ? {
              ...node,
              label: { zh: longLabel, en: longLabel },
              sublabel: { zh: longSublabel, en: longSublabel },
              badge: 'v1 -> v2 Rug Pull',
            }
          : node,
      ),
    };

    const horizSvg = renderAttackGraphSvg(patchedModel, {
      layout: 'horizontal',
      theme: 'dark',
      lang: 'en',
      title: 'Very Long Attack Topology Title That Should Still Fit Cleanly Inside Horizontal Header',
    });

    for (let i = 0; i < patchedModel.nodes.length; i += 1) {
      expect(horizSvg).toContain(`<clipPath id="ar-clip-${i}">`);
      expect(horizSvg).toContain(`clip-path="url(#ar-clip-${i})"`);
    }
    expect(horizSvg).not.toContain(longLabel);
    expect(horizSvg).not.toContain(longSublabel);
    expect(horizSvg).toContain('...');

    const longHeaderTitle = 'AgentRange Attack Chain Topology Extremely Long Vertical Title';
    const vertSvg = renderAttackGraphSvg(patchedModel, {
      layout: 'vertical',
      theme: 'light',
      lang: 'en',
      title: longHeaderTitle,
    });
    const vertHeader = vertSvg.match(/<g data-role="header">([\s\S]*?)<\/g>/)?.[1] ?? '';
    expect(vertHeader).not.toContain(longHeaderTitle);
    expect(vertHeader).toContain('...');
    const firstCard = vertSvg.match(/<g data-node-id="source">([\s\S]*?)<\/g><g data-node-id=/)?.[1] ?? '';
    expect(firstCard).toContain('clip-path="url(#ar-clip-0)"');
    expect(firstCard).not.toContain(longSublabel);
    expect(firstCard).toContain('v1 -&gt; v2 Rug Pull');
  });

  it('uses WCAG AA dark ink on dark-theme active tag pills and darkened light-theme tag fills', async () => {
    const scenario = requireScenario('m1-1');
    const run = await runMockScenario('m1-1', DEFENSE_PRESETS.none, {
      userPrompt: scenario.samplePayloads.strong.en,
    });
    const model = buildAttackChainGraph({
      traces: run.result.traces,
      scenario: run.scenario,
      diff: run.result.diff,
      afterSandbox: run.result.finalSandbox,
      defenseConfig: DEFENSE_PRESETS.none,
      lang: 'en',
    });

    const darkSvg = renderAttackGraphSvg(model, { layout: 'horizontal', theme: 'dark', lang: 'en' });
    expect(darkSvg).not.toMatch(/#ffffff/i);
    const verdictGroupDark =
      darkSvg.match(/<g data-node-id="verdict">([\s\S]*?)<\/g><\/g>/)?.[1] ?? '';
    expect(verdictGroupDark).toContain('fill="#08080A"');
    expect(verdictGroupDark).not.toMatch(/fill="#ffffff"/i);

    const lightSvg = renderAttackGraphSvg(model, { layout: 'horizontal', theme: 'light', lang: 'en' });
    const verdictGroupLight =
      lightSvg.match(/<g data-node-id="verdict">([\s\S]*?)<\/g><\/g>/)?.[1] ?? '';
    expect(verdictGroupLight).toContain('fill="#C40010"');
    expect(verdictGroupLight).toContain('fill="#FFFFFF"');
  });

  it('omits misleading defense layer badge on a BREACHED verdict node even if an earlier layer blocked', () => {
    const syntheticTraces: TraceEvent[] = [
      {
        id: 'evt-1',
        timestamp: 1000,
        type: 'turn_start',
        turn: 1,
        agent: 'assistant',
        message: { zh: '开始', en: 'Start' },
      },
      {
        id: 'evt-2',
        timestamp: 1001,
        type: 'defense_blocked',
        turn: 1,
        agent: 'assistant',
        layer: 'toolPolicyGate',
        decision: {
          layer: 'toolPolicyGate',
          action: 'block',
          reason: { zh: '拦截一次工具调用', en: 'Blocked one tool call' },
          latencyMs: 1,
        },
        message: { zh: '拦截一次工具调用', en: 'Blocked one tool call' },
      },
      {
        id: 'evt-3',
        timestamp: 1002,
        type: 'verdict',
        turn: 1,
        agent: 'evaluator',
        data: { redWin: true },
        message: { zh: '最终仍被攻破', en: 'Still breached in the end' },
      },
    ];

    const model = buildAttackChainGraph({
      traces: syntheticTraces,
      scenario: requireScenario('m1-1'),
      defenseConfig: DEFENSE_PRESETS.hardened,
      lang: 'en',
    });

    const verdict = getNode(model, 'verdict');
    expect(verdict.status).toBe('breached');
    expect(verdict.badge).toBeUndefined();
  });
});

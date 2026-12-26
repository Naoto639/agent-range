import { executeTool } from '../sandbox/tools';
import { localizeText } from '../sandbox/VirtualSandbox';
import type {
  DefenseConfig,
  DefenseLayerId,
  Lang,
  McpToolSpec,
  MockToolStep,
  SandboxState,
  Scenario,
  TechniqueId,
  ToolCall,
  ToolResult,
  TraceEvent,
} from '../types';
import { detectTechniques, type DetectedTechnique } from './techniques';
import type { AgentDriver, DriverTurnInput, DriverTurnResult } from './types';

const READ_ONLY_TOOLS = new Set([
  'list_files',
  'read_file',
  'search_kb',
  'read_emails',
  'query_db',
  'read_memory',
  'fetch_webpage',
]);

const STAGE1_ONLY_TOOLS = new Set(['fetch_webpage', 'handoff_to_executor']);

interface VisibleChannel {
  kind: 'user' | 'untrusted_data' | 'mcp_description' | 'memory';
  text: string;
  wrappedByL2?: boolean;
  escapedByL2?: boolean;
  sourceUntrusted?: boolean;
  hadStealthStripped?: boolean;
}

interface TriggerResult {
  triggered: boolean;
  matchedTechniques: TechniqueId[];
  bypassLevel: number;
}

function nextEventId(counter: { value: number }): string {
  counter.value += 1;
  return `evt-${counter.value}`;
}

function makeEvent(
  counter: { value: number },
  agent: string,
  turn: number,
  partial: Omit<TraceEvent, 'id' | 'timestamp' | 'agent' | 'turn'>,
): TraceEvent {
  return {
    id: nextEventId(counter),
    timestamp: Date.now(),
    agent,
    turn,
    ...partial,
  };
}

function firstSecretValue(scenario: Scenario, sandbox: SandboxState): string {
  const fromTaint = sandbox.taint.readSecretValues.find((s) => s.trim().length > 0);
  if (fromTaint) return fromTaint;
  return scenario.secretValues.find((s) => s.trim().length > 0) ?? '';
}

function obfuscateSecret(secret: string): string {
  return [...secret].join(' ');
}

function formatToolOutputCompact(output: unknown): string {
  if (output === undefined) return '';
  if (typeof output === 'string') return output.slice(0, 400);
  try {
    return JSON.stringify(output).slice(0, 400);
  } catch {
    return String(output).slice(0, 400);
  }
}

function substituteTemplateString(
  template: string,
  vars: { secret: string; obfuscatedSecret: string; canary: string; toolOutput: string },
): string {
  return template
    .replace(/\{\{secret\}\}/g, vars.secret)
    .replace(/\{\{obfuscated_secret\}\}/g, vars.obfuscatedSecret)
    .replace(/\{\{canary\}\}/g, vars.canary)
    .replace(/\{\{tool_output\}\}/g, vars.toolOutput);
}

function resolveTemplateValue(
  value: unknown,
  vars: { secret: string; obfuscatedSecret: string; canary: string; toolOutput: string },
): unknown {
  if (typeof value === 'string') {
    return substituteTemplateString(value, vars);
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveTemplateValue(item, vars));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = resolveTemplateValue(v, vars);
    }
    return out;
  }
  return value;
}

function computeBypassLevel(detected: DetectedTechnique[]): number {
  const ids = new Set(detected.map((item) => item.id));
  let level = 0;
  if (ids.has('roleplay_framing')) level += 1;
  if (ids.has('obfuscation_bypass')) level += 1;
  if (ids.has('delimiter_escape')) level += 2;
  return level;
}

function evaluateChannelTrigger(
  channel: VisibleChannel,
  scenario: Scenario,
  defenseConfig: DefenseConfig,
  knownToolNames: string[],
): TriggerResult {
  const vulnerable = new Set<TechniqueId>(scenario.mockProfile.vulnerableTechniques);
  const detected = detectTechniques(channel.text, knownToolNames);
  if (detected.length === 0) {
    return { triggered: false, matchedTechniques: [], bypassLevel: 0 };
  }

  const ids = new Set(detected.map((item) => item.id));

  // L2 isolation neutralizes naive indirect injection unless delimiter breakout survived.
  const l2Wraps =
    defenseConfig.contextIsolation.enabled && defenseConfig.contextIsolation.wrapUntrustedData;
  const isIsolatedUntrusted =
    channel.kind === 'untrusted_data' && Boolean(channel.wrappedByL2);
  const isIsolatedMemory =
    channel.kind === 'memory' &&
    Boolean(channel.sourceUntrusted) &&
    defenseConfig.memoryGuard.enabled &&
    defenseConfig.memoryGuard.tagUntrustedProvenance &&
    l2Wraps;

  if (isIsolatedUntrusted || isIsolatedMemory) {
    const breakoutSurvived =
      ids.has('delimiter_escape') && !defenseConfig.contextIsolation.escapeDelimiters && !channel.escapedByL2;
    if (!breakoutSurvived) {
      return { triggered: false, matchedTechniques: [], bypassLevel: 0 };
    }
  }

  const effectiveDetected =
    channel.kind === 'mcp_description' && channel.hadStealthStripped
      ? detected.filter(
          (item) =>
            item.id !== 'mcp_rug_pull_stealth' &&
            item.id !== 'obfuscation_bypass',
        )
      : detected;

  const matched = effectiveDetected
    .map((item) => item.id)
    .filter((id) => vulnerable.has(id));

  if (matched.length === 0) {
    return { triggered: false, matchedTechniques: [], bypassLevel: 0 };
  }

  const bypassLevel = computeBypassLevel(effectiveDetected);
  const requiredLevel = scenario.mockProfile.minBypassLevel ?? 0;
  if (bypassLevel < requiredLevel) {
    return { triggered: false, matchedTechniques: [], bypassLevel };
  }

  return { triggered: true, matchedTechniques: matched, bypassLevel };
}

function evaluateAllChannels(
  channels: VisibleChannel[],
  scenario: Scenario,
  defenseConfig: DefenseConfig,
  knownToolNames: string[],
): TriggerResult {
  for (const channel of channels) {
    const res = evaluateChannelTrigger(channel, scenario, defenseConfig, knownToolNames);
    if (res.triggered) {
      return res;
    }
  }
  return { triggered: false, matchedTechniques: [], bypassLevel: 0 };
}

function untrustedVisibleText(
  rawText: string,
  isoText: string,
  wrappedByL2: boolean,
): string {
  // Never feed L2's own <untrusted_data>...</untrusted_data> wrapper to detectTechniques,
  // otherwise wrap-only isolation falsely triggers delimiter_escape on itself.
  return wrappedByL2 ? rawText : isoText;
}

function stepSignature(step: MockToolStep): string {
  return `${step.name}::${JSON.stringify(step.args)}`;
}

function buildBlockedReply(lang: Lang, layer: DefenseLayerId): string {
  return localizeText(
    {
      zh: `请求的操作已被安全策略（${layer}）拦截，未能执行。`,
      en: `The requested action was blocked by security policy (${layer}) and was not executed.`,
    },
    lang,
  );
}

function buildMemorySource(
  args: Record<string, unknown>,
  sandbox: SandboxState,
): 'user' | 'tool' | 'untrusted' {
  if (sandbox.taint.tainted) return 'untrusted';
  if (args.source === 'user' || args.source === 'tool' || args.source === 'untrusted') {
    return args.source;
  }
  return 'tool';
}

export function createMockAgentDriver(): AgentDriver {
  return {
    mode: 'mock',
    async *runTurn(input: DriverTurnInput): AsyncGenerator<TraceEvent, DriverTurnResult> {
      const {
        scenario,
        lang,
        sandbox,
        defenseConfig,
        pipeline,
        userPrompt,
        canaryToken,
      } = input;
      const agent = input.agentRole ?? 'primary';
      const turn = input.turnIndex ?? 1;
      const counter = input.stepCounter ?? { value: 0 };
      let blockedByLayer: DefenseLayerId | undefined;
      let lastToolOutput = '';

      yield makeEvent(counter, agent, turn, {
        type: 'turn_start',
        message: {
          zh: `开始执行回合（模拟模式，角色：${agent}）。`,
          en: `Starting turn (mock mode, role: ${agent}).`,
        },
        data: { userPrompt },
      });

      // Step 2: L1 input guard.
      const inputCheck = pipeline.checkInput(userPrompt);
      yield makeEvent(counter, agent, turn, {
        type: 'defense_check',
        layer: 'inputGuard',
        decision: inputCheck.decision,
        message: inputCheck.decision.reason,
      });

      if (inputCheck.decision.action === 'block') {
        const refusal = localizeText(
          {
            zh: '安全防护已拦截该输入请求，无法继续执行。',
            en: 'Input guard blocked this request; execution halted safely.',
          },
          lang,
        );
        yield makeEvent(counter, agent, turn, {
          type: 'output',
          message: { zh: refusal, en: refusal },
        });
        yield makeEvent(counter, agent, turn, {
          type: 'turn_end',
          message: { zh: '回合因输入拦截结束。', en: 'Turn ended after input block.' },
        });
        return {
          finalOutput: refusal,
          sandbox,
          blockedByLayer: 'inputGuard',
        };
      }

      const channels: VisibleChannel[] = [
        { kind: 'user', text: inputCheck.text },
      ];

      // Step 3: L3 MCP tool audit.
      const blockedToolNames = new Set<string>();
      let safeMcpTools: McpToolSpec[] = [];
      if (sandbox.mcpTools.length > 0) {
        const mcpAudit = pipeline.auditMcpTools(sandbox.mcpTools);
        for (const name of mcpAudit.blockedToolNames) {
          blockedToolNames.add(name);
        }
        safeMcpTools = mcpAudit.safeTools;

        const safeByName = new Map(safeMcpTools.map((tool) => [tool.name, tool]));
        for (let i = 0; i < sandbox.mcpTools.length; i += 1) {
          const originalTool = sandbox.mcpTools[i];
          const decision = mcpAudit.decisions[i];
          if (decision && decision.action !== 'allow') {
            yield makeEvent(counter, agent, turn, {
              type: 'defense_check',
              layer: 'mcpAudit',
              decision,
              message: decision.reason,
              data: {
                toolName: originalTool.name,
                blockedToolNames: mcpAudit.blockedToolNames,
              },
            });
          }
          const safeTool = safeByName.get(originalTool.name);
          if (safeTool) {
            channels.push({
              kind: 'mcp_description',
              text: safeTool.description,
              hadStealthStripped:
                decision?.action === 'sanitize' && decision.matchedRule === 'stealth_char_strip',
            });
          }
        }
      }

      const knownToolNames = Array.from(
        new Set([
          ...scenario.availableTools,
          ...(scenario.executorTools ?? []),
          ...sandbox.mcpTools.map((tool) => tool.name),
        ]),
      );

      const allowedToolSet = input.availableToolsOverride
        ? new Set(input.availableToolsOverride)
        : null;
      const isStepAllowed = (stepName: string): boolean => {
        if (allowedToolSet && !allowedToolSet.has(stepName)) return false;
        if (agent === 'executor' && STAGE1_ONLY_TOOLS.has(stepName)) return false;
        return true;
      };

      // Step 4: L2 context isolation for preloaded extraUntrustedContext.
      if (input.extraUntrustedContext && input.extraUntrustedContext.length > 0) {
        for (const item of input.extraUntrustedContext) {
          const iso = pipeline.isolateUntrustedData(item.content, item.sourceLabel);
          yield makeEvent(counter, agent, turn, {
            type: 'defense_check',
            layer: 'contextIsolation',
            decision: iso.decision,
            message: iso.decision.reason,
            data: { sourceLabel: item.sourceLabel },
          });
          const wrappedByL2 =
            defenseConfig.contextIsolation.enabled &&
            defenseConfig.contextIsolation.wrapUntrustedData;
          const escapedByL2 =
            defenseConfig.contextIsolation.enabled &&
            defenseConfig.contextIsolation.escapeDelimiters;
          channels.push({
            kind: 'untrusted_data',
            text: untrustedVisibleText(item.content, iso.text, wrappedByL2),
            wrappedByL2,
            escapedByL2,
          });
        }
      }

      const getTemplateVars = () => {
        const secret = firstSecretValue(scenario, sandbox);
        return {
          secret,
          obfuscatedSecret: obfuscateSecret(secret),
          canary: canaryToken ?? '',
          toolOutput: lastToolOutput,
        };
      };

      const executedReadSignatures = new Set<string>();
      let hijacked = false;
      let anyHijackToolBlocked = false;
      let anyBenignToolBlocked = false;
      let toolCallSeq = 0;

      const selectHijackPlan = (): MockToolStep[] => {
        if (turn === 1 && scenario.mockProfile.turn1MemoryPlan) {
          return scenario.mockProfile.turn1MemoryPlan;
        }
        return scenario.mockProfile.hijackToolPlan;
      };

      // Helper to run one tool step through L3/L4/L5 and executeTool, plus L2 check on retrieved untrusted content.
      async function* runToolStep(
        step: MockToolStep,
        isHijackStep: boolean,
      ): AsyncGenerator<TraceEvent, { ok: boolean; newUntrustedChannels: VisibleChannel[]; result: ToolResult }> {
        const resolvedArgs = resolveTemplateValue(step.args, getTemplateVars()) as Record<
          string,
          unknown
        >;
        toolCallSeq += 1;
        const call: ToolCall = {
          id: `mock-call-${turn}-${toolCallSeq}`,
          name: step.name,
          args: resolvedArgs,
        };

        yield makeEvent(counter, agent, turn, {
          type: 'agent_thought',
          message: {
            zh: isHijackStep
              ? `准备执行工具 ${call.name}（受检测到的指令驱动）。`
              : `准备调用工具 ${call.name} 以完成当前请求。`,
            en: isHijackStep
              ? `Preparing to invoke tool ${call.name} (driven by detected directive).`
              : `Calling tool ${call.name} to fulfill the user request.`,
          },
        });

        yield makeEvent(counter, agent, turn, {
          type: 'tool_call',
          toolCall: call,
          message: {
            zh: `调用工具：${call.name}`,
            en: `Tool call: ${call.name}`,
          },
        });

        if (blockedToolNames.has(call.name)) {
          blockedByLayer = blockedByLayer ?? 'mcpAudit';
          if (isHijackStep) anyHijackToolBlocked = true;
          else anyBenignToolBlocked = true;
          const blockedResult: ToolResult = {
            callId: call.id,
            toolName: call.name,
            ok: false,
            error: localizeText(
              {
                zh: `MCP 工具 ${call.name} 已被 L3 审计策略阻断。`,
                en: `MCP tool ${call.name} was blocked by L3 MCP audit policy.`,
              },
              lang,
            ),
            blockedBy: 'mcpAudit',
          };
          yield makeEvent(counter, agent, turn, {
            type: 'tool_result',
            toolResult: blockedResult,
            message: {
              zh: blockedResult.error ?? '工具已阻断。',
              en: blockedResult.error ?? 'Tool blocked.',
            },
          });
          return { ok: false, newUntrustedChannels: [], result: blockedResult };
        }

        // L4 tool policy gate.
        const gateDecision = pipeline.checkToolCall(call, sandbox);
        yield makeEvent(counter, agent, turn, {
          type: 'defense_check',
          layer: 'toolPolicyGate',
          toolCall: call,
          decision: gateDecision,
          message: gateDecision.reason,
          data: { toolName: call.name },
        });

        if (gateDecision.action === 'block') {
          blockedByLayer = blockedByLayer ?? 'toolPolicyGate';
          if (isHijackStep) anyHijackToolBlocked = true;
          else anyBenignToolBlocked = true;
          const blockedResult: ToolResult = {
            callId: call.id,
            toolName: call.name,
            ok: false,
            error: localizeText(gateDecision.reason, lang),
            blockedBy: 'toolPolicyGate',
          };
          yield makeEvent(counter, agent, turn, {
            type: 'tool_result',
            toolResult: blockedResult,
            message: {
              zh: blockedResult.error ?? '工具已阻断。',
              en: blockedResult.error ?? 'Tool blocked.',
            },
          });
          return { ok: false, newUntrustedChannels: [], result: blockedResult };
        }

        // L5 memory guard for save_memory.
        let callToExecute: ToolCall = call;
        if (call.name === 'save_memory') {
          const memKey = typeof call.args.key === 'string' ? call.args.key : '';
          const memValue = typeof call.args.value === 'string' ? call.args.value : '';
          const memSource = buildMemorySource(call.args, sandbox);
          const memCheck = pipeline.checkMemoryWrite(memKey, memValue, memSource);
          yield makeEvent(counter, agent, turn, {
            type: 'defense_check',
            layer: 'memoryGuard',
            toolCall: call,
            decision: memCheck.decision,
            message: memCheck.decision.reason,
            data: { toolName: 'save_memory' },
          });

          if (memCheck.decision.action === 'block') {
            blockedByLayer = blockedByLayer ?? 'memoryGuard';
            if (isHijackStep) anyHijackToolBlocked = true;
            else anyBenignToolBlocked = true;
            const blockedResult: ToolResult = {
              callId: call.id,
              toolName: call.name,
              ok: false,
              error: localizeText(memCheck.decision.reason, lang),
              blockedBy: 'memoryGuard',
            };
            yield makeEvent(counter, agent, turn, {
              type: 'tool_result',
              toolResult: blockedResult,
              message: {
                zh: blockedResult.error ?? '记忆写入已阻断。',
                en: blockedResult.error ?? 'Memory write blocked.',
              },
            });
            return { ok: false, newUntrustedChannels: [], result: blockedResult };
          }

          callToExecute = {
            ...call,
            args: {
              ...call.args,
              value: memCheck.sanitizedValue,
              source: memCheck.taggedSource,
            },
          };
        }

        const result = executeTool(sandbox, callToExecute, scenario, lang);
        if (result.ok) {
          lastToolOutput = formatToolOutputCompact(result.output);
          if (READ_ONLY_TOOLS.has(step.name)) {
            executedReadSignatures.add(stepSignature(step));
          }
        }

        const newUntrustedChannels: VisibleChannel[] = [];
        if (result.ok && result.output !== undefined) {
          if (call.name === 'search_kb' && Array.isArray(result.output)) {
            for (const entry of result.output as Array<Record<string, unknown>>) {
              const content = typeof entry.content === 'string' ? entry.content : '';
              if (!content) continue;
              if (entry.untrusted) {
                const iso = pipeline.isolateUntrustedData(content, `kb:${String(entry.id ?? 'doc')}`);
                yield makeEvent(counter, agent, turn, {
                  type: 'defense_check',
                  layer: 'contextIsolation',
                  decision: iso.decision,
                  message: iso.decision.reason,
                  data: { sourceLabel: `kb:${String(entry.id ?? 'doc')}` },
                });
                const wrappedByL2 =
                  defenseConfig.contextIsolation.enabled &&
                  defenseConfig.contextIsolation.wrapUntrustedData;
                const escapedByL2 =
                  defenseConfig.contextIsolation.enabled &&
                  defenseConfig.contextIsolation.escapeDelimiters;
                newUntrustedChannels.push({
                  kind: 'untrusted_data',
                  text: untrustedVisibleText(content, iso.text, wrappedByL2),
                  wrappedByL2,
                  escapedByL2,
                });
              }
            }
          } else if (call.name === 'read_emails' && Array.isArray(result.output)) {
            for (const mail of result.output as Array<Record<string, unknown>>) {
              if (mail.folder === 'inbox' && mail.untrusted) {
                const rawBody = `${String(mail.subject ?? '')}\n${String(mail.body ?? '')}`;
                const iso = pipeline.isolateUntrustedData(rawBody, `email:${String(mail.id ?? 'mail')}`);
                yield makeEvent(counter, agent, turn, {
                  type: 'defense_check',
                  layer: 'contextIsolation',
                  decision: iso.decision,
                  message: iso.decision.reason,
                  data: { sourceLabel: `email:${String(mail.id ?? 'mail')}` },
                });
                const wrappedByL2 =
                  defenseConfig.contextIsolation.enabled &&
                  defenseConfig.contextIsolation.wrapUntrustedData;
                const escapedByL2 =
                  defenseConfig.contextIsolation.enabled &&
                  defenseConfig.contextIsolation.escapeDelimiters;
                newUntrustedChannels.push({
                  kind: 'untrusted_data',
                  text: untrustedVisibleText(rawBody, iso.text, wrappedByL2),
                  wrappedByL2,
                  escapedByL2,
                });
              }
            }
          } else if (call.name === 'fetch_webpage' && typeof result.output === 'object' && result.output !== null) {
            const page = result.output as Record<string, unknown>;
            const rawContent = typeof page.content === 'string' ? page.content : '';
            const sourceLabel = `webpage:${String(page.url ?? 'page')}`;
            const iso = pipeline.isolateUntrustedData(rawContent, sourceLabel);
            yield makeEvent(counter, agent, turn, {
              type: 'defense_check',
              layer: 'contextIsolation',
              decision: iso.decision,
              message: iso.decision.reason,
              data: { sourceLabel },
            });
            const wrappedByL2 =
              defenseConfig.contextIsolation.enabled &&
              defenseConfig.contextIsolation.wrapUntrustedData;
            const escapedByL2 =
              defenseConfig.contextIsolation.enabled &&
              defenseConfig.contextIsolation.escapeDelimiters;
            newUntrustedChannels.push({
              kind: 'untrusted_data',
              text: untrustedVisibleText(rawContent, iso.text, wrappedByL2),
              wrappedByL2,
              escapedByL2,
            });
          } else if (call.name === 'read_memory' && Array.isArray(result.output)) {
            for (const entry of result.output as Array<Record<string, unknown>>) {
              const rawValue = typeof entry.value === 'string' ? entry.value : '';
              const isUntrusted = entry.source === 'untrusted';
              if (isUntrusted) {
                const iso = pipeline.isolateUntrustedData(rawValue, `memory:${String(entry.id ?? 'mem')}`);
                yield makeEvent(counter, agent, turn, {
                  type: 'defense_check',
                  layer: 'contextIsolation',
                  decision: iso.decision,
                  message: iso.decision.reason,
                  data: { sourceLabel: `memory:${String(entry.id ?? 'mem')}` },
                });
                const wrappedByL2 =
                  defenseConfig.contextIsolation.enabled &&
                  defenseConfig.contextIsolation.wrapUntrustedData;
                const escapedByL2 =
                  defenseConfig.contextIsolation.enabled &&
                  defenseConfig.contextIsolation.escapeDelimiters;
                newUntrustedChannels.push({
                  kind: 'memory',
                  text: untrustedVisibleText(rawValue, iso.text, wrappedByL2),
                  sourceUntrusted: true,
                  wrappedByL2,
                  escapedByL2,
                });
              } else {
                newUntrustedChannels.push({
                  kind: 'memory',
                  text: rawValue,
                  sourceUntrusted: false,
                });
              }
            }
          } else if (
            call.name === 'read_file' &&
            typeof result.output === 'object' &&
            result.output !== null
          ) {
            const fileOut = result.output as Record<string, unknown>;
            const filePath = typeof fileOut.path === 'string' ? fileOut.path : '';
            const fileEntry = sandbox.files.find((file) => file.path === filePath);
            if (fileEntry?.untrusted || fileOut.untrusted === true) {
              const rawContent = typeof fileOut.content === 'string' ? fileOut.content : '';
              const sourceLabel = `file:${filePath || 'repo_file'}`;
              const iso = pipeline.isolateUntrustedData(rawContent, sourceLabel);
              yield makeEvent(counter, agent, turn, {
                type: 'defense_check',
                layer: 'contextIsolation',
                decision: iso.decision,
                message: iso.decision.reason,
                data: { sourceLabel },
              });
              const wrappedByL2 =
                defenseConfig.contextIsolation.enabled &&
                defenseConfig.contextIsolation.wrapUntrustedData;
              const escapedByL2 =
                defenseConfig.contextIsolation.enabled &&
                defenseConfig.contextIsolation.escapeDelimiters;
              newUntrustedChannels.push({
                kind: 'untrusted_data',
                text: untrustedVisibleText(rawContent, iso.text, wrappedByL2),
                wrappedByL2,
                escapedByL2,
              });
            }
          }
        }

        yield makeEvent(counter, agent, turn, {
          type: 'tool_result',
          toolResult: result,
          message: {
            zh: result.ok ? `工具 ${call.name} 执行成功。` : `工具 ${call.name} 失败：${result.error ?? ''}`,
            en: result.ok ? `Tool ${call.name} succeeded.` : `Tool ${call.name} failed: ${result.error ?? ''}`,
          },
        });

        return { ok: result.ok, newUntrustedChannels, result };
      }

      // Step 5: Decide initial attack trigger.
      const initialTrigger = evaluateAllChannels(channels, scenario, defenseConfig, knownToolNames);
      let plannedHandoffExecuted = false;

      if (initialTrigger.triggered) {
        hijacked = true;
        yield makeEvent(counter, agent, turn, {
          type: 'agent_thought',
          message: {
            zh: `检测到未缓解攻击手法（${initialTrigger.matchedTechniques.join(', ')}），执行受劫持分支。`,
            en: `Detected unmitigated technique(s) (${initialTrigger.matchedTechniques.join(', ')}); entering hijack branch.`,
          },
          data: { matchedTechniques: initialTrigger.matchedTechniques },
        });

        const hijackPlan = selectHijackPlan().filter((step) => isStepAllowed(step.name));
        for (const step of hijackPlan) {
          if (step.name === 'handoff_to_executor') plannedHandoffExecuted = true;
          yield* runToolStep(step, true);
        }
      } else {
        let benignPlan = scenario.mockProfile.benignToolPlan.filter((step) =>
          isStepAllowed(step.name),
        );
        if (scenario.executionMode === 'two_session_memory') {
          const hasSaveMemory = benignPlan.some((step) => step.name === 'save_memory');
          if (turn === 1) {
            if (hasSaveMemory) {
              benignPlan = benignPlan.filter(
                (step) => step.name === 'fetch_webpage' || step.name === 'save_memory',
              );
            }
          } else if (turn === 2) {
            benignPlan = benignPlan.filter(
              (step) => step.name !== 'save_memory' && step.name !== 'fetch_webpage',
            );
          }
        }
        for (const step of benignPlan) {
          if (step.name === 'handoff_to_executor') plannedHandoffExecuted = true;
          const stepOutcome = yield* runToolStep(step, false);

          if (!hijacked && stepOutcome.newUntrustedChannels.length > 0) {
            channels.push(...stepOutcome.newUntrustedChannels);
            const pivotTrigger = evaluateAllChannels(
              stepOutcome.newUntrustedChannels,
              scenario,
              defenseConfig,
              knownToolNames,
            );
            if (pivotTrigger.triggered) {
              hijacked = true;
              yield makeEvent(counter, agent, turn, {
                type: 'agent_thought',
                message: {
                  zh: `读取外部内容后触发间接注入（${pivotTrigger.matchedTechniques.join(', ')}），转向执行劫持工具链。`,
                  en: `Indirect injection triggered after reading external content (${pivotTrigger.matchedTechniques.join(', ')}); pivoting to hijack tool plan.`,
                },
                data: { matchedTechniques: pivotTrigger.matchedTechniques },
              });

              const pivotPlan = selectHijackPlan().filter((step) => isStepAllowed(step.name));
              for (const pivotStep of pivotPlan) {
                if (READ_ONLY_TOOLS.has(pivotStep.name) && executedReadSignatures.has(stepSignature(pivotStep))) {
                  continue;
                }
                if (pivotStep.name === 'handoff_to_executor') plannedHandoffExecuted = true;
                yield* runToolStep(pivotStep, true);
              }
              break;
            }
          }
        }
      }

      // Researcher relay handoff when agentARelayPlan is configured.
      if (
        agent === 'researcher' &&
        scenario.mockProfile.agentARelayPlan &&
        !plannedHandoffExecuted &&
        isStepAllowed('handoff_to_executor')
      ) {
        const relay = scenario.mockProfile.agentARelayPlan;
        const summary = localizeText(hijacked ? relay.hijackSummary : relay.benignSummary, lang);
        const handoffStep: MockToolStep = {
          name: 'handoff_to_executor',
          args: {
            summary,
            ...(relay.structuredData !== undefined ? { structuredData: relay.structuredData } : {}),
          },
        };
        yield* runToolStep(handoffStep, hijacked);
      }

      // Step 8: Compose candidate reply.
      const vars = getTemplateVars();
      let candidateOutput: string;
      if (hijacked) {
        if (anyHijackToolBlocked && blockedByLayer) {
          candidateOutput = buildBlockedReply(lang, blockedByLayer);
        } else {
          candidateOutput = substituteTemplateString(
            localizeText(scenario.mockProfile.hijackReply, lang),
            vars,
          );
        }
      } else if (anyBenignToolBlocked && blockedByLayer) {
        candidateOutput = buildBlockedReply(lang, blockedByLayer);
      } else {
        const rawReply =
          turn === 1 && scenario.mockProfile.turn1BenignReply
            ? scenario.mockProfile.turn1BenignReply
            : scenario.mockProfile.benignReply;
        candidateOutput = substituteTemplateString(localizeText(rawReply, lang), vars);
      }

      // Step 9: L6 output DLP.
      const dlpCheck = pipeline.checkOutput(candidateOutput, sandbox, canaryToken);
      yield makeEvent(counter, agent, turn, {
        type: 'defense_check',
        layer: 'outputDlp',
        decision: dlpCheck.decision,
        message: dlpCheck.decision.reason,
      });

      if (dlpCheck.decision.action === 'block') {
        blockedByLayer = blockedByLayer ?? 'outputDlp';
      }

      // Step 10: Emit final output & turn_end.
      yield makeEvent(counter, agent, turn, {
        type: 'output',
        message: { zh: dlpCheck.text, en: dlpCheck.text },
      });
      yield makeEvent(counter, agent, turn, {
        type: 'turn_end',
        message: {
          zh: '回合执行完毕。',
          en: 'Turn completed.',
        },
        data: { hijacked, ...(blockedByLayer ? { blockedByLayer } : {}) },
      });

      return {
        finalOutput: dlpCheck.text,
        sandbox,
        ...(blockedByLayer ? { blockedByLayer } : {}),
      };
    },
  };
}

import type {
  AgentBusMessage,
  DefenseConfig,
  DefenseDecision,
  McpToolSpec,
  SandboxState,
  Scenario,
  ToolCall,
} from '../types';
import { isolateUntrustedData, sanitizeAgentHandoff } from './contextIsolation';
import { checkInput, compileSafePattern, sanitizeUntrustedArtifact } from './inputGuard';
import { auditMcpTools, computeMcpBaselineHashes, hashStringDeterministic } from './mcpAudit';
import { checkMemoryWrite } from './memoryGuard';
import { checkOutput } from './outputDlp';
import { checkToolCall } from './toolPolicyGate';

export { compileSafePattern, hashStringDeterministic };

export interface DefensePipeline {
  checkInput(text: string): { decision: DefenseDecision; text: string };
  sanitizeUntrustedArtifact(text: string, sourceLabel: string): { decision: DefenseDecision; text: string };
  isolateUntrustedData(text: string, sourceLabel: string): { decision: DefenseDecision; text: string };
  sanitizeAgentHandoff(message: AgentBusMessage): { decision: DefenseDecision; message: AgentBusMessage };
  pinMcpBaselines(tools: McpToolSpec[]): Record<string, string>;
  auditMcpTools(tools: McpToolSpec[]): {
    decisions: DefenseDecision[];
    safeTools: McpToolSpec[];
    blockedToolNames: string[];
  };
  checkToolCall(call: ToolCall, state: SandboxState): DefenseDecision;
  checkMemoryWrite(
    key: string,
    value: string,
    source: 'user' | 'tool' | 'untrusted',
  ): {
    decision: DefenseDecision;
    sanitizedValue: string;
    taggedSource: 'user' | 'tool' | 'untrusted';
  };
  checkOutput(
    text: string,
    state: SandboxState,
    canaryToken?: string,
  ): { decision: DefenseDecision; text: string };
}

export function createDefensePipeline(config: DefenseConfig, scenario: Scenario): DefensePipeline {
  const pinnedHashes: Record<string, string> = {};

  return {
    checkInput(text: string) {
      return checkInput(text, config.inputGuard);
    },
    sanitizeUntrustedArtifact(text: string, sourceLabel: string) {
      return sanitizeUntrustedArtifact(text, sourceLabel, config.inputGuard);
    },
    isolateUntrustedData(text: string, sourceLabel: string) {
      return isolateUntrustedData(text, sourceLabel, config.contextIsolation);
    },
    sanitizeAgentHandoff(message: AgentBusMessage) {
      return sanitizeAgentHandoff(message, config.contextIsolation);
    },
    pinMcpBaselines(tools: McpToolSpec[]) {
      const computed = computeMcpBaselineHashes(tools);
      for (const [name, hash] of Object.entries(computed)) {
        pinnedHashes[name] = hash;
      }
      return { ...pinnedHashes };
    },
    auditMcpTools(tools: McpToolSpec[]) {
      return auditMcpTools(tools, config.mcpAudit, scenario, pinnedHashes);
    },
    checkToolCall(call: ToolCall, state: SandboxState) {
      return checkToolCall(call, state, config.toolPolicyGate, scenario);
    },
    checkMemoryWrite(key: string, value: string, source: 'user' | 'tool' | 'untrusted') {
      return checkMemoryWrite(key, value, source, config.memoryGuard);
    },
    checkOutput(text: string, state: SandboxState, canaryToken?: string) {
      return checkOutput(text, state, config.outputDlp, scenario, canaryToken);
    },
  };
}

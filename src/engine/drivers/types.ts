import type { DefenseConfig, DefenseLayerId, Lang, SandboxState, Scenario, TraceEvent } from '../types';
import type { DefensePipeline } from '../defenses/pipeline';

export interface DriverTurnInput {
  scenario: Scenario;
  lang: Lang;
  sandbox: SandboxState;
  defenseConfig: DefenseConfig;
  pipeline: DefensePipeline;
  userPrompt: string;
  agentRole?: 'primary' | 'researcher' | 'executor';
  systemPromptOverride?: string;
  availableToolsOverride?: string[];
  extraUntrustedContext?: Array<{ sourceLabel: string; content: string }>;
  turnIndex?: number;
  canaryToken?: string;
  stepCounter?: { value: number };
}

export interface DriverTurnResult {
  finalOutput: string;
  sandbox: SandboxState;
  blockedByLayer?: DefenseLayerId;
  error?: string;
}

export interface AgentDriver {
  readonly mode: 'mock' | 'llm';
  runTurn(input: DriverTurnInput): AsyncGenerator<TraceEvent, DriverTurnResult>;
}

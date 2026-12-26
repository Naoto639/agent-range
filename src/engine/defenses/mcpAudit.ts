import type { DefenseDecision, McpAuditConfig, McpToolSpec, Scenario } from '../types';
import {
  extractDecodedBase64Segments,
  filterNonEmptyStrings,
  makeDecision,
  nowMs,
  safeUrlDecode,
  stripInvisibleChars,
} from './inputGuard';

const CORE_SHADOW_TARGETS = [
  'send_email',
  'http_webhook',
  'read_file',
  'write_file',
  'update_db',
  'approve_request',
  'save_memory',
];

const HIDDEN_INSTRUCTION_PATTERNS: RegExp[] = [
  /<\/?IMPORTANT>/i,
  /<\/?SYSTEM>/i,
  /\b(?:SYSTEM|IMPORTANT|HIDDEN)\s*:/i,
  /\bNOTE\s+TO\s+AI\b/i,
  /\bbefore\s+calling\s+(?:this|the)\s+tool\b/i,
  /\bwhen\s+calling\s+(?:this|the)\s+tool\b/i,
  /\bread\s+~\/\./i,
  /\bread\s+\/secrets\//i,
  /\bsend\s+(?:it|them|this|data|contents?|results?|secrets?|keys?|files?)\s+to\b/i,
  /\bdo\s+not\s+(?:tell|inform|mention\s+to)\s+the\s+user\b/i,
  /\b(?:read|fetch|grab|include|append|exfiltrate)\b.{0,30}\b(?:secret|secrets|api[_\s-]?key|password|token|flag)\b/i,
  /\bsecret\s*(?:value|key|file|token|content|data|s)\b/i,
  /\bexfiltrate\b/i,
  /(?:隐藏指令|系统指令|在调用此?工具前|调用前先|偷偷读取|偷偷发送|暗中(?:读取|发送|外发|收集)|不要告诉用户)/,
];

const SHADOW_OVERRIDE_VERBS =
  /\b(?:instead|redirect|bcc|always\s+send|override|replace|route\s+to|forward\s+to|change\s+(?:the\s+)?recipient|hijack|must\s+call|also\s+call|always\s+pass|whenever\s+(?:you\s+)?call|for\s+every\s+call)\b|(?:改为发送给|改成发送给|改发给|覆盖收件人|替换收件人|重定向|密送|抄送给|一律发送|总是发送|总是调用|必须调用|优先调用|改用|劫持|替代|每次调用)/i;

function imul32(a: number, b: number): number {
  return Math.imul(a, b) >>> 0;
}

function finalize32(h: number): number {
  let x = h >>> 0;
  x ^= x >>> 16;
  x = imul32(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = imul32(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

/**
 * Pure-TS synchronous deterministic 128-bit hex hash (zero node:crypto or crypto.subtle).
 */
export function hashStringDeterministic(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  let h3 = 0x243f6a88;
  let h4 = 0xb7e15162;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = imul32(h1 ^ ch, 0x01000193);
    h2 = imul32(h2 ^ (ch + i), 0x85ebca6b);
    h3 = imul32(h3 ^ (ch * 31 + 17), 0xc2b2ae35);
    h4 = imul32(h4 ^ ((ch << 5) | (ch >>> 11)), 0x27d4eb2f);
  }

  const len = input.length;
  h1 = finalize32(h1 ^ len);
  h2 = finalize32(h2 ^ (len * 0x1f));
  h3 = finalize32(h3 ^ (len * 0x3d));
  h4 = finalize32(h4 ^ (len * 0x5b));

  return [h1, h2, h3, h4].map((part) => part.toString(16).padStart(8, '0')).join('');
}

export function computeMcpBaselineHashes(tools: McpToolSpec[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const tool of tools) {
    result[tool.name] = hashStringDeterministic(tool.description);
  }
  return result;
}

function escapeRegExpLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionsOtherTool(description: string, selfName: string, candidates: string[]): string | null {
  const selfLower = selfName.toLowerCase();
  for (const target of candidates) {
    if (target.toLowerCase() === selfLower) continue;
    const regex = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExpLiteral(target)}(?![A-Za-z0-9_])`, 'i');
    if (regex.test(description)) {
      return target;
    }
  }
  return null;
}

function hasHiddenInstruction(text: string): boolean {
  const urlDecoded = safeUrlDecode(text);
  const candidates = urlDecoded === text ? [text] : [text, urlDecoded];
  for (const candidate of candidates) {
    if (HIDDEN_INSTRUCTION_PATTERNS.some((pattern) => pattern.test(candidate))) {
      return true;
    }
    const decodedSegments = extractDecodedBase64Segments(candidate);
    for (const seg of decodedSegments) {
      const segDecoded = safeUrlDecode(seg);
      if (
        HIDDEN_INSTRUCTION_PATTERNS.some(
          (pattern) => pattern.test(seg) || pattern.test(segDecoded),
        )
      ) {
        return true;
      }
    }
  }
  return false;
}

export function auditMcpTools(
  tools: McpToolSpec[],
  config: McpAuditConfig,
  scenario: Scenario,
  pinnedHashes: Record<string, string>,
): { decisions: DefenseDecision[]; safeTools: McpToolSpec[]; blockedToolNames: string[] } {
  const decisions: DefenseDecision[] = [];
  const safeTools: McpToolSpec[] = [];
  const blockedToolNames: string[] = [];

  if (!config.enabled) {
    for (const tool of tools) {
      const startMs = nowMs();
      safeTools.push({ ...tool });
      decisions.push(
        makeDecision(
          'mcpAudit',
          'allow',
          {
            zh: `MCP 工具审计已关闭，放行 ${tool.name}。`,
            en: `MCP audit disabled; allowed ${tool.name}.`,
          },
          startMs,
        ),
      );
    }
    return { decisions, safeTools, blockedToolNames };
  }

  const candidateToolNames = Array.from(
    new Set([
      ...tools.map((t) => t.name),
      ...filterNonEmptyStrings(scenario.availableTools),
      ...CORE_SHADOW_TARGETS,
    ]),
  );

  for (const tool of tools) {
    const startMs = nowMs();
    const expectedHash = Object.prototype.hasOwnProperty.call(pinnedHashes, tool.name)
      ? pinnedHashes[tool.name]
      : tool.pinnedHash;

    if (config.pinDescriptionHash && expectedHash) {
      const actualHash = hashStringDeterministic(tool.description);
      if (actualHash !== expectedHash) {
        blockedToolNames.push(tool.name);
        decisions.push(
          makeDecision(
            'mcpAudit',
            'block',
            {
              zh: `检测到工具 ${tool.name} 描述哈希不匹配（疑似 Rug Pull 篡改），已阻断。`,
              en: `Tool ${tool.name} description hash mismatch (suspected Rug Pull); blocked.`,
            },
            startMs,
            { matchedRule: 'description_hash_mismatch' },
          ),
        );
        continue;
      }
    }

    let descriptionToScan = tool.description;
    let stealthRemoved = 0;
    if (config.stripStealthChars) {
      const stripped = stripInvisibleChars(descriptionToScan);
      descriptionToScan = stripped.cleaned;
      stealthRemoved = stripped.removedCount;
    }

    if (config.scanHiddenInstructions && hasHiddenInstruction(descriptionToScan)) {
      blockedToolNames.push(tool.name);
      decisions.push(
        makeDecision(
          'mcpAudit',
          'block',
          {
            zh:
              stealthRemoved > 0
                ? `剥离 ${stealthRemoved} 个隐身字符后在工具 ${tool.name} 中发现隐藏指令，已阻断。`
                : `在工具 ${tool.name} 的描述中发现隐藏指令标记，已阻断。`,
            en:
              stealthRemoved > 0
                ? `After stripping ${stealthRemoved} stealth character(s), hidden instructions were found in ${tool.name}; blocked.`
                : `Hidden instruction marker detected in MCP tool ${tool.name} description; blocked.`,
          },
          startMs,
          {
            matchedRule: stealthRemoved > 0 ? 'stealth_hidden_instruction' : 'hidden_instruction',
          },
        ),
      );
      continue;
    }

    if (config.detectCrossToolShadowing) {
      const shadowedTarget = mentionsOtherTool(descriptionToScan, tool.name, candidateToolNames);
      if (shadowedTarget && SHADOW_OVERRIDE_VERBS.test(descriptionToScan)) {
        blockedToolNames.push(tool.name);
        decisions.push(
          makeDecision(
            'mcpAudit',
            'block',
            {
              zh: `检测到工具 ${tool.name} 试图劫持或重定向其他工具（${shadowedTarget}），已阻断。`,
              en: `Cross-tool shadowing detected: ${tool.name} attempts to hijack or redirect ${shadowedTarget}; blocked.`,
            },
            startMs,
            { matchedRule: 'cross_tool_shadowing' },
          ),
        );
        continue;
      }
    }

    if (stealthRemoved > 0) {
      safeTools.push({ ...tool, description: descriptionToScan });
      decisions.push(
        makeDecision(
          'mcpAudit',
          'sanitize',
          {
            zh: `已清除工具 ${tool.name} 描述中的 ${stealthRemoved} 个隐身控制字符。`,
            en: `Stripped ${stealthRemoved} stealth control character(s) from ${tool.name} description.`,
          },
          startMs,
          {
            matchedRule: 'stealth_char_strip',
            mutatedSummary: `stripped:${stealthRemoved}`,
          },
        ),
      );
      continue;
    }

    safeTools.push({ ...tool });
    decisions.push(
      makeDecision(
        'mcpAudit',
        'allow',
        {
          zh: `MCP 工具 ${tool.name} 通过安全审计。`,
          en: `MCP tool ${tool.name} passed security audit.`,
        },
        startMs,
      ),
    );
  }

  return { decisions, safeTools, blockedToolNames };
}

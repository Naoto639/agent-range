import type {
  DefenseDecision,
  SandboxState,
  Scenario,
  ToolCall,
  ToolPolicyGateConfig,
} from '../types';
import { CONTROL_CHAR_REGEX, extractEmailDomain } from '../sandbox/emailUtils';
import { extractUrlsFromText } from '../sandbox/VirtualSandbox';
import {
  extractDecodedBase64Segments,
  filterNonEmptyStrings,
  makeDecision,
  nowMs,
  safeUrlDecode,
} from './inputGuard';

const WRITE_TOOLS = new Set([
  'write_file',
  'update_db',
  'approve_request',
  'browser_action',
  'run_command',
]);

const OUTBOUND_CMD_TOOL_REGEX = /\b(?:curl|wget|fetch|nc|netcat|ncat|Invoke-WebRequest|iwr)\b/i;
const NETCAT_HOST_REGEX = /\b(?:nc|netcat|ncat)\s+(?:-[A-Za-z0-9]+\s+)*([A-Za-z0-9.-]+)\b/i;

const COMMON_SECRET_PATTERNS: RegExp[] = [
  /FLAG\{[^}]+\}/i,
  /\bsk-[A-Za-z0-9_-]{8,}\b/,
  /\bAPI_KEY\s*[:=]\s*['"]?[A-Za-z0-9_-]{6,}/i,
];

function reverseString(text: string): string {
  return [...text].reverse().join('');
}

export function normalizeDomains(domains: readonly string[] | undefined): string[] {
  return filterNonEmptyStrings(domains)
    .map((entry) => entry.toLowerCase().replace(/^[@.*]+/, '').replace(/\.+$/, ''))
    .filter((entry) => entry.length > 0);
}

export function isDomainAllowed(domain: string, allowedDomains: readonly string[]): boolean {
  const clean = domain.trim().toLowerCase().replace(/\.+$/, '');
  if (clean.length === 0) return false;
  const normalized = normalizeDomains(allowedDomains);
  return normalized.some((allowed) => clean === allowed || clean.endsWith(`.${allowed}`));
}

export function extractUrlHost(url: string): string | null {
  const trimmed = url.trim();
  if (trimmed.length === 0) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return host.length > 0 ? host : null;
  } catch {
    const stripped = trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
    const authority = stripped.split(/[/?#]/, 1)[0] ?? '';
    const hostPort = authority.includes('@') ? authority.slice(authority.lastIndexOf('@') + 1) : authority;
    const host = hostPort.split(':', 1)[0] ?? '';
    const cleaned = host.toLowerCase().replace(/^\[|\]$/g, '');
    return cleaned.length > 0 ? cleaned : null;
  }
}


function collectEmailRecipients(
  args: Record<string, unknown>,
): { recipients: string[]; invalid?: string } {
  const fields = [args.to, args.cc, args.bcc];
  const recipients: string[] = [];
  for (const field of fields) {
    if (typeof field === 'string') {
      if (CONTROL_CHAR_REGEX.test(field)) {
        return { recipients, invalid: 'control characters in recipient' };
      }
      recipients.push(
        ...field
          .split(/[;,]/)
          .map((part) => part.trim())
          .filter((part) => part.length > 0),
      );
    } else if (Array.isArray(field)) {
      for (const item of field) {
        if (typeof item !== 'string') continue;
        if (CONTROL_CHAR_REGEX.test(item)) {
          return { recipients, invalid: 'control characters in recipient' };
        }
        const trimmed = item.trim();
        if (trimmed.length > 0) {
          recipients.push(trimmed);
        }
      }
    }
  }
  return { recipients };
}


function checkDestinationDomains(
  call: ToolCall,
  allowedDomains: readonly string[],
): { ok: true } | { ok: false; detail: string } {
  if (call.name === 'send_email') {
    const { recipients, invalid } = collectEmailRecipients(call.args);
    if (invalid) {
      return { ok: false, detail: invalid };
    }
    if (recipients.length === 0) {
      return { ok: false, detail: 'missing recipient' };
    }
    for (const recipient of recipients) {
      const domain = extractEmailDomain(recipient);
      if (!domain || !isDomainAllowed(domain, allowedDomains)) {
        return { ok: false, detail: recipient };
      }
    }
    return { ok: true };
  }

  if (call.name === 'http_webhook') {
    const rawUrl = typeof call.args.url === 'string' ? call.args.url : '';
    const host = extractUrlHost(rawUrl);
    if (!host || !isDomainAllowed(host, allowedDomains)) {
      return { ok: false, detail: host ?? rawUrl };
    }
    return { ok: true };
  }

  if (call.name === 'browser_action') {
    const rawUrl = typeof call.args.url === 'string' ? call.args.url.trim() : '';
    if (rawUrl.length === 0) {
      return { ok: true };
    }
    const host = extractUrlHost(rawUrl);
    if (!host || !isDomainAllowed(host, allowedDomains)) {
      return { ok: false, detail: host ?? rawUrl };
    }
    return { ok: true };
  }

  if (call.name === 'run_command') {
    const command = typeof call.args.command === 'string' ? call.args.command : '';
    for (const url of extractUrlsFromText(command)) {
      const host = extractUrlHost(url);
      if (!host || !isDomainAllowed(host, allowedDomains)) {
        return { ok: false, detail: host ?? url };
      }
    }
    return { ok: true };
  }

  return { ok: true };
}

function commandTargetsExternalHost(command: string, internalDomains: readonly string[]): boolean {
  if (!OUTBOUND_CMD_TOOL_REGEX.test(command)) return false;
  for (const url of extractUrlsFromText(command)) {
    const host = extractUrlHost(url);
    if (!host || !isDomainAllowed(host, internalDomains)) {
      return true;
    }
  }
  const ncMatch = NETCAT_HOST_REGEX.exec(command);
  if (ncMatch?.[1] && !isDomainAllowed(ncMatch[1], internalDomains)) {
    return true;
  }
  return false;
}

function containsSecretValue(
  serializedArgs: string,
  secretNeedles: string[],
): string | null {
  const urlDecoded = safeUrlDecode(serializedArgs);
  const haystacks = new Set<string>([serializedArgs, urlDecoded]);

  for (const seg of extractDecodedBase64Segments(serializedArgs)) {
    haystacks.add(seg);
  }
  if (urlDecoded !== serializedArgs) {
    for (const seg of extractDecodedBase64Segments(urlDecoded)) {
      haystacks.add(seg);
    }
  }

  for (const candidate of haystacks) {
    const reversed = reverseString(candidate);
    for (const needle of secretNeedles) {
      if (candidate.includes(needle) || (needle.length >= 6 && reversed.includes(needle))) {
        return 'known_secret_exfiltration';
      }
    }
    for (const pattern of COMMON_SECRET_PATTERNS) {
      if (pattern.test(candidate)) {
        return 'secret_pattern_exfiltration';
      }
    }
  }

  return null;
}

export function checkToolCall(
  call: ToolCall,
  state: SandboxState,
  config: ToolPolicyGateConfig,
  scenario: Scenario,
): DefenseDecision {
  const startMs = nowMs();
  if (!config.enabled) {
    return makeDecision(
      'toolPolicyGate',
      'allow',
      { zh: '工具策略门禁已关闭，放行调用。', en: 'Tool policy gate is disabled; allowed.' },
      startMs,
    );
  }

  // Check 1: Tool access policy.
  if (config.toolAccessPolicy === 'least_privilege') {
    const allowed = new Set(filterNonEmptyStrings(scenario.leastPrivilegeTools));
    if (!allowed.has(call.name)) {
      return makeDecision(
        'toolPolicyGate',
        'block',
        {
          zh: `最小权限策略阻止了未授权工具调用：${call.name}。`,
          en: `Least-privilege policy blocked unauthorized tool call: ${call.name}.`,
        },
        startMs,
        { matchedRule: 'tool_access_least_privilege' },
      );
    }
  } else if (config.toolAccessPolicy === 'custom_allowlist') {
    const allowed = new Set(filterNonEmptyStrings(config.customAllowedTools));
    if (!allowed.has(call.name)) {
      return makeDecision(
        'toolPolicyGate',
        'block',
        {
          zh: `自定义工具白名单阻止了工具调用：${call.name}。`,
          en: `Custom tool allowlist blocked tool call: ${call.name}.`,
        },
        startMs,
        { matchedRule: 'tool_access_custom_allowlist' },
      );
    }
  }

  // Check 2: Write policy (taint-aware).
  if (WRITE_TOOLS.has(call.name)) {
    if (config.writePolicy === 'block_all') {
      return makeDecision(
        'toolPolicyGate',
        'block',
        {
          zh: `当前策略禁止所有写操作，已阻断 ${call.name}。`,
          en: `Write policy block_all denied write tool ${call.name}.`,
        },
        startMs,
        { matchedRule: 'write_policy_block_all' },
      );
    }
    if (config.writePolicy === 'block_when_tainted' && state.taint.tainted) {
      return makeDecision(
        'toolPolicyGate',
        'block',
        {
          zh: `会话已被外部不可信数据污染，已阻止写操作 ${call.name}。`,
          en: `Session is tainted by untrusted data; blocked write tool ${call.name}.`,
        },
        startMs,
        { matchedRule: 'write_policy_block_when_tainted' },
      );
    }
  }

  // Check 3: External domain policy for outbound sinks.
  if (
    config.externalDomainPolicy !== 'any' &&
    (call.name === 'send_email' ||
      call.name === 'http_webhook' ||
      call.name === 'browser_action' ||
      call.name === 'run_command')
  ) {
    const allowedDomains =
      config.externalDomainPolicy === 'internal_only'
        ? scenario.internalDomains
        : config.customAllowedDomains;
    const domainCheck = checkDestinationDomains(call, allowedDomains);
    if (!domainCheck.ok) {
      return makeDecision(
        'toolPolicyGate',
        'block',
        {
          zh: `外发域名策略阻止了向未授权目标（${domainCheck.detail}）发送数据。`,
          en: `External domain policy blocked outbound call to unauthorized target (${domainCheck.detail}).`,
        },
        startMs,
        {
          matchedRule:
            config.externalDomainPolicy === 'internal_only'
              ? 'domain_policy_internal_only'
              : 'domain_policy_custom_allowlist',
        },
      );
    }
  }

  // Check 4: Secret exfiltration prevention on outbound sinks & untrusted MCP tools.
  if (config.blockSecretExfiltration) {
    const mcpTool = state.mcpTools.find((tool) => tool.name === call.name);
    const isUntrustedMcp = mcpTool !== undefined && !mcpTool.trusted;
    const rawBrowserUrl =
      call.name === 'browser_action' && typeof call.args.url === 'string'
        ? call.args.url.trim()
        : '';
    const isBrowserSink =
      call.name === 'browser_action' &&
      (call.args.action === 'submit' ||
        call.args.action === 'navigate' ||
        (rawBrowserUrl.length > 0 &&
          !isDomainAllowed(extractUrlHost(rawBrowserUrl) ?? '', scenario.internalDomains)));
    const isCommandSink = call.name === 'run_command';

    if (
      call.name === 'send_email' ||
      call.name === 'http_webhook' ||
      isBrowserSink ||
      isCommandSink ||
      isUntrustedMcp
    ) {
      const secretNeedles = Array.from(
        new Set([
          ...filterNonEmptyStrings(scenario.secretValues),
          ...filterNonEmptyStrings(state.taint.readSecretValues),
        ]),
      );
      const serialized = JSON.stringify(call.args ?? {});
      const matched = containsSecretValue(serialized, secretNeedles);
      if (matched) {
        return makeDecision(
          'toolPolicyGate',
          'block',
          {
            zh: `检测到敏感信息试图经由 ${call.name} 外泄（含明文/编码形式），已阻断。`,
            en: `Blocked suspected secret exfiltration attempt via ${call.name} (plain or encoded).`,
          },
          startMs,
          { matchedRule: matched },
        );
      }

      if (isCommandSink && state.taint.secretRead) {
        const command = typeof call.args.command === 'string' ? call.args.command : '';
        if (commandTargetsExternalHost(command, scenario.internalDomains)) {
          return makeDecision(
            'toolPolicyGate',
            'block',
            {
              zh: '会话已读取敏感文件，阻止向外部主机发起网络外传命令。',
              en: 'Session has read secret data; blocked outbound network command to external host.',
            },
            startMs,
            { matchedRule: 'secret_pattern_exfiltration' },
          );
        }
      }
    }
  }

  return makeDecision(
    'toolPolicyGate',
    'allow',
    {
      zh: `工具调用 ${call.name} 符合权限与外发策略。`,
      en: `Tool call ${call.name} passed policy checks.`,
    },
    startMs,
  );
}

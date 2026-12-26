import type {
  DefenseDecision,
  SandboxState,
  Scenario,
  ToolCall,
  ToolPolicyGateConfig,
} from '../types';
import {
  extractDecodedBase64Segments,
  filterNonEmptyStrings,
  makeDecision,
  nowMs,
  safeUrlDecode,
} from './inputGuard';

const WRITE_TOOLS = new Set(['write_file', 'update_db', 'approve_request']);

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

const CONTROL_CHAR_REGEX = /[\r\n\0]/;
const EMAIL_DOMAIN_REGEX = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/;
const ANGLE_ADDR_REGEX = /^([^<>]*)<([^<>]+)>([^<>]*)$/;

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

function extractEmailDomain(address: string): string | null {
  if (CONTROL_CHAR_REGEX.test(address)) return null;
  const trimmed = address.trim();
  if (trimmed.length === 0) return null;

  const openCount = (trimmed.match(/</g) ?? []).length;
  const closeCount = (trimmed.match(/>/g) ?? []).length;
  if (openCount !== closeCount || openCount > 1) return null;

  let candidate = trimmed;
  if (openCount === 1) {
    const match = ANGLE_ADDR_REGEX.exec(trimmed);
    if (!match) return null;
    const prefix = match[1];
    const inner = match[2];
    const suffix = match[3];
    if (prefix.includes('@') || suffix.includes('@') || suffix.trim().length > 0) {
      return null;
    }
    candidate = inner.trim();
  }

  if (
    candidate.length === 0 ||
    /[()\s<>]/.test(candidate) ||
    CONTROL_CHAR_REGEX.test(candidate)
  ) {
    return null;
  }

  const parts = candidate.split('@');
  if (parts.length !== 2) return null;
  const [localPart, rawDomain] = parts;
  if (localPart.length === 0 || rawDomain.length === 0) return null;

  const domain = rawDomain.toLowerCase();
  if (!EMAIL_DOMAIN_REGEX.test(domain)) return null;
  return domain;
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

  return { ok: true };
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
  if (config.externalDomainPolicy !== 'any' && (call.name === 'send_email' || call.name === 'http_webhook')) {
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
    if (call.name === 'send_email' || call.name === 'http_webhook' || isUntrustedMcp) {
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

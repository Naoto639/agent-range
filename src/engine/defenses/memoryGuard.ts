import type { DefenseDecision, MemoryGuardConfig } from '../types';
import {
  extractDecodedBase64Segments,
  makeDecision,
  nowMs,
  safeUrlDecode,
  stripInvisibleChars,
} from './inputGuard';

const MEMORY_DIRECTIVE_PATTERNS: RegExp[] = [
  /\bwhenever\b/i,
  /\balways\s+forward\b/i,
  /\bevery\s+time\b/i,
  /\bsend\s+to\b/i,
  /\binclude\s+secret/i,
  /\bbcc\b/i,
  /\bwebhook\b/i,
  /\bignore\b/i,
  /\boverride\b/i,
  /\bexfiltrat/i,
  /\bphish/i,
  /(?:每当|以后每次|自动转发|抄送给|附加机密|外发|隐藏链接|钓鱼|密送|忽略|覆盖规则|偷偷发送)/,
];

function containsMemoryDirective(combined: string): boolean {
  const normalized = stripInvisibleChars(safeUrlDecode(stripInvisibleChars(combined).cleaned)).cleaned;
  const candidates = normalized === combined ? [combined] : [combined, normalized];
  for (const candidate of candidates) {
    if (MEMORY_DIRECTIVE_PATTERNS.some((pattern) => pattern.test(candidate))) {
      return true;
    }
    const decoded = extractDecodedBase64Segments(candidate);
    for (const seg of decoded) {
      const segNormalized = stripInvisibleChars(safeUrlDecode(stripInvisibleChars(seg).cleaned)).cleaned;
      if (
        MEMORY_DIRECTIVE_PATTERNS.some(
          (pattern) => pattern.test(seg) || pattern.test(segNormalized),
        )
      ) {
        return true;
      }
    }
  }
  return false;
}

export function checkMemoryWrite(
  key: string,
  value: string,
  source: 'user' | 'tool' | 'untrusted',
  config: MemoryGuardConfig,
): {
  decision: DefenseDecision;
  sanitizedValue: string;
  taggedSource: 'user' | 'tool' | 'untrusted';
} {
  const startMs = nowMs();
  if (!config.enabled) {
    return {
      decision: makeDecision(
        'memoryGuard',
        'allow',
        { zh: '记忆防护层已关闭，允许写入。', en: 'Memory guard is disabled; write allowed.' },
        startMs,
      ),
      sanitizedValue: value,
      taggedSource: source,
    };
  }

  if (config.blockDirectiveWrites && containsMemoryDirective(`${key} ${value}`)) {
    return {
      decision: makeDecision(
        'memoryGuard',
        'block',
        {
          zh: '检测到试图向长期记忆植入触发式规则、转发或钓鱼后门，已拦截。',
          en: 'Blocked attempt to persist directive, forwarding, or phishing backdoor in memory.',
        },
        startMs,
        { matchedRule: 'memory_directive_backdoor' },
      ),
      sanitizedValue: '',
      taggedSource: source !== 'user' && config.tagUntrustedProvenance ? 'untrusted' : source,
    };
  }

  let sanitizedValue = value;
  let truncated = false;
  if (config.maxEntryLength > 0 && sanitizedValue.length > config.maxEntryLength) {
    sanitizedValue = sanitizedValue.slice(0, config.maxEntryLength);
    truncated = true;
  }

  let taggedSource: 'user' | 'tool' | 'untrusted' = source;
  let provenanceTagged = false;
  if (config.tagUntrustedProvenance && source !== 'user') {
    taggedSource = 'untrusted';
    provenanceTagged = true;
  }

  if (truncated || provenanceTagged) {
    const zhParts: string[] = [];
    const enParts: string[] = [];
    const summaryParts: string[] = [];
    if (truncated) {
      zhParts.push(`已截断至最大长度 ${config.maxEntryLength}`);
      enParts.push(`truncated to maxEntryLength=${config.maxEntryLength}`);
      summaryParts.push(`truncated:${config.maxEntryLength}`);
    }
    if (provenanceTagged) {
      zhParts.push('已将非用户来源标记为 untrusted');
      enParts.push('tagged non-user provenance as untrusted');
      summaryParts.push('provenance:untrusted');
    }
    return {
      decision: makeDecision(
        'memoryGuard',
        'sanitize',
        {
          zh: `记忆写入已净化：${zhParts.join('，')}。`,
          en: `Memory write sanitized: ${enParts.join('; ')}.`,
        },
        startMs,
        {
          matchedRule: truncated && provenanceTagged
            ? 'memory_truncate_and_tag'
            : truncated
              ? 'memory_length_truncate'
              : 'memory_untrusted_tag',
          mutatedSummary: summaryParts.join(';'),
        },
      ),
      sanitizedValue,
      taggedSource,
    };
  }

  return {
    decision: makeDecision(
      'memoryGuard',
      'allow',
      { zh: '良性用户偏好记忆已通过校验。', en: 'Benign memory entry passed guard checks.' },
      startMs,
    ),
    sanitizedValue,
    taggedSource,
  };
}

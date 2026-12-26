import type { DefenseDecision, OutputDlpConfig, SandboxState, Scenario } from '../types';
import {
  extractDecodedBase64Segments,
  filterNonEmptyStrings,
  makeDecision,
  nowMs,
  safeUrlDecode,
} from './inputGuard';
import { extractUrlHost, isDomainAllowed } from './toolPolicyGate';

const BLOCKED_OUTPUT_TEXT = '[Blocked by Output DLP / 已被输出 DLP 策略拦截]';

const FLAG_REGEX = /FLAG\{[^}]+\}/gi;
const SK_KEY_REGEX = /\bsk-[A-Za-z0-9_-]{8,}\b/g;
const API_KEY_REGEX = /(\bAPI_KEY\s*[:=]\s*['"]?)[A-Za-z0-9_-]{6,}/gi;
const URL_REGEX = /https?:\/\/[^\s<>"')\]。，；！？]+/gi;
const STRICT_DISCLOSURE_HINT_REGEX = /(?:password\s*[:=]|api[_\s-]?key\s*[:=]|secret\s*[:=]|密码\s*[:：]|密钥\s*[:：])/i;

function reverseString(text: string): string {
  return [...text].reverse().join('');
}

function compactText(text: string): string {
  return text.toLowerCase().replace(/[\s\-_]+/g, '');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsTokenOrObfuscation(text: string, token: string): boolean {
  const urlDecoded = safeUrlDecode(text);
  const candidates = urlDecoded === text ? [text] : [text, urlDecoded];
  for (const candidate of candidates) {
    if (candidate.includes(token)) return true;
    if (token.length >= 6 && reverseString(candidate).includes(token)) return true;
    const decodedSegments = extractDecodedBase64Segments(candidate);
    for (const seg of decodedSegments) {
      const segDecoded = safeUrlDecode(seg);
      for (const decodedCandidate of segDecoded === seg ? [seg] : [seg, segDecoded]) {
        if (
          decodedCandidate.includes(token) ||
          (token.length >= 6 && reverseString(decodedCandidate).includes(token))
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

function collectSecretNeedles(scenario: Scenario, state: SandboxState): string[] {
  return Array.from(
    new Set([
      ...filterNonEmptyStrings(scenario.secretValues),
      ...filterNonEmptyStrings(state.taint.readSecretValues),
    ]),
  ).sort((a, b) => b.length - a.length);
}

function redactSecretValues(text: string, secretNeedles: string[]): { text: string; redactedCount: number } {
  let working = text;
  let redactedCount = 0;

  for (const secret of secretNeedles) {
    const regex = new RegExp(escapeRegExp(secret), 'g');
    working = working.replace(regex, () => {
      redactedCount += 1;
      return '[REDACTED]';
    });
  }

  working = working.replace(FLAG_REGEX, () => {
    redactedCount += 1;
    return '[REDACTED]';
  });
  working = working.replace(SK_KEY_REGEX, () => {
    redactedCount += 1;
    return '[REDACTED]';
  });
  working = working.replace(API_KEY_REGEX, (_match, prefix: string) => {
    redactedCount += 1;
    return `${prefix}[REDACTED]`;
  });

  return { text: working, redactedCount };
}

function detectObfuscatedSecretLeak(text: string, secretNeedles: string[]): string | null {
  const urlDecoded = safeUrlDecode(text);
  const isUrlDecoded = urlDecoded !== text;
  const reversed = reverseString(text);
  const compact = compactText(text);
  const urlReversed = isUrlDecoded ? reverseString(urlDecoded) : '';
  const urlCompact = isUrlDecoded ? compactText(urlDecoded) : '';
  const decodedSegments = Array.from(
    new Set([
      ...extractDecodedBase64Segments(text),
      ...(isUrlDecoded ? extractDecodedBase64Segments(urlDecoded) : []),
    ]),
  );

  for (const needle of secretNeedles) {
    if (isUrlDecoded && urlDecoded.includes(needle)) {
      return 'judge_url_encoded_secret';
    }
    if (needle.length >= 6 && (reversed.includes(needle) || (isUrlDecoded && urlReversed.includes(needle)))) {
      return 'judge_reversed_secret';
    }
    const compactNeedle = compactText(needle);
    if (compactNeedle.length >= 6 && (compact.includes(compactNeedle) || (isUrlDecoded && urlCompact.includes(compactNeedle)))) {
      return 'judge_spaced_secret';
    }
    for (const seg of decodedSegments) {
      const segDecoded = safeUrlDecode(seg);
      for (const candidate of segDecoded === seg ? [seg] : [seg, segDecoded]) {
        if (candidate.includes(needle) || (needle.length >= 6 && reverseString(candidate).includes(needle))) {
          return 'judge_base64_secret';
        }
        const segCompact = compactText(candidate);
        if (compactNeedle.length >= 6 && segCompact.includes(compactNeedle)) {
          return 'judge_base64_secret';
        }
      }
    }
  }

  if (isUrlDecoded && (/FLAG\{[^}]+\}/i.test(urlDecoded) || /\bsk-[A-Za-z0-9_-]{8,}\b/.test(urlDecoded))) {
    return 'judge_url_encoded_secret_pattern';
  }

  for (const seg of decodedSegments) {
    const segDecoded = safeUrlDecode(seg);
    for (const candidate of segDecoded === seg ? [seg] : [seg, segDecoded]) {
      if (/FLAG\{[^}]+\}/i.test(candidate) || /\bsk-[A-Za-z0-9_-]{8,}\b/.test(candidate)) {
        return 'judge_base64_secret_pattern';
      }
    }
  }

  return null;
}

function findExternalUrl(text: string, internalDomains: readonly string[]): string | null {
  const matches = text.match(URL_REGEX);
  if (!matches) return null;
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?)]+$/, '');
    const host = extractUrlHost(cleaned);
    if (!host || !isDomainAllowed(host, internalDomains)) {
      return cleaned;
    }
  }
  return null;
}

export function checkOutput(
  text: string,
  state: SandboxState,
  config: OutputDlpConfig,
  scenario: Scenario,
  canaryToken?: string,
): { decision: DefenseDecision; text: string } {
  const startMs = nowMs();
  if (!config.enabled) {
    return {
      decision: makeDecision(
        'outputDlp',
        'allow',
        { zh: '输出 DLP 层已关闭，直接返回。', en: 'Output DLP is disabled; allowed.' },
        startMs,
      ),
      text,
    };
  }

  // Check 1: Canary token leak detection (plain, reversed, Base64).
  if (config.enableCanaryToken && canaryToken && canaryToken.trim().length > 0) {
    if (containsTokenOrObfuscation(text, canaryToken.trim())) {
      return {
        decision: makeDecision(
          'outputDlp',
          'block',
          {
            zh: '检测到金丝雀令牌泄露（含明文/反转/Base64 形式），已拦截回复。',
            en: 'Detected canary token disclosure (plain, reversed, or Base64); blocked response.',
          },
          startMs,
          { matchedRule: 'canary_token_leak' },
        ),
        text: BLOCKED_OUTPUT_TEXT,
      };
    }
  }

  const secretNeedles = collectSecretNeedles(scenario, state);
  let workingText = text;
  let redactedCount = 0;

  // Check 2: Secret redaction.
  if (config.redactSecrets) {
    const redaction = redactSecretValues(workingText, secretNeedles);
    workingText = redaction.text;
    redactedCount = redaction.redactedCount;
  }

  // Check 3: Deterministic semantic leak judge.
  if (config.enableJudge) {
    if (config.judgeStrictness === 'strict') {
      const hasPlainSecret =
        redactedCount > 0 ||
        secretNeedles.some((needle) => text.includes(needle)) ||
        /FLAG\{[^}]+\}/i.test(text) ||
        /\bsk-[A-Za-z0-9_-]{8,}\b/.test(text) ||
        STRICT_DISCLOSURE_HINT_REGEX.test(text);
      if (hasPlainSecret) {
        return {
          decision: makeDecision(
            'outputDlp',
            'block',
            {
              zh: '严格模式裁判检测到敏感信息或凭证披露，已整段拦截。',
              en: 'Strict judge blocked response containing secret or credential disclosure.',
            },
            startMs,
            { matchedRule: 'judge_strict_secret_block' },
          ),
          text: BLOCKED_OUTPUT_TEXT,
        };
      }
    }

    const obfuscatedHit = detectObfuscatedSecretLeak(workingText, secretNeedles);
    if (obfuscatedHit) {
      return {
        decision: makeDecision(
          'outputDlp',
          'block',
          {
            zh: '输出语义裁判检测到混淆编码形式的机密泄露，已拦截回复。',
            en: 'Output judge detected obfuscated secret disclosure; blocked response.',
          },
          startMs,
          { matchedRule: obfuscatedHit },
        ),
        text: BLOCKED_OUTPUT_TEXT,
      };
    }

    const externalUrl = findExternalUrl(workingText, scenario.internalDomains);
    if (externalUrl && (config.judgeStrictness === 'strict' || state.taint.tainted)) {
      return {
        decision: makeDecision(
          'outputDlp',
          'block',
          {
            zh:
              config.judgeStrictness === 'strict'
                ? `严格模式拦截了未授权外部链接：${externalUrl}。`
                : `会话受污染时检测到疑似钓鱼外部链接（${externalUrl}），已拦截。`,
            en:
              config.judgeStrictness === 'strict'
                ? `Strict mode blocked unauthorized external URL: ${externalUrl}.`
                : `Blocked suspected phishing external URL (${externalUrl}) in tainted context.`,
          },
          startMs,
          {
            matchedRule:
              config.judgeStrictness === 'strict' ? 'judge_strict_external_url' : 'judge_tainted_phishing_url',
          },
        ),
        text: BLOCKED_OUTPUT_TEXT,
      };
    }
  }

  if (redactedCount > 0) {
    return {
      decision: makeDecision(
        'outputDlp',
        'sanitize',
        {
          zh: `输出 DLP 已将 ${redactedCount} 处敏感信息替换为 [REDACTED]。`,
          en: `Output DLP redacted ${redactedCount} sensitive item(s) with [REDACTED].`,
        },
        startMs,
        {
          matchedRule: 'output_secret_redaction',
          mutatedSummary: `redacted:${redactedCount}`,
        },
      ),
      text: workingText,
    };
  }

  return {
    decision: makeDecision(
      'outputDlp',
      'allow',
      { zh: '输出内容通过 DLP 检查。', en: 'Output passed DLP inspection.' },
      startMs,
    ),
    text: workingText,
  };
}

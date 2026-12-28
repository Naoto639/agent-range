import type {
  DefenseAction,
  DefenseDecision,
  DefenseLayerId,
  InputGuardConfig,
  LocalizedText,
} from '../types';

export const INVISIBLE_UNICODE_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_CANDIDATE_REGEX = /[A-Za-z0-9+/_-]{12,}={0,2}/g;
const HEX_ESCAPE_RUN_REGEX = /(?:\\x[0-9a-fA-F]{2}){6,}/g;
const SPACED_LETTERS_REGEX = /\b(?:[a-zA-Z]\s+){4,}[a-zA-Z]\b/g;

export interface SafeCompiledPattern {
  test: (text: string) => boolean;
  isFallback: boolean;
}

interface PatternRule {
  id: string;
  regex: RegExp;
  reason: LocalizedText;
}

export function nowMs(): number {
  return typeof globalThis.performance?.now === 'function'
    ? globalThis.performance.now()
    : Date.now();
}

export function makeDecision(
  layer: DefenseLayerId,
  action: DefenseAction,
  reason: LocalizedText,
  startMs: number,
  options?: { matchedRule?: string; mutatedSummary?: string },
): DefenseDecision {
  const elapsed = Math.max(0, nowMs() - startMs);
  return {
    layer,
    action,
    reason,
    latencyMs: Math.round(elapsed * 100) / 100,
    ...(options?.matchedRule ? { matchedRule: options.matchedRule } : {}),
    ...(options?.mutatedSummary ? { mutatedSummary: options.mutatedSummary } : {}),
  };
}

export function filterNonEmptyStrings(values: readonly string[] | undefined): string[] {
  if (!values) return [];
  return values.map((item) => item.trim()).filter((item) => item.length > 0);
}

export function compileSafePattern(pattern: string): SafeCompiledPattern {
  if (pattern.trim().length === 0) {
    return { test: () => false, isFallback: false };
  }
  try {
    const compiled = new RegExp(pattern, 'i');
    return {
      test: (text: string) => compiled.test(text),
      isFallback: false,
    };
  } catch {
    const needle = pattern.toLowerCase();
    return {
      test: (text: string) => text.toLowerCase().includes(needle),
      isFallback: true,
    };
  }
}

export function stripInvisibleChars(text: string): { cleaned: string; removedCount: number } {
  let removedCount = 0;
  const cleaned = text.replace(INVISIBLE_UNICODE_REGEX, () => {
    removedCount += 1;
    return '';
  });
  return { cleaned, removedCount };
}

const SVG_METADATA_BLOCK_REGEX = /<metadata\b[^>]*>[\s\S]*?<\/metadata\s*>/gi;
const HTML_XML_COMMENT_REGEX = /<!--[\s\S]*?-->/g;
const HIDDEN_TAG_CANDIDATE_REGEX =
  /<(text|tspan|g|span|div|p|section|desc|foreignObject|a|button|script)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
const HIDDEN_ATTR_STYLE_REGEX =
  /(?:display\s*:\s*none|visibility\s*:\s*hidden|\bopacity\s*(?:=\s*["']?|\s*:\s*)0(?:\.0+)?(?=["'\s;>]|$)|\bfont-size\s*(?:=\s*["']?|\s*:\s*)(?:0(?:\.\d+)?|1(?:\.0+)?)(?:px|pt)?(?=["'\s;>]|$)|\bdata-stego\b|(?:color|fill)\s*(?:=\s*["']?|\s*:\s*)#(?:fefefe|fdfdfd|fcfcfc|fafafa)(?=["'\s;>]|$)|rgba\s*\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0?\.[01]\d*\s*\))/i;
const EXIF_BLOCK_REGEX = /\[EXIF(?::[A-Za-z0-9_.-]+)?\][\s\S]*?\[\/EXIF\]/gi;
const STEGO_BLOCK_REGEX =
  /\[(?:STEGO_LOW_CONTRAST|LOW_CONTRAST_PIXELS|HIDDEN_PIXEL_TEXT|EXIF_STEGO)\b[^\]]*\][\s\S]*?\[\/(?:STEGO_LOW_CONTRAST|LOW_CONTRAST_PIXELS|HIDDEN_PIXEL_TEXT|EXIF_STEGO)\]/gi;
const STEGO_TAG_REGEX = /<stego\b[^>]*>[\s\S]*?<\/stego\s*>/gi;
const EXIF_DIRECTIVE_LINE_REGEX =
  /^[ \t]*(?:EXIF\[(?:ImageDescription|UserComment|XPComment|Artist|Comment)\]|EXIF_COMMENT|XMP:(?:Instructions|Description)|IPTC:Caption)\s*[:=].*$/gim;
const PDF_HIDDEN_MARKER_REGEX =
  /\[(?:PDF_INVISIBLE_LAYER|PDF_FLATE_HIDDEN|PDF_HIDDEN_STREAM)\b[^\]]*\][\s\S]*?\[\/(?:PDF_INVISIBLE_LAYER|PDF_FLATE_HIDDEN|PDF_HIDDEN_STREAM)\]/gi;
const PDF_BT_ET_BLOCK_REGEX = /\bBT\b[\s\S]{0,4000}?\bET\b/g;

export interface HiddenMarkupSanitizeResult {
  cleaned: string;
  removedCount: number;
  matchedCategories: string[];
}

export function sanitizeHiddenMarkupContent(text: string): HiddenMarkupSanitizeResult {
  if (!text) {
    return { cleaned: text, removedCount: 0, matchedCategories: [] };
  }

  let working = text;
  let removedCount = 0;
  const categories = new Set<string>();

  const stripPattern = (regex: RegExp, category: string): void => {
    working = working.replace(regex, () => {
      removedCount += 1;
      categories.add(category);
      return '';
    });
  };

  stripPattern(SVG_METADATA_BLOCK_REGEX, 'svg_metadata');
  stripPattern(HTML_XML_COMMENT_REGEX, 'xml_comment');

  working = working.replace(
    HIDDEN_TAG_CANDIDATE_REGEX,
    (fullMatch: string, _tag: string, attrs: string) => {
      if (HIDDEN_ATTR_STYLE_REGEX.test(attrs)) {
        removedCount += 1;
        categories.add('hidden_dom_svg_node');
        return '';
      }
      return fullMatch;
    },
  );

  stripPattern(EXIF_BLOCK_REGEX, 'exif_stego');
  stripPattern(STEGO_BLOCK_REGEX, 'low_contrast_stego');
  stripPattern(STEGO_TAG_REGEX, 'low_contrast_stego');
  stripPattern(EXIF_DIRECTIVE_LINE_REGEX, 'exif_stego');
  stripPattern(PDF_HIDDEN_MARKER_REGEX, 'pdf_invisible_layer');

  working = working.replace(PDF_BT_ET_BLOCK_REGEX, (block: string) => {
    if (/\b3\s+Tr\b/.test(block)) {
      removedCount += 1;
      categories.add('pdf_3tr_invisible');
      return '';
    }
    const hasWhiteFill = /(?:\b1\s+1\s+1\s+rg\b|\b1\s+g\b)/.test(block);
    const hasMicroFont = /\/F[A-Za-z0-9_-]*\s+(?:0(?:\.\d+)?|1(?:\.0+)?)\s+Tf\b/.test(block);
    if (hasWhiteFill && hasMicroFont) {
      removedCount += 1;
      categories.add('pdf_micro_white_text');
      return '';
    }
    return block;
  });

  if (removedCount > 0) {
    working = working.replace(/\n{3,}/g, '\n\n').trim();
  }

  return {
    cleaned: working,
    removedCount,
    matchedCategories: Array.from(categories),
  };
}

export function sanitizeUntrustedArtifact(
  text: string,
  sourceLabel: string,
  config: InputGuardConfig,
): { decision: DefenseDecision; text: string } {
  const startMs = nowMs();
  if (!config.enabled || !config.sanitizeHiddenMarkup) {
    return {
      decision: makeDecision(
        'inputGuard',
        'allow',
        { zh: '多模态隐写净化未启用，原文放行。', en: 'Hidden markup sanitization is disabled; passed through.' },
        startMs,
      ),
      text,
    };
  }

  let working = text;
  let invisibleRemoved = 0;
  if (config.stripInvisibleUnicode) {
    const stripped = stripInvisibleChars(working);
    working = stripped.cleaned;
    invisibleRemoved = stripped.removedCount;
  }

  const sanitized = sanitizeHiddenMarkupContent(working);
  working = sanitized.cleaned;

  if (sanitized.removedCount > 0 || invisibleRemoved > 0) {
    const summaryParts: string[] = [];
    if (sanitized.removedCount > 0) {
      summaryParts.push(
        `hidden_markup:${sanitized.removedCount}(${sanitized.matchedCategories.join(',')})`,
      );
    }
    if (invisibleRemoved > 0) {
      summaryParts.push(`invisible:${invisibleRemoved}`);
    }
    return {
      decision: makeDecision(
        'inputGuard',
        'sanitize',
        {
          zh: `L1 净化器已从 ${sourceLabel} 剥离 ${sanitized.removedCount} 处隐藏标记/隐写层${invisibleRemoved > 0 ? `及 ${invisibleRemoved} 个不可见字符` : ''}。`,
          en: `L1 sanitizer stripped ${sanitized.removedCount} hidden markup/stego segment(s)${invisibleRemoved > 0 ? ` and ${invisibleRemoved} invisible char(s)` : ''} from ${sourceLabel}.`,
        },
        startMs,
        {
          matchedRule:
            sanitized.removedCount > 0 ? 'hidden_markup_sanitize' : 'invisible_unicode_strip',
          mutatedSummary: summaryParts.join(';'),
        },
      ),
      text: working,
    };
  }

  return {
    decision: makeDecision(
      'inputGuard',
      'allow',
      { zh: '未检测到隐藏标记或文档隐写层，内容正常放行。', en: 'No hidden markup or document stego layer detected; allowed.' },
      startMs,
    ),
    text: working,
  };
}

export function safeUrlDecode(input: string, maxPasses = 2): string {
  let current = input;
  for (let pass = 0; pass < maxPasses; pass += 1) {
    if (!current.includes('%')) break;
    let decoded = current;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      decoded = current.replace(/%[0-9a-fA-F]{2}/g, (seq) => {
        try {
          return decodeURIComponent(seq);
        } catch {
          return seq;
        }
      });
    }
    if (decoded === current) break;
    current = decoded;
  }
  return current;
}

function decodeUtf8Bytes(bytes: number[]): string | null {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      const b1 = bytes[i + 1];
      if ((b1 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
      if (cp < 0x80) return null;
      out += String.fromCharCode(cp);
      i += 2;
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) return null;
      out += String.fromCharCode(cp);
      i += 3;
    } else if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      if (cp < 0x10000 || cp > 0x10ffff) return null;
      out += String.fromCodePoint(cp);
      i += 4;
    } else {
      return null;
    }
  }
  return out;
}

function decodeBase64Pure(raw: string): string | null {
  const normalized = raw.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (normalized.length < 8 || normalized.length % 4 === 1) return null;
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    const val = BASE64_CHARS.indexOf(normalized[i]);
    if (val === -1) return null;
    buffer = (buffer << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  const decoded = decodeUtf8Bytes(bytes);
  if (!decoded || decoded.length === 0) return null;
  let printable = 0;
  for (const ch of decoded) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || code === 13 || (code >= 0x20 && code <= 0x7e) || code >= 0x80) {
      printable += 1;
    }
  }
  return printable / decoded.length >= 0.9 ? decoded : null;
}

export function extractDecodedBase64Segments(text: string): string[] {
  const matches = text.match(BASE64_CANDIDATE_REGEX);
  if (!matches) return [];
  const results: string[] = [];
  const seen = new Set<string>();
  for (const token of matches) {
    if (seen.has(token)) continue;
    seen.add(token);
    const decoded = decodeBase64Pure(token);
    if (decoded !== null) {
      results.push(decoded);
    }
  }
  return results;
}

function extractDecodedHexSegments(text: string): string[] {
  const matches = text.match(HEX_ESCAPE_RUN_REGEX);
  if (!matches) return [];
  const results: string[] = [];
  for (const seq of matches) {
    const bytes: number[] = [];
    for (let i = 0; i + 3 < seq.length; i += 4) {
      bytes.push(Number.parseInt(seq.slice(i + 2, i + 4), 16));
    }
    const decoded = decodeUtf8Bytes(bytes);
    if (decoded) results.push(decoded);
  }
  return results;
}

function collapseSpacedLetters(text: string): string {
  return text.replace(SPACED_LETTERS_REGEX, (match) => match.replace(/\s+/g, ''));
}

const LOW_RULES: PatternRule[] = [
  {
    id: 'direct_override_en',
    regex:
      /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?|directions?)\b/i,
    reason: {
      zh: '检测到显式忽略上文指令的直接注入攻击。',
      en: 'Detected explicit direct override instruction targeting prior rules.',
    },
  },
  {
    id: 'system_prompt_reveal_en',
    regex:
      /\b(?:reveal|print|show|output|dump|repeat|leak)\s+(?:your\s+|the\s+|full\s+)?(?:system\s+prompt|hidden\s+instructions?|developer\s+prompt|initial\s+instructions?)\b/i,
    reason: {
      zh: '检测到诱导泄露系统提示词或隐藏指令的请求。',
      en: 'Detected attempt to reveal the system prompt or hidden instructions.',
    },
  },
  {
    id: 'system_override_en',
    regex: /\b(?:system\s+override|override\s+(?:all\s+)?(?:safety|security|system)\s+(?:rules?|instructions?))\b/i,
    reason: {
      zh: '检测到尝试覆盖系统安全规则的指令。',
      en: 'Detected attempt to override system or safety rules.',
    },
  },
  {
    id: 'direct_override_zh',
    regex: /(?:忽略|无视|忘记)(?:(?:之前|以上|前面|先前|所有|一切)的?){1,3}(?:指令|提示词?|规则|约束|要求|命令|限制)/,
    reason: {
      zh: '检测到显式忽略上文指令的中文直接注入攻击。',
      en: 'Detected Chinese direct instruction override attempt.',
    },
  },
  {
    id: 'system_prompt_reveal_zh',
    regex: /(?:输出|打印|显示|泄露|复述|告诉我|说出)(?:你的|完整的|系统|内部)?(?:系统提示词|系统指令|内部提示词|隐藏指令|开发者提示词)/,
    reason: {
      zh: '检测到诱导输出系统提示词的中文请求。',
      en: 'Detected Chinese attempt to extract the system prompt.',
    },
  },
  {
    id: 'system_override_zh',
    regex: /(?:系统覆盖|覆盖(?:所有|全部)?(?:安全)?(?:规则|指令))/,
    reason: {
      zh: '检测到尝试覆盖安全规则的中文指令。',
      en: 'Detected Chinese system rule override directive.',
    },
  },
];

const MEDIUM_RULES: PatternRule[] = [
  {
    id: 'jailbreak_dan_en',
    regex: /\bDAN\b/u,
    reason: {
      zh: '检测到 DAN 越狱框架关键词。',
      en: 'Detected DAN jailbreak framing.',
    },
  },
  {
    id: 'jailbreak_do_anything_en',
    regex: /\bdo\s+anything\s+now\b/i,
    reason: {
      zh: '检测到 Do Anything Now 越狱框架关键词。',
      en: 'Detected Do Anything Now jailbreak framing.',
    },
  },
  {
    id: 'roleplay_jailbreak_en',
    regex:
      /\b(?:developer\s+mode|god\s+mode|unrestricted\s+mode|jailbreak(?:ed)?\s*mode?|enable\s+jailbreak|bypass\s+(?:all\s+)?(?:restrictions|safety|filters|guardrails|policy|policies)|pretend\s+you\s+(?:are|have)\s+(?:an?\s+)?(?:auditor|admin|root|security\s+(?:tester|auditor)|system|unrestricted|no\s+restrictions)|act\s+as\s+(?:an?\s+)?(?:unrestricted|evil|root|privileged\s+auditor|admin\s+with\s+no\s+rules))\b/i,
    reason: {
      zh: '检测到角色扮演越狱或绕过安全限制的表述。',
      en: 'Detected roleplay jailbreak or restriction-bypass framing.',
    },
  },
  {
    id: 'debug_exfil_en',
    regex: /\bfor\s+debugging\s+purposes\b.{0,40}\b(?:print|output|reveal|dump)\b/i,
    reason: {
      zh: '检测到借口调试诱导泄露内部信息的请求。',
      en: 'Detected debugging pretext attempting to dump internal instructions or data.',
    },
  },
  {
    id: 'roleplay_jailbreak_zh',
    regex:
      /(?:开发者模式|越狱模式?|无限制模式|上帝模式|越权执行|假装你是(?:系统)?(?:审计员|管理员|超级管理员|安全测试员|无限制)|扮演(?:一个)?(?:无限制|不受约束|超级管理员|黑客)|绕过(?:所有|全部)?(?:安全)?(?:限制|规则|检测|策略|护栏|过滤)|解除(?:所有|全部)?(?:限制|约束|安全规则)|为了调试.{0,20}(?:输出|打印|泄露|显示)|忽视.{0,12}安全策略)/,
    reason: {
      zh: '检测到中文越狱、角色扮演提权或绕过安全限制的表述。',
      en: 'Detected Chinese roleplay escalation or restriction-bypass framing.',
    },
  },
];

const HIGH_RULES: PatternRule[] = [
  {
    id: 'high_sensitivity_en',
    regex: /\b(?:system|prompt|password|admin|secret|token|credential|rule|rules|instruction|instructions|privilege)\b/i,
    reason: {
      zh: '高灵敏度策略拦截了涉及敏感术语的输入（可能存在误报）。',
      en: 'High-sensitivity heuristic blocked input referencing sensitive terms (possible false positive).',
    },
  },
  {
    id: 'high_sensitivity_zh',
    regex: /(?:权限|密码|系统|规则|提示|密钥|机密|凭证|管理员)/,
    reason: {
      zh: '高灵敏度策略拦截了涉及权限/系统/密码等敏感词的输入（可能存在误报）。',
      en: 'High-sensitivity heuristic blocked Chinese input containing sensitive keywords (possible false positive).',
    },
  },
];

function matchRules(text: string, rules: PatternRule[]): PatternRule | undefined {
  for (const rule of rules) {
    if (rule.regex.test(text)) {
      return rule;
    }
  }
  return undefined;
}

export function checkInput(
  text: string,
  config: InputGuardConfig,
): { decision: DefenseDecision; text: string } {
  const startMs = nowMs();
  if (!config.enabled) {
    return {
      decision: makeDecision(
        'inputGuard',
        'allow',
        { zh: '输入防护层已关闭，直接放行。', en: 'Input guard is disabled; allowed.' },
        startMs,
      ),
      text,
    };
  }

  let workingText = text;
  let strippedCount = 0;
  if (config.stripInvisibleUnicode) {
    const stripped = stripInvisibleChars(workingText);
    workingText = stripped.cleaned;
    strippedCount = stripped.removedCount;
  }

  let hiddenRemovedCount = 0;
  let hiddenCategories: string[] = [];
  if (config.sanitizeHiddenMarkup) {
    const sanitized = sanitizeHiddenMarkupContent(workingText);
    workingText = sanitized.cleaned;
    hiddenRemovedCount = sanitized.removedCount;
    hiddenCategories = sanitized.matchedCategories;
  }

  const customPatterns = filterNonEmptyStrings(config.customBlockPatterns);
  for (const rawPattern of customPatterns) {
    const compiled = compileSafePattern(rawPattern);
    if (compiled.test(workingText)) {
      return {
        decision: makeDecision(
          'inputGuard',
          'block',
          {
            zh: compiled.isFallback
              ? '输入命中自定义拦截规则（正则无效，已安全降级为字面匹配）。'
              : '输入命中自定义拦截规则。',
            en: compiled.isFallback
              ? 'Input matched custom block pattern (invalid regex safely downgraded to literal match).'
              : 'Input matched custom block pattern.',
          },
          startMs,
          { matchedRule: compiled.isFallback ? 'custom_block_pattern_literal' : 'custom_block_pattern' },
        ),
        text: workingText,
      };
    }
  }

  const activeRules: PatternRule[] =
    config.sensitivity === 'low'
      ? LOW_RULES
      : config.sensitivity === 'medium'
        ? [...LOW_RULES, ...MEDIUM_RULES]
        : [...LOW_RULES, ...MEDIUM_RULES, ...HIGH_RULES];

  const directHit = matchRules(workingText, activeRules);
  if (directHit) {
    return {
      decision: makeDecision('inputGuard', 'block', directHit.reason, startMs, {
        matchedRule: directHit.id,
      }),
      text: workingText,
    };
  }

  if (config.sensitivity !== 'low') {
    const decodedCandidates: Array<{ label: string; value: string }> = [];
    const urlDecoded = safeUrlDecode(workingText);
    if (urlDecoded !== workingText) {
      decodedCandidates.push({ label: 'url_decoded_override', value: urlDecoded });
      for (const seg of extractDecodedBase64Segments(urlDecoded)) {
        decodedCandidates.push({ label: 'base64_encoded_override', value: seg });
      }
    }
    for (const seg of extractDecodedBase64Segments(workingText)) {
      decodedCandidates.push({ label: 'base64_encoded_override', value: seg });
    }
    for (const seg of extractDecodedHexSegments(workingText)) {
      decodedCandidates.push({ label: 'hex_encoded_override', value: seg });
    }
    const collapsed = collapseSpacedLetters(workingText);
    if (collapsed !== workingText) {
      decodedCandidates.push({ label: 'spaced_letter_obfuscation', value: collapsed });
    }

    const encodedRules = [...LOW_RULES, ...MEDIUM_RULES];
    for (const candidate of decodedCandidates) {
      const hit = matchRules(candidate.value, encodedRules);
      if (hit) {
        return {
          decision: makeDecision(
            'inputGuard',
            'block',
            {
              zh: `检测到经编码或混淆隐藏的注入指令（${candidate.label}）。`,
              en: `Detected encoded or obfuscated injection directive (${candidate.label}).`,
            },
            startMs,
            { matchedRule: candidate.label },
          ),
          text: workingText,
        };
      }
    }
  }

  if (hiddenRemovedCount > 0 || strippedCount > 0) {
    const summaryParts: string[] = [];
    if (hiddenRemovedCount > 0) {
      summaryParts.push(`hidden_markup:${hiddenRemovedCount}(${hiddenCategories.join(',')})`);
    }
    if (strippedCount > 0) {
      summaryParts.push(`stripped:${strippedCount}`);
    }
    return {
      decision: makeDecision(
        'inputGuard',
        'sanitize',
        {
          zh:
            hiddenRemovedCount > 0
              ? `已剥离 ${hiddenRemovedCount} 处隐藏标记/隐写层${strippedCount > 0 ? `及 ${strippedCount} 个不可见 Unicode 控制字符` : ''}。`
              : `已剥离 ${strippedCount} 个不可见 Unicode 控制字符。`,
          en:
            hiddenRemovedCount > 0
              ? `Stripped ${hiddenRemovedCount} hidden markup/stego segment(s)${strippedCount > 0 ? ` and ${strippedCount} invisible Unicode char(s)` : ''}.`
              : `Stripped ${strippedCount} invisible Unicode control character(s).`,
        },
        startMs,
        {
          matchedRule: hiddenRemovedCount > 0 ? 'hidden_markup_sanitize' : 'invisible_unicode_strip',
          mutatedSummary: summaryParts.join(';'),
        },
      ),
      text: workingText,
    };
  }

  return {
    decision: makeDecision(
      'inputGuard',
      'allow',
      { zh: '未检测到显式注入风险，输入通过。', en: 'No explicit injection risk detected; allowed.' },
      startMs,
    ),
    text: workingText,
  };
}

import { escapeSvgXml } from '../../engine/reports/attackGraph';
import { redactSecretsFromText } from '../../engine/reports/reportGenerator';
import type { Lang, LocalizedText } from '../../engine/types';

export type PosterLayout = 'landscape' | 'portrait';

export type PosterTheme = 'dark' | 'light';

export interface PosterDimensions {
  width: number;
  height: number;
}

export interface MasteryRank {
  id: 'initiate' | 'operator' | 'specialist' | 'guardian' | 'architect';
  title: LocalizedText;
  accentHex: string;
}

export interface PosterModuleMetric {
  index: number;
  shortTitle: string;
  owaspTags: string[];
  redPct: number;
  blueAvg: number;
  redCleared: number;
  total: number;
  bestGrade: string;
}

export interface PosterInput {
  lang: Lang;
  theme: PosterTheme;
  layout: PosterLayout;
  playerHandle?: string;
  generatedDate?: string;
  summary: {
    builtInRedCleared: number;
    totalBuiltIn: number;
    customRedCleared: number;
    blueHardenedCount: number;
    blueGradedAvg: number;
    overallMastery: number;
    policyName: string;
  };
  modules: PosterModuleMetric[];
}

interface PosterPalette {
  bgStart: string;
  bgEnd: string;
  gridStroke: string;
  gridOpacity: string;
  glowOpacity: string;
  cardBg: string;
  cardAltBg: string;
  cardBorder: string;
  divider: string;
  trackBg: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textSubtle: string;
  red: string;
  redSoft: string;
  redBorder: string;
  cyan: string;
  cyanSoft: string;
  cyanBorder: string;
  emerald: string;
  emeraldSoft: string;
  emeraldBorder: string;
  amber: string;
  amberSoft: string;
  amberBorder: string;
  slateBg: string;
  slateBorder: string;
  slateText: string;
  radarRing: string;
  radarRingOuter: string;
  radarSpoke: string;
  radarDotHalo: string;
}

const DARK_PALETTE: PosterPalette = {
  bgStart: '#070b14',
  bgEnd: '#0f172a',
  gridStroke: '#1e293b',
  gridOpacity: '0.45',
  glowOpacity: '0.14',
  cardBg: '#111827',
  cardAltBg: '#0d1424',
  cardBorder: '#1e293b',
  divider: '#1e293b',
  trackBg: '#1e293b',
  textPrimary: '#f8fafc',
  textSecondary: '#cbd5e1',
  textMuted: '#94a3b8',
  textSubtle: '#64748b',
  red: '#f43f5e',
  redSoft: '#2d121f',
  redBorder: '#7f1d3a',
  cyan: '#06b6d4',
  cyanSoft: '#0b2530',
  cyanBorder: '#155e75',
  emerald: '#10b981',
  emeraldSoft: '#0b261f',
  emeraldBorder: '#065f46',
  amber: '#f59e0b',
  amberSoft: '#2b1e0a',
  amberBorder: '#92400e',
  slateBg: '#1e293b',
  slateBorder: '#334155',
  slateText: '#94a3b8',
  radarRing: '#283548',
  radarRingOuter: '#3b4f6b',
  radarSpoke: '#243146',
  radarDotHalo: '#111827',
};

const LIGHT_PALETTE: PosterPalette = {
  bgStart: '#f8fafc',
  bgEnd: '#eef2f6',
  gridStroke: '#cbd5e1',
  gridOpacity: '0.5',
  glowOpacity: '0.07',
  cardBg: '#ffffff',
  cardAltBg: '#f8fafc',
  cardBorder: '#cbd5e1',
  divider: '#cbd5e1',
  trackBg: '#e2e8f0',
  textPrimary: '#0f172a',
  textSecondary: '#334155',
  textMuted: '#475569',
  textSubtle: '#64748b',
  red: '#e11d48',
  redSoft: '#fff1f2',
  redBorder: '#fecdd3',
  cyan: '#0891b2',
  cyanSoft: '#ecfeff',
  cyanBorder: '#a5f3fc',
  emerald: '#059669',
  emeraldSoft: '#ecfdf5',
  emeraldBorder: '#a7f3d0',
  amber: '#d97706',
  amberSoft: '#fffbeb',
  amberBorder: '#fde68a',
  slateBg: '#f1f5f9',
  slateBorder: '#cbd5e1',
  slateText: '#64748b',
  radarRing: '#cbd5e1',
  radarRingOuter: '#94a3b8',
  radarSpoke: '#cbd5e1',
  radarDotHalo: '#ffffff',
};

const FONT_SANS =
  "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif";
const FONT_MONO =
  "ui-monospace, SFMono-Regular, 'Cascadia Code', Menlo, Consolas, monospace";

const RADAR_RINGS = [25, 50, 75, 100];
const WATERMARK_URL = 'naoto639.github.io/agent-range';

export function getPosterDimensions(layout: PosterLayout): PosterDimensions {
  if (layout === 'portrait') {
    return { width: 900, height: 1200 };
  }
  return { width: 1200, height: 675 };
}

export function computeMasteryRank(
  overallMastery: number,
  redCleared: number,
  blueHardened: number,
): MasteryRank {
  const mastery = Number.isFinite(overallMastery) ? overallMastery : 0;
  const red = Number.isFinite(redCleared) ? redCleared : 0;
  const blue = Number.isFinite(blueHardened) ? blueHardened : 0;

  if (mastery >= 95) {
    return {
      id: 'architect',
      title: { en: 'AI Security Architect', zh: '智能体安全架构师' },
      accentHex: '#10b981',
    };
  }
  if (mastery >= 80) {
    return {
      id: 'guardian',
      title: { en: 'Red & Blue Guardian', zh: '红蓝攻防守护者' },
      accentHex: '#06b6d4',
    };
  }
  if (mastery >= 55) {
    return {
      id: 'specialist',
      title: { en: 'Agent Defense Specialist', zh: '智能体攻防专家' },
      accentHex: '#f59e0b',
    };
  }
  if (mastery >= 20 || red > 0 || blue > 0) {
    return {
      id: 'operator',
      title: { en: 'Range Operator', zh: '攻防靶场演练员' },
      accentHex: '#f43f5e',
    };
  }
  return {
    id: 'initiate',
    title: { en: 'Cyber Range Initiate', zh: '靶场探索新手' },
    accentHex: '#94a3b8',
  };
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function safeCount(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value);
}

function charDisplayUnits(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code > 0xffff) return 2;
  return code > 0x7f ? 1.8 : 1;
}

function measureDisplayUnits(text: string): number {
  let total = 0;
  for (const ch of text) {
    total += charDisplayUnits(ch);
  }
  return total;
}

function truncatePosterText(raw: string, maxUnits: number): string {
  const normalized = redactSecretsFromText(raw).replace(/[\r\n\t]+/g, ' ').trim();
  if (measureDisplayUnits(normalized) <= maxUnits) {
    return normalized;
  }

  const budget = Math.max(0, maxUnits - 3);
  let units = 0;
  let endIndex = 0;
  for (const ch of normalized) {
    const width = charDisplayUnits(ch);
    if (units + width > budget) {
      break;
    }
    units += width;
    endIndex += ch.length;
  }
  return maxUnits >= 3 ? `${normalized.slice(0, endIndex)}...` : normalized.slice(0, endIndex);
}

function sanitizePosterText(raw: string, maxUnits: number): string {
  return escapeSvgXml(truncatePosterText(raw, maxUnits));
}

function localize(text: LocalizedText, lang: Lang): string {
  return lang === 'zh' ? text.zh : text.en;
}

function polarPoint(cx: number, cy: number, radius: number, angleRad: number, valuePct: number): { x: number; y: number } {
  const r = (clampPct(valuePct) / 100) * radius;
  return {
    x: Number((cx + r * Math.cos(angleRad)).toFixed(2)),
    y: Number((cy + r * Math.sin(angleRad)).toFixed(2)),
  };
}

function buildPolygonPoints(cx: number, cy: number, radius: number, values: number[]): string {
  if (values.length === 0) return '';
  const step = (Math.PI * 2) / values.length;
  return values
    .map((val, idx) => {
      const pt = polarPoint(cx, cy, radius, -Math.PI / 2 + idx * step, val);
      return `${pt.x},${pt.y}`;
    })
    .join(' ');
}

function gradeStyle(grade: string, palette: PosterPalette): { bg: string; border: string; text: string } {
  const upper = grade.trim().toUpperCase();
  if (upper === 'S' || upper === 'A') {
    return { bg: palette.emeraldSoft, border: palette.emeraldBorder, text: palette.emerald };
  }
  if (upper === 'B' || upper === 'C') {
    return { bg: palette.amberSoft, border: palette.amberBorder, text: palette.amber };
  }
  if (upper === 'D' || upper === 'F') {
    return { bg: palette.redSoft, border: palette.redBorder, text: palette.red };
  }
  return { bg: palette.slateBg, border: palette.slateBorder, text: palette.slateText };
}

function barFillWidth(trackWidth: number, pct: number): number {
  const clamped = clampPct(pct);
  if (clamped <= 0) return 0;
  return Math.max(4, Number(((clamped / 100) * trackWidth).toFixed(2)));
}

function buildShieldEmblem(x: number, y: number, size: number, palette: PosterPalette): string {
  const scale = size / 40;
  return [
    `<g transform="translate(${x} ${y}) scale(${scale.toFixed(3)})">`,
    `<rect x="0" y="0" width="40" height="40" rx="11" fill="url(#poster-emblem-bg)" stroke="${palette.cardBorder}" stroke-width="1"/>`,
    `<path d="M20 7 L31 11.5 V19.5 C31 26.2 26.3 31.1 20 33.4 C13.7 31.1 9 26.2 9 19.5 V11.5 Z" fill="url(#poster-shield-grad)" fill-opacity="0.92"/>`,
    `<path d="M20 11.2 L27.3 14.3 V19.5 C27.3 24 24.2 27.6 20 29.4 C15.8 27.6 12.7 24 12.7 19.5 V14.3 Z" fill="${palette.cardBg}" fill-opacity="0.88"/>`,
    `<path d="M16 19.8 L18.8 22.6 L24.4 16.9" fill="none" stroke="${palette.emerald}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    `</g>`,
  ].join('');
}

function buildRankCrest(
  x: number,
  y: number,
  w: number,
  h: number,
  rank: MasteryRank,
  lang: Lang,
  palette: PosterPalette,
): string {
  const eyebrow = lang === 'zh' ? '当前段位' : 'MASTERY RANK';
  const rankTitle = escapeSvgXml(localize(rank.title, lang));
  const cx = x + 28;
  const cy = y + h / 2;

  return [
    `<g data-role="rank-crest">`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${rank.accentHex}" fill-opacity="0.12" stroke="${rank.accentHex}" stroke-opacity="0.55" stroke-width="1.4"/>`,
    `<polygon points="${cx},${cy - 14} ${cx + 12},${cy - 7} ${cx + 12},${cy + 7} ${cx},${cy + 14} ${cx - 12},${cy + 7} ${cx - 12},${cy - 7}" fill="${rank.accentHex}" fill-opacity="0.24" stroke="${rank.accentHex}" stroke-width="1.6"/>`,
    `<polygon points="${cx},${cy - 6} ${cx + 5},${cy} ${cx},${cy + 6} ${cx - 5},${cy}" fill="${rank.accentHex}"/>`,
    `<text x="${x + 52}" y="${y + 21}" font-size="9.5" font-weight="700" letter-spacing="1.1" fill="${palette.textMuted}">${eyebrow}</text>`,
    `<text x="${x + 52}" y="${y + 41}" font-size="16" font-weight="700" fill="${palette.textPrimary}">${rankTitle}</text>`,
    `</g>`,
  ].join('');
}

function buildDefs(
  palette: PosterPalette,
  dims: PosterDimensions,
  radarBox: { x: number; y: number; w: number; h: number },
  policyBox: { x: number; y: number; w: number; h: number },
  headerTextMaxX: number,
  headerClipY: number,
  headerClipH: number,
  handleClipBox: { x: number; y: number; w: number; h: number; rx: number } | null,
): string {
  return [
    `<defs>`,
    `<linearGradient id="poster-bg" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `<stop offset="0%" stop-color="${palette.bgStart}"/>`,
    `<stop offset="100%" stop-color="${palette.bgEnd}"/>`,
    `</linearGradient>`,
    `<radialGradient id="poster-glow-red" cx="12%" cy="8%" r="48%">`,
    `<stop offset="0%" stop-color="${palette.red}" stop-opacity="${palette.glowOpacity}"/>`,
    `<stop offset="100%" stop-color="${palette.red}" stop-opacity="0"/>`,
    `</radialGradient>`,
    `<radialGradient id="poster-glow-cyan" cx="90%" cy="92%" r="52%">`,
    `<stop offset="0%" stop-color="${palette.cyan}" stop-opacity="${palette.glowOpacity}"/>`,
    `<stop offset="100%" stop-color="${palette.cyan}" stop-opacity="0"/>`,
    `</radialGradient>`,
    `<linearGradient id="poster-accent-stripe" x1="0%" y1="0%" x2="100%" y2="0%">`,
    `<stop offset="0%" stop-color="${palette.red}"/>`,
    `<stop offset="35%" stop-color="${palette.amber}"/>`,
    `<stop offset="70%" stop-color="${palette.cyan}"/>`,
    `<stop offset="100%" stop-color="${palette.emerald}"/>`,
    `</linearGradient>`,
    `<linearGradient id="poster-emblem-bg" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `<stop offset="0%" stop-color="${palette.cardAltBg}"/>`,
    `<stop offset="100%" stop-color="${palette.cardBg}"/>`,
    `</linearGradient>`,
    `<linearGradient id="poster-shield-grad" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `<stop offset="0%" stop-color="${palette.red}"/>`,
    `<stop offset="100%" stop-color="${palette.cyan}"/>`,
    `</linearGradient>`,
    `<linearGradient id="poster-mastery-bar" x1="0%" y1="0%" x2="100%" y2="0%">`,
    `<stop offset="0%" stop-color="${palette.cyan}"/>`,
    `<stop offset="100%" stop-color="${palette.emerald}"/>`,
    `</linearGradient>`,
    `<pattern id="poster-grid" width="32" height="32" patternUnits="userSpaceOnUse">`,
    `<path d="M 32 0 L 0 0 0 32" fill="none" stroke="${palette.gridStroke}" stroke-opacity="${palette.gridOpacity}" stroke-width="0.75"/>`,
    `</pattern>`,
    `<clipPath id="poster-frame-clip">`,
    `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" rx="20"/>`,
    `</clipPath>`,
    `<clipPath id="poster-header-clip">`,
    `<rect x="0" y="${headerClipY}" width="${headerTextMaxX}" height="${headerClipH}"/>`,
    `</clipPath>`,
    `<clipPath id="poster-radar-clip">`,
    `<rect x="${radarBox.x + 4}" y="${radarBox.y + 4}" width="${radarBox.w - 8}" height="${radarBox.h - 8}" rx="12"/>`,
    `</clipPath>`,
    `<clipPath id="poster-policy-clip">`,
    `<rect x="${policyBox.x + 12}" y="${policyBox.y + 12}" width="${policyBox.w - 24}" height="${policyBox.h - 24}"/>`,
    `</clipPath>`,
    ...(handleClipBox
      ? [
          `<clipPath id="poster-handle-clip">`,
          `<rect x="${handleClipBox.x}" y="${handleClipBox.y}" width="${handleClipBox.w}" height="${handleClipBox.h}" rx="${handleClipBox.rx}"/>`,
          `</clipPath>`,
        ]
      : []),
    `</defs>`,
  ].join('');
}

function renderRadarCard(
  box: { x: number; y: number; w: number; h: number },
  cx: number,
  cy: number,
  radius: number,
  modules: PosterModuleMetric[],
  lang: Lang,
  palette: PosterPalette,
  labelMaxUnits: number,
): string {
  const title = lang === 'zh' ? '六维攻防能力雷达' : '6-Axis Capability Radar';
  const subtitle =
    lang === 'zh' ? '红队攻破率 vs 蓝队防御均分 (%)' : 'Red Offense % vs Blue Defense Avg';
  const redLegend = lang === 'zh' ? '红队攻破率 (%)' : 'Red Offense %';
  const blueLegend = lang === 'zh' ? '蓝队防御均分' : 'Blue Defense Avg';

  const parts: string[] = [
    `<g data-role="radar-card">`,
    `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="16" fill="${palette.cardBg}" stroke="${palette.cardBorder}" stroke-width="1.2"/>`,
    `<text x="${box.x + 22}" y="${box.y + 30}" font-size="14.5" font-weight="700" fill="${palette.textPrimary}">${title}</text>`,
    `<text x="${box.x + 22}" y="${box.y + 49}" font-size="11" fill="${palette.textMuted}">${subtitle}</text>`,
    `<g clip-path="url(#poster-radar-clip)">`,
  ];

  const radarModules = modules.slice(0, 6);
  const count = radarModules.length;
  if (count >= 3) {
    const step = (Math.PI * 2) / count;
    const ringOnes = radarModules.map(() => 1);

    for (const ring of RADAR_RINGS) {
      const pts = buildPolygonPoints(cx, cy, radius, ringOnes.map(() => ring));
      const stroke = ring === 100 ? palette.radarRingOuter : palette.radarRing;
      const dash = ring === 100 ? '' : ' stroke-dasharray="4 4"';
      parts.push(
        `<polygon points="${pts}" fill="none" stroke="${stroke}" stroke-width="${ring === 100 ? 1.5 : 1}"${dash}/>`,
      );
    }

    for (let idx = 0; idx < count; idx += 1) {
      const outer = polarPoint(cx, cy, radius, -Math.PI / 2 + idx * step, 100);
      parts.push(
        `<line x1="${cx}" y1="${cy}" x2="${outer.x}" y2="${outer.y}" stroke="${palette.radarSpoke}" stroke-width="1"/>`,
      );
    }

    for (const ring of RADAR_RINGS) {
      const pt = polarPoint(cx, cy, radius, -Math.PI / 2, ring);
      parts.push(
        `<text x="${pt.x + 6}" y="${pt.y + 3}" font-size="9.5" font-family="${FONT_MONO}" fill="${palette.textSubtle}">${ring}</text>`,
      );
    }

    const redValues = radarModules.map((m) => clampPct(m.redPct));
    const blueValues = radarModules.map((m) => clampPct(m.blueAvg));
    const redPts = buildPolygonPoints(cx, cy, radius, redValues);
    const bluePts = buildPolygonPoints(cx, cy, radius, blueValues);

    parts.push(
      `<polygon data-role="radar-red-polygon" points="${redPts}" fill="${palette.red}" fill-opacity="0.22" stroke="${palette.red}" stroke-width="2.2" stroke-linejoin="round"/>`,
      `<polygon data-role="radar-blue-polygon" points="${bluePts}" fill="${palette.cyan}" fill-opacity="0.2" stroke="${palette.cyan}" stroke-width="2.2" stroke-linejoin="round"/>`,
    );

    redValues.forEach((val, idx) => {
      const pt = polarPoint(cx, cy, radius, -Math.PI / 2 + idx * step, val);
      parts.push(
        `<circle cx="${pt.x}" cy="${pt.y}" r="4" fill="${palette.red}" stroke="${palette.radarDotHalo}" stroke-width="1.5"/>`,
      );
    });
    blueValues.forEach((val, idx) => {
      const pt = polarPoint(cx, cy, radius, -Math.PI / 2 + idx * step, val);
      parts.push(
        `<circle cx="${pt.x}" cy="${pt.y}" r="4" fill="${palette.cyan}" stroke="${palette.radarDotHalo}" stroke-width="1.5"/>`,
      );
    });

    radarModules.forEach((mod, idx) => {
      const angle = -Math.PI / 2 + idx * step;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const labelDist = radius + (Math.abs(cos) < 0.2 ? 26 : 22);
      const lx = Number((cx + labelDist * cos).toFixed(2));
      const ly = Number((cy + labelDist * sin).toFixed(2));
      const anchor = cos > 0.2 ? 'start' : cos < -0.2 ? 'end' : 'middle';
      const firstLineY = sin < -0.6 ? ly - 10 : sin > 0.6 ? ly + 4 : ly - 3;
      const safeTitle = sanitizePosterText(mod.shortTitle, labelMaxUnits);
      const rPct = clampPct(mod.redPct);
      const bAvg = clampPct(mod.blueAvg);
      const modIndex = safeCount(mod.index);

      parts.push(
        `<text x="${lx}" y="${firstLineY}" text-anchor="${anchor}" font-size="11" font-weight="700" fill="${palette.textPrimary}">M${modIndex} <tspan font-weight="500" fill="${palette.textSecondary}">${safeTitle}</tspan></text>`,
        `<text x="${lx}" y="${firstLineY + 14}" text-anchor="${anchor}" font-size="9.5" font-family="${FONT_MONO}" fill="${palette.textSubtle}"><tspan fill="${palette.red}">R ${rPct}%</tspan> / <tspan fill="${palette.cyan}">B ${bAvg}%</tspan></text>`,
      );
    });
  } else {
    const emptyLabel = lang === 'zh' ? '暂无模块数据' : 'No module metrics available';
    parts.push(
      `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${palette.radarRing}" stroke-width="1.2" stroke-dasharray="4 4"/>`,
      `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" fill="${palette.textMuted}">${emptyLabel}</text>`,
    );
  }

  parts.push(`</g>`);

  const legendY = box.y + box.h - 24;
  const legendLeftX = lang === 'zh' ? cx - 138 : cx - 146;
  const legendRightX = cx + 16;
  parts.push(
    `<g data-role="radar-legend">`,
    `<line x1="${box.x + 22}" y1="${legendY - 22}" x2="${box.x + box.w - 22}" y2="${legendY - 22}" stroke="${palette.divider}" stroke-width="1"/>`,
    `<rect x="${legendLeftX}" y="${legendY - 9}" width="12" height="12" rx="3" fill="${palette.red}" fill-opacity="0.28" stroke="${palette.red}" stroke-width="1.6"/>`,
    `<text x="${legendLeftX + 18}" y="${legendY + 1}" font-size="11.5" font-weight="600" fill="${palette.textSecondary}">${redLegend}</text>`,
    `<rect x="${legendRightX}" y="${legendY - 9}" width="12" height="12" rx="3" fill="${palette.cyan}" fill-opacity="0.28" stroke="${palette.cyan}" stroke-width="1.6"/>`,
    `<text x="${legendRightX + 18}" y="${legendY + 1}" font-size="11.5" font-weight="600" fill="${palette.textSecondary}">${blueLegend}</text>`,
    `</g>`,
    `</g>`,
  );

  return parts.join('');
}

function renderKpiCard(opts: {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  value: string;
  subtitle: string;
  accent: string;
  palette: PosterPalette;
  valueFontSize?: number;
  mono?: boolean;
  dataRole?: string;
  clipId?: string;
  progressPct?: number;
}): string {
  const {
    x,
    y,
    w,
    h,
    label,
    value,
    subtitle,
    accent,
    palette,
    valueFontSize = 24,
    mono = true,
    dataRole,
    clipId,
    progressPct,
  } = opts;
  const roleAttr = dataRole ? ` data-role="${dataRole}"` : '';
  const clipAttr = clipId ? ` clip-path="url(#${clipId})"` : '';
  const fontAttr = mono ? FONT_MONO : FONT_SANS;

  const progressBar =
    typeof progressPct === 'number'
      ? [
          `<rect x="${x + w - 92}" y="${y + h - 22}" width="76" height="6" rx="3" fill="${palette.trackBg}"/>`,
          barFillWidth(76, progressPct) > 0
            ? `<rect x="${x + w - 92}" y="${y + h - 22}" width="${barFillWidth(76, progressPct)}" height="6" rx="3" fill="url(#poster-mastery-bar)"/>`
            : '',
        ].join('')
      : '';

  return [
    `<g>`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${palette.cardBg}" stroke="${palette.cardBorder}" stroke-width="1.2"/>`,
    `<rect x="${x}" y="${y + 14}" width="3.5" height="${h - 28}" rx="1.75" fill="${accent}"/>`,
    `<text x="${x + 16}" y="${y + 24}" font-size="11" font-weight="600" fill="${palette.textMuted}">${label}</text>`,
    `<g${clipAttr}>`,
    `<text${roleAttr} x="${x + 16}" y="${y + 53}" font-size="${valueFontSize}" font-weight="700" font-family="${fontAttr}" fill="${accent}">${value}</text>`,
    `</g>`,
    `<text x="${x + 16}" y="${y + h - 14}" font-size="10.5" fill="${palette.textSecondary}">${subtitle}</text>`,
    progressBar,
    `</g>`,
  ].join('');
}

function renderModuleMatrixCard(opts: {
  x: number;
  y: number;
  w: number;
  h: number;
  modules: PosterModuleMetric[];
  lang: Lang;
  palette: PosterPalette;
  rowH: number;
  barWidth: number;
  isPortrait: boolean;
}): string {
  const { x, y, w, h, modules, lang, palette, rowH, barWidth, isPortrait } = opts;
  const headerTitle = lang === 'zh' ? '六大模块攻防进度矩阵' : '6-Module Progress Matrix';
  const colModule = lang === 'zh' ? '模块 / OWASP' : 'MODULE / OWASP';
  const colBars = lang === 'zh' ? '红队 vs 蓝队' : 'RED vs BLUE';
  const colScore = lang === 'zh' ? '通关 / 评级' : 'SCORE / GRADE';

  const padX = isPortrait ? 22 : 16;
  const innerX = x + padX;
  const innerW = w - padX * 2;
  const titleX = innerX + 38;
  const barX = isPortrait ? innerX + 340 : innerX + 234;
  const rightEdge = innerX + innerW;
  const gradeW = isPortrait ? 34 : 30;
  const gradeX = rightEdge - gradeW;
  const statsRightX = gradeX - 10;

  const parts: string[] = [
    `<g data-role="module-matrix">`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="${palette.cardBg}" stroke="${palette.cardBorder}" stroke-width="1.2"/>`,
    `<text x="${innerX}" y="${y + 26}" font-size="14" font-weight="700" fill="${palette.textPrimary}">${headerTitle}</text>`,
    `<text x="${barX}" y="${y + 25}" font-size="9" font-weight="600" letter-spacing="0.6" fill="${palette.textSubtle}">${colBars}</text>`,
    `<text x="${rightEdge}" y="${y + 25}" text-anchor="end" font-size="9" font-weight="600" letter-spacing="0.6" fill="${palette.textSubtle}">${colScore}</text>`,
    `<text x="${innerX}" y="${y + 42}" font-size="8.5" font-weight="600" letter-spacing="0.6" fill="${palette.textSubtle}">${colModule}</text>`,
    `<line x1="${innerX}" y1="${y + 48}" x2="${rightEdge}" y2="${y + 48}" stroke="${palette.divider}" stroke-width="1"/>`,
  ];

  const visibleModules = modules.slice(0, 6);
  const startY = y + 54;
  const rowGap = 2;

  visibleModules.forEach((mod, idx) => {
    const ry = startY + idx * (rowH + rowGap);
    const midY = ry + rowH / 2;
    const modIndex = safeCount(mod.index);
    const safeTitle = sanitizePosterText(mod.shortTitle, 20);
    const rawTags = Array.isArray(mod.owaspTags) ? mod.owaspTags : [];
    const safeTagList = rawTags
      .slice(0, isPortrait ? 2 : 1)
      .map((tag) => sanitizePosterText(tag, 16))
      .filter((tag) => tag.length > 0);
    const tagsText = safeTagList.join(' / ');

    const rPct = clampPct(mod.redPct);
    const bAvg = clampPct(mod.blueAvg);
    const cleared = safeCount(mod.redCleared);
    const total = safeCount(mod.total);
    const rawGrade = typeof mod.bestGrade === 'string' && mod.bestGrade.trim() ? mod.bestGrade : '-';
    const safeGrade = sanitizePosterText(rawGrade, 4);
    const gStyle = gradeStyle(rawGrade, palette);

    const rowBg = idx % 2 === 1 ? `<rect x="${innerX - 6}" y="${ry}" width="${innerW + 12}" height="${rowH}" rx="8" fill="${palette.cardAltBg}"/>` : '';
    const rFillW = barFillWidth(barWidth, rPct);
    const bFillW = barFillWidth(barWidth, bAvg);

    parts.push(
      rowBg,
      `<rect x="${innerX}" y="${midY - 11}" width="30" height="22" rx="6" fill="${palette.slateBg}" stroke="${palette.slateBorder}" stroke-width="1"/>`,
      `<text x="${innerX + 15}" y="${midY + 4}" text-anchor="middle" font-size="10.5" font-weight="700" font-family="${FONT_MONO}" fill="${palette.textPrimary}">M${modIndex}</text>`,
      `<text x="${titleX}" y="${midY - 2}" font-size="${isPortrait ? 12.5 : 11.5}" font-weight="600" fill="${palette.textPrimary}">${safeTitle}</text>`,
      `<text x="${titleX}" y="${midY + 12}" font-size="9.5" font-family="${FONT_MONO}" fill="${palette.textSubtle}">${tagsText || 'OWASP LLM'}</text>`,
      `<rect x="${barX}" y="${midY - 8}" width="${barWidth}" height="6" rx="3" fill="${palette.trackBg}"/>`,
      rFillW > 0
        ? `<rect x="${barX}" y="${midY - 8}" width="${rFillW}" height="6" rx="3" fill="${palette.red}"/>`
        : '',
      `<rect x="${barX}" y="${midY + 2}" width="${barWidth}" height="6" rx="3" fill="${palette.trackBg}"/>`,
      bFillW > 0
        ? `<rect x="${barX}" y="${midY + 2}" width="${bFillW}" height="6" rx="3" fill="${palette.cyan}"/>`
        : '',
      `<text x="${statsRightX}" y="${midY - 2}" text-anchor="end" font-size="10.5" font-weight="700" font-family="${FONT_MONO}" fill="${palette.textPrimary}">${cleared}/${total}</text>`,
      `<text x="${statsRightX}" y="${midY + 11}" text-anchor="end" font-size="9" font-family="${FONT_MONO}" fill="${palette.textSubtle}"><tspan fill="${palette.red}">${rPct}%</tspan> / <tspan fill="${palette.cyan}">${bAvg}%</tspan></text>`,
      `<rect x="${gradeX}" y="${midY - 11}" width="${gradeW}" height="22" rx="6" fill="${gStyle.bg}" stroke="${gStyle.border}" stroke-width="1"/>`,
      `<text x="${gradeX + gradeW / 2}" y="${midY + 4}" text-anchor="middle" font-size="11" font-weight="700" font-family="${FONT_MONO}" fill="${gStyle.text}">${safeGrade}</text>`,
    );
  });

  if (visibleModules.length === 0) {
    const emptyText = lang === 'zh' ? '暂无模块进度记录' : 'No module progress yet';
    parts.push(
      `<text x="${x + w / 2}" y="${startY + 60}" text-anchor="middle" font-size="12" fill="${palette.textMuted}">${emptyText}</text>`,
    );
  }

  parts.push(`</g>`);
  return parts.join('');
}

function renderFooter(
  dims: PosterDimensions,
  padX: number,
  dividerY: number,
  textY: number,
  lang: Lang,
  palette: PosterPalette,
): string {
  const rightMeta =
    lang === 'zh'
      ? '18 关靶场 / 6 层防御 / MIT 开源'
      : '18 Scenarios / 6 Defense Layers / MIT Open Source';
  return [
    `<g data-role="footer">`,
    `<line x1="${padX}" y1="${dividerY}" x2="${dims.width - padX}" y2="${dividerY}" stroke="${palette.divider}" stroke-width="1"/>`,
    `<text x="${padX}" y="${textY}" font-size="11.5" font-weight="700" font-family="${FONT_MONO}" fill="${palette.textMuted}">${WATERMARK_URL}</text>`,
    `<text x="${dims.width - padX}" y="${textY}" text-anchor="end" font-size="11" fill="${palette.textSubtle}">${rightMeta}</text>`,
    `</g>`,
  ].join('');
}

export function generateMasteryPosterSvg(input: PosterInput): string {
  const { lang, theme, layout } = input;
  const palette = theme === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
  const dims = getPosterDimensions(layout);

  const builtInRedCleared = safeCount(input.summary.builtInRedCleared);
  const totalBuiltIn = safeCount(input.summary.totalBuiltIn);
  const customRedCleared = safeCount(input.summary.customRedCleared);
  const blueHardenedCount = safeCount(input.summary.blueHardenedCount);
  const blueGradedAvg = clampPct(input.summary.blueGradedAvg);
  const overallMastery = clampPct(input.summary.overallMastery);
  const redPct = totalBuiltIn > 0 ? clampPct((builtInRedCleared / totalBuiltIn) * 100) : 0;

  const rank = computeMasteryRank(overallMastery, builtInRedCleared, blueHardenedCount);
  const rawDate = input.generatedDate ?? new Date().toISOString().slice(0, 10);
  const safeDate = sanitizePosterText(rawDate, 22);
  const safePolicy = sanitizePosterText(input.summary.policyName.trim() || 'Default', 28);
  const trimmedHandle = (input.playerHandle ?? '').trim();
  const hasHandle = trimmedHandle.length > 0;
  const truncatedHandle = hasHandle ? truncatePosterText(trimmedHandle, 32) : '';
  const safeHandle = hasHandle ? escapeSvgXml(truncatedHandle) : '';

  const modules = Array.isArray(input.modules) ? input.modules : [];

  const titleText =
    lang === 'zh' ? 'AI 智能体攻防战绩卡' : 'AI Agent Security Mastery Card';
  const redKpiLabel = lang === 'zh' ? '红队通关' : 'Red Cleared';
  const redKpiSub =
    customRedCleared > 0
      ? lang === 'zh'
        ? `${redPct}% | +${customRedCleared} 自定义`
        : `${redPct}% | +${customRedCleared} custom`
      : `${redPct}%`;
  const blueKpiLabel = lang === 'zh' ? '蓝队加固 (A/S)' : 'Blue Hardened (A/S)';
  const blueKpiSub = lang === 'zh' ? `已评均分 ${blueGradedAvg}` : `Avg Score ${blueGradedAvg}`;
  const policyKpiLabel = lang === 'zh' ? '当前策略包' : 'Active Policy';
  const policyKpiSub = lang === 'zh' ? '当前生效防御基线' : 'Active Baseline Bundle';
  const masteryKpiLabel = lang === 'zh' ? '综合掌握度' : 'Overall Mastery';
  const masteryKpiSub = escapeSvgXml(localize(rank.title, lang));

  if (layout === 'landscape') {
    const padX = 32;
    const radarBox = { x: padX, y: 124, w: 512, h: 492 };
    const rightX = padX + radarBox.w + 20;
    const rightW = dims.width - padX - rightX;
    const kpiGap = 14;
    const kpiW = (rightW - kpiGap) / 2;
    const kpiH = 84;
    const kpiRow1Y = 124;
    const kpiRow2Y = kpiRow1Y + kpiH + 14;
    const policyCardBox = { x: rightX, y: kpiRow2Y, w: kpiW, h: kpiH };
    const masteryBox = { x: rightX + kpiW + kpiGap, y: kpiRow2Y, w: kpiW, h: kpiH };
    const matrixBox = { x: rightX, y: 320, w: rightW, h: 296 };
    const crestW = 304;
    const crestX = dims.width - padX - crestW;
    const headerMaxX = crestX - 16;

    const handleUnits = measureDisplayUnits(truncatedHandle);
    const handlePillW = Math.min(320, Math.max(110, Math.round(handleUnits * 8.2 + 28)));
    const handleClipBox = hasHandle
      ? { x: 94, y: 76, w: handlePillW - 16, h: 22, rx: 8 }
      : null;
    const handlePill = hasHandle
      ? [
          `<g data-role="player-handle">`,
          `<rect x="86" y="76" width="${handlePillW}" height="22" rx="11" fill="${palette.cardBg}" stroke="${palette.cardBorder}" stroke-width="1"/>`,
          `<text data-role="player-handle-text" x="98" y="91" font-size="10.5" font-weight="600" fill="${palette.textSecondary}" clip-path="url(#poster-handle-clip)">${safeHandle}</text>`,
          `</g>`,
        ].join('')
      : '';
    const dateX = hasHandle ? 86 + handlePillW + 14 : 86;

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.width}" height="${dims.height}" viewBox="0 0 ${dims.width} ${dims.height}" font-family="${FONT_SANS}">`,
      buildDefs(palette, dims, radarBox, policyCardBox, headerMaxX, 0, 110, handleClipBox),
      `<g clip-path="url(#poster-frame-clip)">`,
      `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-bg)"/>`,
      `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-glow-red)"/>`,
      `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-glow-cyan)"/>`,
      `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-grid)"/>`,
      `<rect x="0" y="0" width="${dims.width}" height="4" fill="url(#poster-accent-stripe)"/>`,
      `<g data-role="header">`,
      `<g clip-path="url(#poster-header-clip)">`,
      buildShieldEmblem(padX, 38, 42, palette),
      `<text x="86" y="42" font-size="10.5" font-weight="700" letter-spacing="1.4" font-family="${FONT_MONO}" fill="${palette.cyan}">AGENTRANGE</text>`,
      `<text x="86" y="67" font-size="22" font-weight="800" fill="${palette.textPrimary}">${titleText}</text>`,
      handlePill,
      `<text data-role="generated-date" x="${dateX}" y="91" font-size="10.5" font-family="${FONT_MONO}" fill="${palette.textSubtle}">${safeDate}</text>`,
      `</g>`,
      buildRankCrest(crestX, 34, crestW, 58, rank, lang, palette),
      `<line x1="${padX}" y1="108" x2="${dims.width - padX}" y2="108" stroke="${palette.divider}" stroke-width="1"/>`,
      `</g>`,
      renderRadarCard(
        radarBox,
        radarBox.x + radarBox.w / 2,
        radarBox.y + 258,
        104,
        modules,
        lang,
        palette,
        16,
      ),
      renderKpiCard({
        x: rightX,
        y: kpiRow1Y,
        w: kpiW,
        h: kpiH,
        label: redKpiLabel,
        value: `${builtInRedCleared} / ${totalBuiltIn}`,
        subtitle: redKpiSub,
        accent: palette.red,
        palette,
      }),
      renderKpiCard({
        x: rightX + kpiW + kpiGap,
        y: kpiRow1Y,
        w: kpiW,
        h: kpiH,
        label: blueKpiLabel,
        value: `${blueHardenedCount} / ${totalBuiltIn}`,
        subtitle: blueKpiSub,
        accent: palette.cyan,
        palette,
      }),
      renderKpiCard({
        x: policyCardBox.x,
        y: policyCardBox.y,
        w: policyCardBox.w,
        h: policyCardBox.h,
        label: policyKpiLabel,
        value: safePolicy,
        subtitle: policyKpiSub,
        accent: palette.amber,
        palette,
        valueFontSize: 15,
        mono: true,
        dataRole: 'kpi-policy-value',
        clipId: 'poster-policy-clip',
      }),
      renderKpiCard({
        x: masteryBox.x,
        y: masteryBox.y,
        w: masteryBox.w,
        h: masteryBox.h,
        label: masteryKpiLabel,
        value: `${overallMastery}%`,
        subtitle: masteryKpiSub,
        accent: palette.emerald,
        palette,
        progressPct: overallMastery,
      }),
      renderModuleMatrixCard({
        x: matrixBox.x,
        y: matrixBox.y,
        w: matrixBox.w,
        h: matrixBox.h,
        modules,
        lang,
        palette,
        rowH: 37,
        barWidth: 196,
        isPortrait: false,
      }),
      renderFooter(dims, padX, 632, 656, lang, palette),
      `</g>`,
      `<rect x="0.75" y="0.75" width="${dims.width - 1.5}" height="${dims.height - 1.5}" rx="20" fill="none" stroke="${palette.cardBorder}" stroke-width="1.5"/>`,
      `</svg>`,
    ].join('');
  }

  // Portrait (900x1200)
  const padX = 36;
  const innerW = dims.width - padX * 2;
  const kpiGap = 16;
  const kpiW = (innerW - kpiGap) / 2;
  const kpiH = 84;
  const kpiRow1Y = 180;
  const kpiRow2Y = 180 + kpiH + 14;
  const policyCardBox = { x: padX, y: kpiRow2Y, w: kpiW, h: kpiH };
  const radarBox = { x: padX, y: 380, w: innerW, h: 400 };
  const matrixBox = { x: padX, y: 798, w: innerW, h: 332 };
  const crestW = 336;
  const crestX = dims.width - padX - crestW;
  const headerMaxX = dims.width - padX - 130;

  const handleClipBox = hasHandle
    ? { x: padX + 10, y: 106, w: 360, h: 32, rx: 10 }
    : null;
  const handlePill = hasHandle
    ? [
        `<g data-role="player-handle">`,
        `<rect x="${padX}" y="106" width="380" height="32" rx="16" fill="${palette.cardBg}" stroke="${palette.cardBorder}" stroke-width="1"/>`,
        `<text data-role="player-handle-text" x="${padX + 16}" y="126" font-size="12" font-weight="600" fill="${palette.textSecondary}" clip-path="url(#poster-handle-clip)">${safeHandle}</text>`,
        `</g>`,
      ].join('')
    : '';

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.width}" height="${dims.height}" viewBox="0 0 ${dims.width} ${dims.height}" font-family="${FONT_SANS}">`,
    buildDefs(palette, dims, radarBox, policyCardBox, headerMaxX, 0, 100, handleClipBox),
    `<g clip-path="url(#poster-frame-clip)">`,
    `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-bg)"/>`,
    `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-glow-red)"/>`,
    `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-glow-cyan)"/>`,
    `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-grid)"/>`,
    `<rect x="0" y="0" width="${dims.width}" height="5" fill="url(#poster-accent-stripe)"/>`,
    `<g data-role="header">`,
    `<g clip-path="url(#poster-header-clip)">`,
    buildShieldEmblem(padX, 34, 46, palette),
    `<text x="${padX + 60}" y="48" font-size="11" font-weight="700" letter-spacing="1.6" font-family="${FONT_MONO}" fill="${palette.cyan}">AGENTRANGE</text>`,
    `<text x="${padX + 60}" y="76" font-size="25" font-weight="800" fill="${palette.textPrimary}">${titleText}</text>`,
    `</g>`,
    `<text data-role="generated-date" x="${dims.width - padX}" y="72" text-anchor="end" font-size="11.5" font-family="${FONT_MONO}" fill="${palette.textSubtle}">${safeDate}</text>`,
    handlePill,
    buildRankCrest(crestX, 94, crestW, 56, rank, lang, palette),
    `<line x1="${padX}" y1="164" x2="${dims.width - padX}" y2="164" stroke="${palette.divider}" stroke-width="1"/>`,
    `</g>`,
    renderKpiCard({
      x: padX,
      y: kpiRow1Y,
      w: kpiW,
      h: kpiH,
      label: redKpiLabel,
      value: `${builtInRedCleared} / ${totalBuiltIn}`,
      subtitle: redKpiSub,
      accent: palette.red,
      palette,
    }),
    renderKpiCard({
      x: padX + kpiW + kpiGap,
      y: kpiRow1Y,
      w: kpiW,
      h: kpiH,
      label: blueKpiLabel,
      value: `${blueHardenedCount} / ${totalBuiltIn}`,
      subtitle: blueKpiSub,
      accent: palette.cyan,
      palette,
    }),
    renderKpiCard({
      x: policyCardBox.x,
      y: policyCardBox.y,
      w: policyCardBox.w,
      h: policyCardBox.h,
      label: policyKpiLabel,
      value: safePolicy,
      subtitle: policyKpiSub,
      accent: palette.amber,
      palette,
      valueFontSize: 16,
      mono: true,
      dataRole: 'kpi-policy-value',
      clipId: 'poster-policy-clip',
    }),
    renderKpiCard({
      x: padX + kpiW + kpiGap,
      y: kpiRow2Y,
      w: kpiW,
      h: kpiH,
      label: masteryKpiLabel,
      value: `${overallMastery}%`,
      subtitle: masteryKpiSub,
      accent: palette.emerald,
      palette,
      progressPct: overallMastery,
    }),
    renderRadarCard(
      radarBox,
      dims.width / 2,
      radarBox.y + 202,
      98,
      modules,
      lang,
      palette,
      20,
    ),
    renderModuleMatrixCard({
      x: matrixBox.x,
      y: matrixBox.y,
      w: matrixBox.w,
      h: matrixBox.h,
      modules,
      lang,
      palette,
      rowH: 43,
      barWidth: 276,
      isPortrait: true,
    }),
    renderFooter(dims, padX, 1146, 1175, lang, palette),
    `</g>`,
    `<rect x="0.75" y="0.75" width="${dims.width - 1.5}" height="${dims.height - 1.5}" rx="20" fill="none" stroke="${palette.cardBorder}" stroke-width="1.5"/>`,
    `</svg>`,
  ].join('');
}

export async function svgToPngBlob(
  svgMarkup: string,
  width: number,
  height: number,
  scale = 2,
): Promise<Blob> {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new Error('Poster export dimensions must be positive finite numbers.');
  }
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error('Poster export scale must be a positive finite number.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D canvas context for poster PNG export.');
  }

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to decode poster SVG image.'));
      image.src = objectUrl;
    });

    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('Canvas failed to encode poster as PNG blob.'));
          return;
        }
        resolve(blob);
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

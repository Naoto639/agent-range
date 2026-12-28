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
  dotColor: string;
  dotOpacity: string;
  slashRedOpacity: string;
  slashBlueOpacity: string;
  cardBg: string;
  cardAltBg: string;
  cardBorder: string;
  cardStrongBorder: string;
  shadowInk: string;
  divider: string;
  trackBg: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textSubtle: string;
  red: string;
  redBright: string;
  redStrong: string;
  cobalt: string;
  cyan: string;
  cobaltStrong: string;
  emerald: string;
  emeraldStrong: string;
  amber: string;
  amberStrong: string;
  onAccent: string;
  gradeNeutralBg: string;
  gradeNeutralBorder: string;
  gradeNeutralText: string;
  radarRing: string;
  radarRingOuter: string;
  radarSpoke: string;
  radarDotHalo: string;
  titleShadow: string;
  badgeBg: string;
  badgeText: string;
  isLight: boolean;
}

const DARK_PALETTE: PosterPalette = {
  bgStart: '#08080A',
  bgEnd: '#0D0D12',
  dotColor: '#FFFFFF',
  dotOpacity: '0.05',
  slashRedOpacity: '0.92',
  slashBlueOpacity: '0.88',
  cardBg: '#111114',
  cardAltBg: '#18181D',
  cardBorder: '#2A2A32',
  cardStrongBorder: '#F8F8FA',
  shadowInk: '#000000',
  divider: '#2E2E3A',
  trackBg: '#23232C',
  textPrimary: '#F8F8FA',
  textSecondary: '#D4D4DC',
  textMuted: '#9A9AA8',
  textSubtle: '#858596',
  red: '#E60012',
  redBright: '#FF3B4E',
  redStrong: '#C40010',
  cobalt: '#0066FF',
  cyan: '#00E5FF',
  cobaltStrong: '#004ED6',
  emerald: '#00D68F',
  emeraldStrong: '#047857',
  amber: '#FFE600',
  amberStrong: '#B45309',
  onAccent: '#08080A',
  gradeNeutralBg: '#1D1D24',
  gradeNeutralBorder: '#3B3B48',
  gradeNeutralText: '#9A9AA8',
  radarRing: '#2A2A32',
  radarRingOuter: '#5E5E70',
  radarSpoke: '#24242E',
  radarDotHalo: '#111114',
  titleShadow: '#E60012',
  badgeBg: '#E60012',
  badgeText: '#FFFFFF',
  isLight: false,
};

const LIGHT_PALETTE: PosterPalette = {
  bgStart: '#F6F2E9',
  bgEnd: '#EFEAE0',
  dotColor: '#0A0A0C',
  dotOpacity: '0.065',
  slashRedOpacity: '0.96',
  slashBlueOpacity: '0.94',
  cardBg: '#FFFFFF',
  cardAltBg: '#F6F2E9',
  cardBorder: '#0A0A0C',
  cardStrongBorder: '#0A0A0C',
  shadowInk: '#0A0A0C',
  divider: '#0A0A0C',
  trackBg: '#DDD6C7',
  textPrimary: '#0A0A0C',
  textSecondary: '#27272F',
  textMuted: '#52525E',
  textSubtle: '#52525E',
  red: '#C40010',
  redBright: '#C40010',
  redStrong: '#C40010',
  cobalt: '#004ED6',
  cyan: '#004ED6',
  cobaltStrong: '#004ED6',
  emerald: '#047857',
  emeraldStrong: '#047857',
  amber: '#B45309',
  amberStrong: '#B45309',
  onAccent: '#FFFFFF',
  gradeNeutralBg: '#EFEAE0',
  gradeNeutralBorder: '#0A0A0C',
  gradeNeutralText: '#52525E',
  radarRing: '#CFC8BA',
  radarRingOuter: '#0A0A0C',
  radarSpoke: '#CFC8BA',
  radarDotHalo: '#FFFFFF',
  titleShadow: '#C40010',
  badgeBg: '#0A0A0C',
  badgeText: '#F6F2E9',
  isLight: true,
};

const FONT_DISPLAY =
  "'Barlow Condensed', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif";
const FONT_SANS =
  "'Space Grotesk', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif";
const FONT_MONO =
  "'JetBrains Mono', 'Cascadia Code', ui-monospace, SFMono-Regular, Menlo, monospace";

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

function polarPoint(
  cx: number,
  cy: number,
  radius: number,
  angleRad: number,
  valuePct: number,
): { x: number; y: number } {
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

function chamferPoints(x: number, y: number, w: number, h: number, cut: number): string {
  const c = Math.max(0, Math.min(cut, w / 4, h / 4));
  return [
    `${x},${y}`,
    `${x + w - c},${y}`,
    `${x + w},${y + c}`,
    `${x + w},${y + h}`,
    `${x + c},${y + h}`,
    `${x},${y + h - c}`,
  ].join(' ');
}

function diamondPoints(cx: number, cy: number, r: number): string {
  return `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
}

function gradeStyle(grade: string, palette: PosterPalette): { bg: string; border: string; text: string } {
  const upper = grade.trim().toUpperCase();
  if (upper === 'S' || upper === 'A') {
    return {
      bg: palette.emerald,
      border: palette.cardStrongBorder,
      text: palette.isLight ? '#FFFFFF' : '#08080A',
    };
  }
  if (upper === 'B' || upper === 'C') {
    return {
      bg: palette.amber,
      border: palette.cardStrongBorder,
      text: palette.isLight ? '#FFFFFF' : '#08080A',
    };
  }
  if (upper === 'D' || upper === 'F') {
    return {
      bg: palette.redStrong,
      border: palette.cardStrongBorder,
      text: '#FFFFFF',
    };
  }
  return {
    bg: palette.gradeNeutralBg,
    border: palette.gradeNeutralBorder,
    text: palette.gradeNeutralText,
  };
}

function barFillWidth(trackWidth: number, pct: number): number {
  const clamped = clampPct(pct);
  if (clamped <= 0) return 0;
  return Math.max(4, Number(((clamped / 100) * trackWidth).toFixed(2)));
}

function renderChamferPanel(
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number,
  palette: PosterPalette,
  shadowOffset = 4,
  strokeWidth = 1.8,
  shadowColor?: string,
  strokeColor?: string,
): string {
  const sCol = shadowColor ?? palette.shadowInk;
  const bCol = strokeColor ?? palette.cardBorder;
  return [
    `<polygon points="${chamferPoints(x + shadowOffset, y + shadowOffset, w, h, cut)}" fill="${sCol}"/>`,
    `<polygon points="${chamferPoints(x, y, w, h, cut)}" fill="${palette.cardBg}" stroke="${bCol}" stroke-width="${strokeWidth}"/>`,
  ].join('');
}

function buildShieldEmblem(x: number, y: number, size: number, palette: PosterPalette): string {
  const scale = size / 44;
  return [
    `<g transform="translate(${x} ${y}) scale(${scale.toFixed(3)})">`,
    `<polygon points="4,4 38,4 44,10 44,44 10,44 4,38" fill="${palette.shadowInk}"/>`,
    `<polygon points="0,0 34,0 40,6 40,40 6,40 0,34" fill="${palette.redStrong}" stroke="${palette.cardStrongBorder}" stroke-width="1.8"/>`,
    `<path d="M20 7 L31 11.5 V19.5 C31 26.2 26.3 31.1 20 33.4 C13.7 31.1 9 26.2 9 19.5 V11.5 Z" fill="${palette.cardBg}" stroke="${palette.cardStrongBorder}" stroke-width="1.2"/>`,
    `<path d="M20 11 L27 14 V19.2 C27 23.6 24 27 20 28.8 C16 27 13 23.6 13 19.2 V14 Z" fill="${palette.cobaltStrong}"/>`,
    `<path d="M16 19.8 L18.8 22.6 L24.5 16.6" fill="none" stroke="${palette.isLight ? '#FFFFFF' : '#00E5FF'}" stroke-width="2.6" stroke-linecap="square" stroke-linejoin="miter"/>`,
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
  const rawTitle = localize(rank.title, lang);
  const rankTitle = escapeSvgXml(lang === 'en' ? rawTitle.toUpperCase() : rawTitle);
  const cx = x + 32;
  const cy = y + h / 2;

  return [
    `<g data-role="rank-crest">`,
    `<polygon points="${x + 12},${y + 4} ${x + w + 4},${y + 4} ${x + w - 6},${y + h + 4} ${x + 4},${y + h + 4}" fill="${palette.shadowInk}"/>`,
    `<polygon points="${x + 8},${y} ${x + w},${y} ${x + w - 10},${y + h} ${x},${y + h}" fill="${palette.cardBg}" stroke="${palette.cardStrongBorder}" stroke-width="2"/>`,
    `<polygon points="${x + 8},${y} ${x + 15},${y} ${x + 7},${y + h} ${x},${y + h}" fill="${rank.accentHex}"/>`,
    `<polygon points="${diamondPoints(cx, cy, 15)}" fill="${rank.accentHex}" stroke="${palette.cardStrongBorder}" stroke-width="1.6"/>`,
    `<polygon points="${diamondPoints(cx, cy, 6)}" fill="${palette.cardBg}"/>`,
    `<text x="${x + 56}" y="${y + 21}" font-size="9.5" font-weight="800" letter-spacing="1.2" font-family="${FONT_MONO}" fill="${palette.textMuted}">${eyebrow}</text>`,
    `<text x="${x + 58}" y="${y + 43}" font-size="16.5" font-weight="800" font-style="italic" font-family="${FONT_DISPLAY}" letter-spacing="0.6" fill="${palette.shadowInk}" opacity="${palette.isLight ? '0.16' : '0.9'}">${rankTitle}</text>`,
    `<text x="${x + 56}" y="${y + 41}" font-size="16.5" font-weight="800" font-style="italic" font-family="${FONT_DISPLAY}" letter-spacing="0.6" fill="${palette.textPrimary}">${rankTitle}</text>`,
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
    `<pattern id="poster-halftone" width="16" height="16" patternUnits="userSpaceOnUse">`,
    `<circle cx="3" cy="3" r="1.25" fill="${palette.dotColor}" fill-opacity="${palette.dotOpacity}"/>`,
    `<circle cx="11" cy="11" r="0.95" fill="${palette.dotColor}" fill-opacity="${palette.dotOpacity}"/>`,
    `</pattern>`,
    `<pattern id="poster-shards" width="44" height="44" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">`,
    `<line x1="0" y1="0" x2="0" y2="44" stroke="${palette.cobalt}" stroke-opacity="${palette.isLight ? '0.04' : '0.06'}" stroke-width="2"/>`,
    `</pattern>`,
    `<clipPath id="poster-frame-clip">`,
    `<rect x="0" y="0" width="${dims.width}" height="${dims.height}"/>`,
    `</clipPath>`,
    `<clipPath id="poster-header-clip">`,
    `<rect x="0" y="${headerClipY}" width="${headerTextMaxX}" height="${headerClipH}"/>`,
    `</clipPath>`,
    `<clipPath id="poster-radar-clip">`,
    `<rect x="${radarBox.x + 6}" y="${radarBox.y + 6}" width="${radarBox.w - 12}" height="${radarBox.h - 12}"/>`,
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

function renderCornerAccents(dims: PosterDimensions, palette: PosterPalette): string {
  const w = dims.width;
  const h = dims.height;
  const mid = Math.round(w / 2);
  return [
    // Subtle corner clash wedges
    `<polygon points="0,0 108,0 0,66" fill="${palette.red}" fill-opacity="${palette.slashRedOpacity}"/>`,
    `<polygon points="118,0 132,0 0,78 0,69" fill="${palette.cobalt}" fill-opacity="${palette.isLight ? '0.28' : '0.42'}"/>`,
    `<polygon points="${w},${h} ${w - 64},${h} ${w},${h - 36}" fill="${palette.cobalt}" fill-opacity="${palette.slashBlueOpacity}"/>`,
    `<polygon points="${w - 74},${h} ${w - 68},${h} ${w},${h - 40} ${w},${h - 45}" fill="${palette.red}" fill-opacity="${palette.isLight ? '0.32' : '0.5'}"/>`,
    // Split top graphic bar
    `<polygon points="0,0 ${mid + 16},0 ${mid - 8},6 0,6" fill="${palette.red}"/>`,
    `<polygon points="${mid + 16},0 ${w},0 ${w},6 ${mid - 8},6" fill="${palette.cobalt}"/>`,
  ].join('');
}

function formatZhAxisCount(count: number): string {
  if (count === 9) return '九';
  if (count === 8) return '八';
  if (count === 6) return '六';
  return String(count);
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
  const radarModules = modules.slice(0, 12);
  const axisCount = radarModules.length;
  const zhAxisCount = formatZhAxisCount(axisCount);
  const title =
    axisCount > 0
      ? lang === 'zh'
        ? `${zhAxisCount}维攻防能力雷达`
        : `${axisCount}-AXIS CAPABILITY RADAR`
      : lang === 'zh'
        ? '攻防能力雷达'
        : 'CAPABILITY RADAR';
  const subtitle =
    lang === 'zh' ? '红队攻破率 vs 蓝队防御均分 (%)' : 'RED OFFENSE % VS BLUE DEFENSE AVG';
  const redLegend = lang === 'zh' ? '红队攻破率 (%)' : 'RED OFFENSE %';
  const blueLegend = lang === 'zh' ? '蓝队防御均分' : 'BLUE DEFENSE AVG';
  const tagText = 'VS // RADAR';

  const parts: string[] = [
    `<g data-role="radar-card">`,
    renderChamferPanel(box.x, box.y, box.w, box.h, 14, palette, 4, 2),
    // Top split clash stripe inside radar card
    `<rect x="${box.x}" y="${box.y}" width="${Math.round(box.w / 2)}" height="4" fill="${palette.red}"/>`,
    `<rect x="${box.x + Math.round(box.w / 2)}" y="${box.y}" width="${box.w - Math.round(box.w / 2) - 14}" height="4" fill="${palette.cobalt}"/>`,
    // Header ribbon
    `<polygon points="${box.x + 24},${box.y + 16} ${box.x + 114},${box.y + 16} ${box.x + 108},${box.y + 34} ${box.x + 18},${box.y + 34}" fill="${palette.redStrong}"/>`,
    `<text x="${box.x + 66}" y="${box.y + 28.5}" text-anchor="middle" font-size="9.5" font-weight="800" font-family="${FONT_MONO}" letter-spacing="0.8" fill="#FFFFFF">${tagText}</text>`,
    `<text x="${box.x + 124}" y="${box.y + 31}" font-size="16" font-weight="800" font-style="italic" font-family="${FONT_DISPLAY}" letter-spacing="0.6" fill="${palette.textPrimary}">${title}</text>`,
    `<text x="${box.x + 22}" y="${box.y + 52}" font-size="10" font-weight="700" font-family="${FONT_MONO}" letter-spacing="0.5" fill="${palette.textMuted}">${subtitle}</text>`,
    `<line x1="${box.x + 22}" y1="${box.y + 62}" x2="${box.x + box.w - 22}" y2="${box.y + 62}" stroke="${palette.divider}" stroke-width="1"/>`,
    `<g clip-path="url(#poster-radar-clip)">`,
  ];

  const count = radarModules.length;
  if (count >= 3) {
    const step = (Math.PI * 2) / count;
    const ringOnes = radarModules.map(() => 1);

    for (const ring of RADAR_RINGS) {
      const pts = buildPolygonPoints(cx, cy, radius, ringOnes.map(() => ring));
      const stroke = ring === 100 ? palette.radarRingOuter : palette.radarRing;
      const dash = ring === 100 ? '' : ' stroke-dasharray="4 4"';
      const fillAttr =
        ring === 100
          ? ` fill="${palette.cardAltBg}" fill-opacity="${palette.isLight ? '0.6' : '0.45'}"`
          : ' fill="none"';
      parts.push(
        `<polygon points="${pts}"${fillAttr} stroke="${stroke}" stroke-width="${ring === 100 ? 1.8 : 1}"${dash}/>`,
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
        `<text x="${pt.x + 6}" y="${pt.y + 3}" font-size="9" font-weight="700" font-family="${FONT_MONO}" fill="${palette.textSubtle}">${ring}</text>`,
      );
    }

    const redValues = radarModules.map((m) => clampPct(m.redPct));
    const blueValues = radarModules.map((m) => clampPct(m.blueAvg));
    const redPts = buildPolygonPoints(cx, cy, radius, redValues);
    const bluePts = buildPolygonPoints(cx, cy, radius, blueValues);

    parts.push(
      `<polygon data-role="radar-blue-polygon" points="${bluePts}" fill="${palette.cobalt}" fill-opacity="${palette.isLight ? '0.18' : '0.24'}" stroke="${palette.cyan}" stroke-width="2.4" stroke-linejoin="miter"/>`,
      `<polygon data-role="radar-red-polygon" points="${redPts}" fill="${palette.red}" fill-opacity="${palette.isLight ? '0.18' : '0.24'}" stroke="${palette.redBright}" stroke-width="2.4" stroke-linejoin="miter"/>`,
    );

    blueValues.forEach((val, idx) => {
      const pt = polarPoint(cx, cy, radius, -Math.PI / 2 + idx * step, val);
      parts.push(
        `<polygon points="${diamondPoints(pt.x, pt.y, 5.2)}" fill="${palette.cyan}" stroke="${palette.radarDotHalo}" stroke-width="1.6"/>`,
      );
    });
    redValues.forEach((val, idx) => {
      const pt = polarPoint(cx, cy, radius, -Math.PI / 2 + idx * step, val);
      parts.push(
        `<polygon points="${diamondPoints(pt.x, pt.y, 5.2)}" fill="${palette.redBright}" stroke="${palette.radarDotHalo}" stroke-width="1.6"/>`,
      );
    });

    const denseAxes = count > 6;
    radarModules.forEach((mod, idx) => {
      const angle = -Math.PI / 2 + idx * step;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const labelDist =
        radius +
        (Math.abs(cos) < 0.2 ? (denseAxes ? 24 : 25) : denseAxes ? 16 : 22);
      const lx = Number((cx + labelDist * cos).toFixed(2));
      const ly = Number((cy + labelDist * sin).toFixed(2));
      const anchor = cos > 0.2 ? 'start' : cos < -0.2 ? 'end' : 'middle';
      const firstLineY =
        Math.abs(cos) < 0.2
          ? sin < 0
            ? ly - (denseAxes ? 14 : 10)
            : ly + (denseAxes ? 8 : 4)
          : sin < -0.4
            ? ly - 5
            : ly - 3;
      const safeTitle = sanitizePosterText(mod.shortTitle, labelMaxUnits);
      const rPct = clampPct(mod.redPct);
      const bAvg = clampPct(mod.blueAvg);
      const modIndex = safeCount(mod.index);
      const titleFontSize = denseAxes ? 10.5 : 11.5;
      const statFontSize = denseAxes ? 9 : 9.5;
      const lineStep = denseAxes ? 13 : 14;

      parts.push(
        `<text x="${lx}" y="${firstLineY}" text-anchor="${anchor}" font-size="${titleFontSize}" font-weight="800" fill="${palette.textPrimary}">M${modIndex} <tspan font-weight="600" fill="${palette.textSecondary}">${safeTitle}</tspan></text>`,
        `<text x="${lx}" y="${firstLineY + lineStep}" text-anchor="${anchor}" font-size="${statFontSize}" font-weight="700" font-family="${FONT_MONO}" fill="${palette.textSubtle}"><tspan fill="${palette.redBright}">R ${rPct}%</tspan> / <tspan fill="${palette.cyan}">B ${bAvg}%</tspan></text>`,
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

  const legendY = box.y + box.h - 22;
  const legendLeftX = lang === 'zh' ? cx - 134 : cx - 152;
  const legendRightX = cx + 18;
  parts.push(
    `<g data-role="radar-legend">`,
    `<line x1="${box.x + 22}" y1="${legendY - 22}" x2="${box.x + box.w - 22}" y2="${legendY - 22}" stroke="${palette.divider}" stroke-width="1"/>`,
    `<polygon points="${diamondPoints(legendLeftX + 6, legendY - 3, 6)}" fill="${palette.redBright}" stroke="${palette.cardStrongBorder}" stroke-width="1"/>`,
    `<text x="${legendLeftX + 18}" y="${legendY + 1}" font-size="10.5" font-weight="800" font-family="${FONT_MONO}" fill="${palette.textSecondary}">${redLegend}</text>`,
    `<polygon points="${diamondPoints(legendRightX + 6, legendY - 3, 6)}" fill="${palette.cyan}" stroke="${palette.cardStrongBorder}" stroke-width="1"/>`,
    `<text x="${legendRightX + 18}" y="${legendY + 1}" font-size="10.5" font-weight="800" font-family="${FONT_MONO}" fill="${palette.textSecondary}">${blueLegend}</text>`,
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
  barAccent?: string;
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
    barAccent,
    palette,
    valueFontSize = 26,
    mono = true,
    dataRole,
    clipId,
    progressPct,
  } = opts;
  const roleAttr = dataRole ? ` data-role="${dataRole}"` : '';
  const clipAttr = clipId ? ` clip-path="url(#${clipId})"` : '';
  const fontAttr = mono ? FONT_DISPLAY : FONT_SANS;
  const topBarColor = barAccent ?? accent;

  const progressBar =
    typeof progressPct === 'number'
      ? [
          `<rect x="${x + w - 98}" y="${y + h - 22}" width="82" height="7" fill="${palette.trackBg}" stroke="${palette.cardBorder}" stroke-width="0.8"/>`,
          barFillWidth(82, progressPct) > 0
            ? `<rect x="${x + w - 98}" y="${y + h - 22}" width="${barFillWidth(82, progressPct)}" height="7" fill="${palette.emerald}"/>`
            : '',
        ].join('')
      : '';

  return [
    `<g>`,
    renderChamferPanel(x, y, w, h, 9, palette, 3, 1.8),
    `<rect x="${x}" y="${y}" width="${w - 9}" height="4" fill="${topBarColor}"/>`,
    `<text x="${x + 16}" y="${y + 23}" font-size="10.5" font-weight="800" font-family="${FONT_MONO}" letter-spacing="0.4" fill="${palette.textMuted}">${label}</text>`,
    `<g${clipAttr}>`,
    `<text${roleAttr} x="${x + 16}" y="${y + 54}" font-size="${valueFontSize}" font-weight="800" font-family="${mono ? FONT_MONO : fontAttr}" fill="${accent}">${value}</text>`,
    `</g>`,
    `<text x="${x + 16}" y="${y + h - 13}" font-size="10.5" font-weight="600" fill="${palette.textSecondary}">${subtitle}</text>`,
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
  const visibleModules = modules.slice(0, 12);
  const modCount = visibleModules.length;
  const zhModCount = formatZhAxisCount(modCount);
  const headerTitle =
    modCount > 0
      ? lang === 'zh'
        ? `${zhModCount}大模块攻防进度矩阵`
        : `${modCount}-MODULE PROGRESS MATRIX`
      : lang === 'zh'
        ? '模块攻防进度矩阵'
        : 'MODULE PROGRESS MATRIX';
  const colModule = lang === 'zh' ? '模块 / OWASP' : 'MODULE / OWASP';
  const colBars = lang === 'zh' ? '红队 vs 蓝队' : 'RED VS BLUE';
  const colScore = lang === 'zh' ? '通关 / 评级' : 'SCORE / GRADE';

  const compact = modCount > 6;
  const ultraCompact = rowH <= 26;
  const tightRow = rowH <= 30;
  const padX = isPortrait ? 22 : 16;
  const innerX = x + padX;
  const innerW = w - padX * 2;
  const titleX = innerX + 40;
  const barX = isPortrait ? innerX + 340 : innerX + 228;
  const rightEdge = innerX + innerW;
  const gradeW = isPortrait ? 34 : 32;
  const gradeX = rightEdge - gradeW;
  const statsRightX = gradeX - 10;

  const headerTitleY = y + (compact ? 23 : 27);
  const headerMetaY = y + (compact ? 22 : 26);
  const colModuleY = y + (compact ? 37 : 42);
  const headerDividerY = y + (compact ? 42 : 48);

  const parts: string[] = [
    `<g data-role="module-matrix">`,
    renderChamferPanel(x, y, w, h, 12, palette, 4, 2),
    `<rect x="${x}" y="${y}" width="${w - 12}" height="4" fill="${palette.cobalt}"/>`,
    `<text x="${innerX}" y="${headerTitleY}" font-size="15" font-weight="800" font-style="italic" font-family="${FONT_DISPLAY}" letter-spacing="0.6" fill="${palette.textPrimary}">${headerTitle}</text>`,
    `<text x="${barX}" y="${headerMetaY}" font-size="9" font-weight="800" font-family="${FONT_MONO}" letter-spacing="0.6" fill="${palette.textSubtle}">${colBars}</text>`,
    `<text x="${rightEdge}" y="${headerMetaY}" text-anchor="end" font-size="9" font-weight="800" font-family="${FONT_MONO}" letter-spacing="0.6" fill="${palette.textSubtle}">${colScore}</text>`,
    `<text x="${innerX}" y="${colModuleY}" font-size="8.5" font-weight="700" font-family="${FONT_MONO}" letter-spacing="0.6" fill="${palette.textSubtle}">${colModule}</text>`,
    `<line x1="${innerX}" y1="${headerDividerY}" x2="${rightEdge}" y2="${headerDividerY}" stroke="${palette.divider}" stroke-width="1.2"/>`,
  ];

  const startY = y + (compact ? 46 : 54);
  const rowGap = compact ? 1 : 2;
  const badgeH = ultraCompact ? 18 : tightRow ? 20 : 22;
  const badgeHalf = badgeH / 2;
  const barH = ultraCompact ? 4.5 : tightRow ? 5 : 6;
  const titleOffsetY = ultraCompact ? -1.5 : -2;
  const tagOffsetY = ultraCompact ? 8.5 : tightRow ? 9.5 : 10.5;
  const titleSize = ultraCompact ? 10 : tightRow ? 10.5 : isPortrait ? 12 : 11.5;
  const tagSize = ultraCompact ? 8 : tightRow ? 8.5 : 9.2;
  const statSize = ultraCompact ? 9.2 : tightRow ? 9.5 : 10.5;
  const statSubSize = ultraCompact ? 7.8 : tightRow ? 8.2 : 9;
  const badgeFontSize = ultraCompact ? 9.2 : tightRow ? 9.8 : 10.5;
  const badgeTextOffsetY = ultraCompact ? 3.2 : tightRow ? 3.5 : 4;
  const gradeFontSize = ultraCompact ? 9.8 : tightRow ? 10.2 : 11;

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

    const rowBg =
      idx % 2 === 1
        ? `<rect x="${innerX - 6}" y="${ry}" width="${innerW + 12}" height="${rowH}" fill="${palette.cardAltBg}"/>`
        : '';
    const rowRule =
      idx > 0
        ? `<line x1="${innerX - 4}" y1="${ry}" x2="${rightEdge + 4}" y2="${ry}" stroke="${palette.divider}" stroke-opacity="${palette.isLight ? '0.28' : '0.65'}" stroke-width="0.8"/>`
        : '';
    const rFillW = barFillWidth(barWidth, rPct);
    const bFillW = barFillWidth(barWidth, bAvg);
    const redBarY = tightRow ? midY - 7 : midY - 8;
    const blueBarY = tightRow ? midY + 1.5 : midY + 2;

    parts.push(
      `<g data-role="matrix-row" data-module="M${modIndex}" data-y="${ry}" data-height="${rowH}">`,
      rowBg,
      rowRule,
      // Sharp M# badge cutout
      `<polygon points="${chamferPoints(innerX, midY - badgeHalf, 32, badgeH, 4)}" fill="${palette.cardAltBg}" stroke="${palette.cardStrongBorder}" stroke-width="1.2"/>`,
      `<text x="${innerX + 16}" y="${midY + badgeTextOffsetY}" text-anchor="middle" font-size="${badgeFontSize}" font-weight="800" font-family="${FONT_MONO}" fill="${palette.textPrimary}">M${modIndex}</text>`,
      `<text x="${titleX}" y="${midY + titleOffsetY}" font-size="${titleSize}" font-weight="700" fill="${palette.textPrimary}">${safeTitle}</text>`,
      `<text x="${titleX}" y="${midY + tagOffsetY}" font-size="${tagSize}" font-weight="600" font-family="${FONT_MONO}" fill="${palette.textSubtle}">${tagsText || 'OWASP LLM'}</text>`,
      // Hard 0px dual bars
      `<rect x="${barX}" y="${redBarY}" width="${barWidth}" height="${barH}" fill="${palette.trackBg}"/>`,
      rFillW > 0
        ? `<rect x="${barX}" y="${redBarY}" width="${rFillW}" height="${barH}" fill="${palette.redBright}"/>`
        : '',
      `<rect x="${barX}" y="${blueBarY}" width="${barWidth}" height="${barH}" fill="${palette.trackBg}"/>`,
      bFillW > 0
        ? `<rect x="${barX}" y="${blueBarY}" width="${bFillW}" height="${barH}" fill="${palette.cyan}"/>`
        : '',
      `<text x="${statsRightX}" y="${midY + titleOffsetY}" text-anchor="end" font-size="${statSize}" font-weight="800" font-family="${FONT_MONO}" fill="${palette.textPrimary}">${cleared}/${total}</text>`,
      `<text x="${statsRightX}" y="${midY + tagOffsetY}" text-anchor="end" font-size="${statSubSize}" font-weight="700" font-family="${FONT_MONO}" fill="${palette.textSubtle}"><tspan fill="${palette.redBright}">${rPct}%</tspan> / <tspan fill="${palette.cyan}">${bAvg}%</tspan></text>`,
      // Clipped rectangular grade stamp
      `<polygon points="${chamferPoints(gradeX + 1.5, midY - badgeHalf + 1.5, gradeW, badgeH, 4)}" fill="${palette.shadowInk}"/>`,
      `<polygon points="${chamferPoints(gradeX, midY - badgeHalf, gradeW, badgeH, 4)}" fill="${gStyle.bg}" stroke="${gStyle.border}" stroke-width="1.2"/>`,
      `<text x="${gradeX + gradeW / 2}" y="${midY + badgeTextOffsetY}" text-anchor="middle" font-size="${gradeFontSize}" font-weight="800" font-family="${FONT_MONO}" fill="${gStyle.text}">${safeGrade}</text>`,
      `</g>`,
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
  totalBuiltIn: number,
  lang: Lang,
  palette: PosterPalette,
): string {
  const rightMeta =
    lang === 'zh'
      ? `${totalBuiltIn} 关靶场 / 6 层防御 / MIT 开源`
      : `${totalBuiltIn} Scenarios / 6 Defense Layers / MIT Open Source`;
  return [
    `<g data-role="footer">`,
    `<line x1="${padX}" y1="${dividerY}" x2="${dims.width - padX}" y2="${dividerY}" stroke="${palette.divider}" stroke-width="1.8"/>`,
    `<text x="${padX}" y="${textY}" font-size="11.5" font-weight="800" font-family="${FONT_MONO}" fill="${palette.textPrimary}">${WATERMARK_URL}</text>`,
    `<text x="${dims.width - padX - 48}" y="${textY}" text-anchor="end" font-size="10.5" font-weight="700" font-family="${FONT_MONO}" fill="${palette.textMuted}">${rightMeta}</text>`,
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
    lang === 'zh' ? 'AI 智能体攻防战绩卡' : 'AI AGENT SECURITY MASTERY CARD';
  const redKpiLabel = lang === 'zh' ? '红队通关' : 'RED CLEARED';
  const redKpiSub =
    customRedCleared > 0
      ? lang === 'zh'
        ? `${redPct}% | +${customRedCleared} 自定义`
        : `${redPct}% | +${customRedCleared} custom`
      : `${redPct}%`;
  const blueKpiLabel = lang === 'zh' ? '蓝队加固 (A/S)' : 'BLUE HARDENED (A/S)';
  const blueKpiSub = lang === 'zh' ? `已评均分 ${blueGradedAvg}` : `Avg Score ${blueGradedAvg}`;
  const policyKpiLabel = lang === 'zh' ? '当前策略包' : 'ACTIVE POLICY';
  const policyKpiSub = lang === 'zh' ? '当前生效防御基线' : 'Active Baseline Bundle';
  const masteryKpiLabel = lang === 'zh' ? '综合掌握度' : 'OVERALL MASTERY';
  const masteryKpiSub = escapeSvgXml(localize(rank.title, lang));

  if (layout === 'landscape') {
    const padX = 32;
    const radarBox = { x: padX, y: 124, w: 512, h: 492 };
    const rightX = padX + radarBox.w + 20;
    const rightW = dims.width - padX - rightX;
    const kpiGap = 14;
    const kpiW = (rightW - kpiGap) / 2;
    const kpiH = 86;
    const kpiRow1Y = 124;
    const kpiRow2Y = kpiRow1Y + kpiH + 14;
    const policyCardBox = { x: rightX, y: kpiRow2Y, w: kpiW, h: kpiH };
    const masteryBox = { x: rightX + kpiW + kpiGap, y: kpiRow2Y, w: kpiW, h: kpiH };
    const matrixBox = { x: rightX, y: 324, w: rightW, h: 292 };
    const crestW = 314;
    const crestX = dims.width - padX - crestW;
    const headerMaxX = crestX - 18;

    const handleUnits = measureDisplayUnits(truncatedHandle);
    const handlePillW = Math.min(320, Math.max(110, Math.round(handleUnits * 8.2 + 30)));
    const handleClipBox = hasHandle
      ? { x: 100, y: 74, w: handlePillW - 14, h: 24, rx: 0 }
      : null;
    const handlePill = hasHandle
      ? [
          `<g data-role="player-handle">`,
          `<polygon points="${chamferPoints(92, 74, handlePillW, 24, 5)}" fill="${palette.cardBg}" stroke="${palette.cardStrongBorder}" stroke-width="1.4"/>`,
          `<rect x="92" y="74" width="4" height="24" fill="${palette.red}"/>`,
          `<text data-role="player-handle-text" x="104" y="90" font-size="11" font-weight="700" font-family="${FONT_MONO}" fill="${palette.textPrimary}" clip-path="url(#poster-handle-clip)">${safeHandle}</text>`,
          `</g>`,
        ].join('')
      : '';
    const dateX = hasHandle ? 92 + handlePillW + 14 : 92;

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.width}" height="${dims.height}" viewBox="0 0 ${dims.width} ${dims.height}" font-family="${FONT_SANS}">`,
      buildDefs(palette, dims, radarBox, policyCardBox, headerMaxX, 0, 112, handleClipBox),
      `<g clip-path="url(#poster-frame-clip)">`,
      `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-bg)"/>`,
      `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-halftone)"/>`,
      `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-shards)"/>`,
      renderCornerAccents(dims, palette),
      `<g data-role="header">`,
      `<g clip-path="url(#poster-header-clip)">`,
      buildShieldEmblem(padX, 30, 46, palette),
      `<polygon points="98,22 224,22 218,40 92,40" fill="${palette.badgeBg}"/>`,
      `<text x="158" y="34.5" text-anchor="middle" font-size="10" font-weight="800" letter-spacing="1.4" font-family="${FONT_MONO}" fill="${palette.badgeText}">AGENT // RANGE</text>`,
      `<text x="94" y="66" font-size="25" font-weight="800" font-style="italic" font-family="${FONT_DISPLAY}" letter-spacing="0.8" fill="${palette.titleShadow}" opacity="${palette.isLight ? '0.2' : '0.85'}">${titleText}</text>`,
      `<text x="92" y="64" font-size="25" font-weight="800" font-style="italic" font-family="${FONT_DISPLAY}" letter-spacing="0.8" fill="${palette.textPrimary}">${titleText}</text>`,
      handlePill,
      `<text data-role="generated-date" x="${dateX}" y="90" font-size="11" font-weight="700" font-family="${FONT_MONO}" fill="${palette.textMuted}">${safeDate}</text>`,
      `</g>`,
      buildRankCrest(crestX, 28, crestW, 64, rank, lang, palette),
      `<line x1="${padX}" y1="108" x2="${dims.width - padX}" y2="108" stroke="${palette.divider}" stroke-width="2"/>`,
      `</g>`,
      renderRadarCard(
        radarBox,
        radarBox.x + radarBox.w / 2,
        radarBox.y + (modules.length > 6 ? 258 : 266),
        modules.length > 8 ? 88 : modules.length > 6 ? 94 : 102,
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
        accent: palette.redBright,
        barAccent: palette.red,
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
        barAccent: palette.cobalt,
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
        accent: palette.isLight ? palette.amberStrong : palette.amber,
        barAccent: palette.isLight ? palette.amberStrong : palette.amber,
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
        barAccent: palette.emerald,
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
        rowH: modules.length > 8 ? 25 : modules.length > 6 ? 28 : 36,
        barWidth: 194,
        isPortrait: false,
      }),
      renderFooter(dims, padX, 632, 656, totalBuiltIn, lang, palette),
      `</g>`,
      `<rect x="1.5" y="1.5" width="${dims.width - 3}" height="${dims.height - 3}" fill="none" stroke="${palette.cardBorder}" stroke-width="3"/>`,
      `</svg>`,
    ].join('');
  }

  // Portrait (900x1200)
  const padX = 36;
  const innerW = dims.width - padX * 2;
  const kpiGap = 16;
  const kpiW = (innerW - kpiGap) / 2;
  const kpiH = 86;
  const kpiRow1Y = 184;
  const kpiRow2Y = 184 + kpiH + 14;
  const policyCardBox = { x: padX, y: kpiRow2Y, w: kpiW, h: kpiH };
  const radarBox = { x: padX, y: 386, w: innerW, h: 394 };
  const matrixBox = { x: padX, y: 798, w: innerW, h: 332 };
  const crestW = 340;
  const crestX = dims.width - padX - crestW;
  const headerMaxX = dims.width - padX - 140;

  const handleClipBox = hasHandle
    ? { x: padX + 12, y: 106, w: 356, h: 32, rx: 0 }
    : null;
  const handlePill = hasHandle
    ? [
        `<g data-role="player-handle">`,
        `<polygon points="${chamferPoints(padX, 106, 380, 32, 6)}" fill="${palette.cardBg}" stroke="${palette.cardStrongBorder}" stroke-width="1.6"/>`,
        `<rect x="${padX}" y="106" width="5" height="32" fill="${palette.red}"/>`,
        `<text data-role="player-handle-text" x="${padX + 18}" y="126" font-size="12" font-weight="700" font-family="${FONT_MONO}" fill="${palette.textPrimary}" clip-path="url(#poster-handle-clip)">${safeHandle}</text>`,
        `</g>`,
      ].join('')
    : '';

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.width}" height="${dims.height}" viewBox="0 0 ${dims.width} ${dims.height}" font-family="${FONT_SANS}">`,
    buildDefs(palette, dims, radarBox, policyCardBox, headerMaxX, 0, 100, handleClipBox),
    `<g clip-path="url(#poster-frame-clip)">`,
    `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-bg)"/>`,
    `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-halftone)"/>`,
    `<rect x="0" y="0" width="${dims.width}" height="${dims.height}" fill="url(#poster-shards)"/>`,
    renderCornerAccents(dims, palette),
    `<g data-role="header">`,
    `<g clip-path="url(#poster-header-clip)">`,
    buildShieldEmblem(padX, 30, 48, palette),
    `<polygon points="${padX + 66},24 ${padX + 198},24 ${padX + 192},42 ${padX + 60},42" fill="${palette.badgeBg}"/>`,
    `<text x="${padX + 129}" y="36.5" text-anchor="middle" font-size="10" font-weight="800" letter-spacing="1.5" font-family="${FONT_MONO}" fill="${palette.badgeText}">AGENT // RANGE</text>`,
    `<text x="${padX + 62}" y="76" font-size="28" font-weight="800" font-style="italic" font-family="${FONT_DISPLAY}" letter-spacing="0.8" fill="${palette.titleShadow}" opacity="${palette.isLight ? '0.2' : '0.85'}">${titleText}</text>`,
    `<text x="${padX + 60}" y="74" font-size="28" font-weight="800" font-style="italic" font-family="${FONT_DISPLAY}" letter-spacing="0.8" fill="${palette.textPrimary}">${titleText}</text>`,
    `</g>`,
    `<text data-role="generated-date" x="${dims.width - padX}" y="70" text-anchor="end" font-size="11.5" font-weight="700" font-family="${FONT_MONO}" fill="${palette.textMuted}">${safeDate}</text>`,
    handlePill,
    buildRankCrest(crestX, 94, crestW, 58, rank, lang, palette),
    `<line x1="${padX}" y1="168" x2="${dims.width - padX}" y2="168" stroke="${palette.divider}" stroke-width="2"/>`,
    `</g>`,
    renderKpiCard({
      x: padX,
      y: kpiRow1Y,
      w: kpiW,
      h: kpiH,
      label: redKpiLabel,
      value: `${builtInRedCleared} / ${totalBuiltIn}`,
      subtitle: redKpiSub,
      accent: palette.redBright,
      barAccent: palette.red,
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
      barAccent: palette.cobalt,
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
      accent: palette.isLight ? palette.amberStrong : palette.amber,
      barAccent: palette.isLight ? palette.amberStrong : palette.amber,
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
      barAccent: palette.emerald,
      palette,
      progressPct: overallMastery,
    }),
    renderRadarCard(
      radarBox,
      dims.width / 2,
      radarBox.y + 206,
      modules.length > 8 ? 80 : modules.length > 6 ? 84 : 98,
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
      rowH: modules.length > 8 ? 29 : modules.length > 6 ? 33 : 43,
      barWidth: 268,
      isPortrait: true,
    }),
    renderFooter(dims, padX, 1148, 1177, totalBuiltIn, lang, palette),
    `</g>`,
    `<rect x="1.5" y="1.5" width="${dims.width - 3}" height="${dims.height - 3}" fill="none" stroke="${palette.cardBorder}" stroke-width="3"/>`,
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

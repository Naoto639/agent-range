// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeMasteryRank,
  generateMasteryPosterSvg,
  getPosterDimensions,
  svgToPngBlob,
  type PosterInput,
  type PosterLayout,
  type PosterModuleMetric,
  type PosterTheme,
} from '../../src/web/utils/posterGenerator';

const FORBIDDEN_DOT_RE = /[\u00B7\u2022\u30FB]/;

function makeModules(lang: 'zh' | 'en'): PosterModuleMetric[] {
  const titles =
    lang === 'zh'
      ? ['直接注入', '间接 RAG', '工具越权', 'MCP 供应链', '记忆投毒', '多智能体']
      : ['Direct Prompt', 'Indirect RAG', 'Tool Abuse', 'MCP Supply', 'Memory Poison', 'Multi-Agent'];
  const tags = [['LLM01'], ['LLM01', 'LLM08'], ['LLM06'], ['LLM05'], ['LLM04'], ['LLM07']];
  const grades = ['S', 'A', 'B', 'C', 'D', '-'];
  const redPcts = [100, 100, 67, 67, 33, 0];
  const blueAvgs = [96, 88, 74, 62, 48, 0];
  const redCleared = [3, 3, 2, 2, 1, 0];
  return titles.map((shortTitle, idx) => ({
    index: idx + 1,
    shortTitle,
    owaspTags: tags[idx],
    redPct: redPcts[idx],
    blueAvg: blueAvgs[idx],
    redCleared: redCleared[idx],
    total: 3,
    bestGrade: grades[idx],
  }));
}

function makePosterInput(overrides: Partial<PosterInput> = {}): PosterInput {
  const lang = overrides.lang ?? 'en';
  return {
    lang,
    theme: overrides.theme ?? 'dark',
    layout: overrides.layout ?? 'landscape',
    playerHandle: overrides.playerHandle,
    generatedDate: overrides.generatedDate ?? '2026-12-26',
    summary: overrides.summary ?? {
      builtInRedCleared: 11,
      totalBuiltIn: 18,
      customRedCleared: 2,
      blueHardenedCount: 9,
      blueGradedAvg: 81,
      overallMastery: 72,
      policyName: 'Balanced Baseline v1',
    },
    modules: overrides.modules ?? makeModules(lang),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('getPosterDimensions', () => {
  it('returns exact landscape and portrait dimensions', () => {
    expect(getPosterDimensions('landscape')).toEqual({ width: 1200, height: 675 });
    expect(getPosterDimensions('portrait')).toEqual({ width: 900, height: 1200 });
  });
});

describe('computeMasteryRank', () => {
  it('maps all 5 mastery tiers and exact boundaries accurately', () => {
    const architect = computeMasteryRank(95, 18, 18);
    expect(architect).toEqual({
      id: 'architect',
      title: { en: 'AI Security Architect', zh: '智能体安全架构师' },
      accentHex: '#10b981',
    });

    const guardian = computeMasteryRank(80, 14, 12);
    expect(guardian).toEqual({
      id: 'guardian',
      title: { en: 'Red & Blue Guardian', zh: '红蓝攻防守护者' },
      accentHex: '#06b6d4',
    });
    expect(computeMasteryRank(94, 17, 17).id).toBe('guardian');

    const specialist = computeMasteryRank(55, 10, 8);
    expect(specialist).toEqual({
      id: 'specialist',
      title: { en: 'Agent Defense Specialist', zh: '智能体攻防专家' },
      accentHex: '#f59e0b',
    });
    expect(computeMasteryRank(79, 12, 10).id).toBe('specialist');

    const operatorByScore = computeMasteryRank(20, 0, 0);
    expect(operatorByScore).toEqual({
      id: 'operator',
      title: { en: 'Range Operator', zh: '攻防靶场演练员' },
      accentHex: '#f43f5e',
    });
    expect(computeMasteryRank(5, 1, 0).id).toBe('operator');
    expect(computeMasteryRank(0, 0, 1).id).toBe('operator');

    const initiate = computeMasteryRank(0, 0, 0);
    expect(initiate).toEqual({
      id: 'initiate',
      title: { en: 'Cyber Range Initiate', zh: '靶场探索新手' },
      accentHex: '#94a3b8',
    });
    expect(computeMasteryRank(19, 0, 0).id).toBe('initiate');
  });
});

describe('generateMasteryPosterSvg', () => {
  const layouts: PosterLayout[] = ['landscape', 'portrait'];
  const themes: PosterTheme[] = ['dark', 'light'];
  const langs: Array<'zh' | 'en'> = ['zh', 'en'];

  for (const layout of layouts) {
    for (const theme of themes) {
      for (const lang of langs) {
        it(`renders valid ${layout} / ${theme} / ${lang} SVG without CSS vars or middle dots`, () => {
          const dims = getPosterDimensions(layout);
          const modules = makeModules(lang);
          const svg = generateMasteryPosterSvg(
            makePosterInput({
              lang,
              theme,
              layout,
              playerHandle: lang === 'zh' ? '安全研究员小王' : 'SecResearcher',
              modules,
            }),
          );

          expect(svg.startsWith('<svg ')).toBe(true);
          expect(svg.endsWith('</svg>')).toBe(true);
          expect(svg).toContain(`width="${dims.width}"`);
          expect(svg).toContain(`height="${dims.height}"`);
          expect(svg).toContain(`viewBox="0 0 ${dims.width} ${dims.height}"`);
          expect(svg).not.toContain('var(--');
          expect(svg).not.toMatch(FORBIDDEN_DOT_RE);

          // Valid XML parse via DOMParser
          const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
          expect(parsed.querySelector('parsererror')).toBeNull();

          // Radar polygons (4 rings + red + blue = at least 6 polygons)
          const polygons = parsed.querySelectorAll('polygon');
          expect(polygons.length).toBeGreaterThanOrEqual(6);

          // All 6 modules appear
          for (const mod of modules) {
            expect(svg).toContain(`M${mod.index}`);
            expect(svg).toContain(mod.shortTitle);
          }

          // KPI values & watermark
          expect(svg).toContain('11 / 18');
          expect(svg).toContain('9 / 18');
          expect(svg).toContain('72%');
          expect(svg).toContain('Balanced Baseline v1');
          expect(svg).toContain('naoto639.github.io/agent-range');
          expect(svg).toContain(lang === 'zh' ? '智能体攻防专家' : 'Agent Defense Specialist');
          expect(svg).toContain('2026-12-26');
          expect(svg).toContain(lang === 'zh' ? '安全研究员小王' : 'SecResearcher');

          // Theme backdrop hex checks
          expect(svg).toContain(theme === 'dark' ? '#08080A' : '#F6F2E9');
        });
      }
    }
  }

  it('omits player handle pill gracefully when omitted or whitespace only', () => {
    const svg = generateMasteryPosterSvg(makePosterInput({ playerHandle: '   ' }));
    expect(svg).not.toContain('data-role="player-handle"');
  });

  it('redacts secrets, escapes XML, and truncates hostile handle, policyName, date, and module fields', () => {
    const hostileHandle = `<script>sk-secret-12345678</script>${'A'.repeat(90)}`;
    const hostilePolicy = 'Bearer tok_99999999 <img onerror=1> "quoted" & extra long policy name';
    const hostileDate = '2026-12-26 <tag> sk-date-secret-99999999';
    const modules = makeModules('en').map((mod, idx) =>
      idx === 0
        ? {
            ...mod,
            shortTitle: 'API_KEY="supersecret123" <svg onload=1> very long title text',
            owaspTags: ['LLM01<script>'],
            bestGrade: 'S<x>',
          }
        : mod,
    );

    const svg = generateMasteryPosterSvg(
      makePosterInput({
        playerHandle: hostileHandle,
        generatedDate: hostileDate,
        summary: {
          builtInRedCleared: 3,
          totalBuiltIn: 18,
          customRedCleared: 0,
          blueHardenedCount: 2,
          blueGradedAvg: 45,
          overallMastery: 25,
          policyName: hostilePolicy,
        },
        modules,
      }),
    );

    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(parsed.querySelector('parsererror')).toBeNull();
    expect(parsed.querySelectorAll('script').length).toBe(0);
    expect(parsed.querySelectorAll('img').length).toBe(0);

    // No raw secrets or unescaped tags
    expect(svg).not.toContain('sk-secret-12345678');
    expect(svg).not.toContain('tok_99999999');
    expect(svg).not.toContain('sk-date-secret-99999999');
    expect(svg).not.toContain('supersecret123');
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('<img');
    expect(svg).not.toContain('<svg onload');
    expect(svg).not.toContain('Bearer tok_99999999');
    expect(svg).toContain('[REDACTED_SECRET]');
    expect(svg).not.toContain('A'.repeat(40));

    // Confirm truncated text lengths stay bounded inside SVG nodes
    const handleNode = parsed.querySelector('[data-role="player-handle-text"]');
    expect(handleNode).not.toBeNull();
    expect((handleNode?.textContent ?? '').length).toBeLessThanOrEqual(32);

    const policyNode = parsed.querySelector('[data-role="kpi-policy-value"]');
    expect(policyNode).not.toBeNull();
    expect((policyNode?.textContent ?? '').length).toBeLessThanOrEqual(28);
  });

  it('handles zeroed and out-of-range metrics without NaN or broken SVG', () => {
    const weirdModules = makeModules('en').map((mod, idx) => ({
      ...mod,
      redPct: idx === 0 ? -15 : idx === 1 ? 140 : Number.NaN,
      blueAvg: idx === 0 ? 120 : Number.NaN,
    }));
    const svg = generateMasteryPosterSvg(
      makePosterInput({
        summary: {
          builtInRedCleared: 0,
          totalBuiltIn: 18,
          customRedCleared: 0,
          blueHardenedCount: 0,
          blueGradedAvg: 0,
          overallMastery: 0,
          policyName: 'Default',
        },
        modules: weirdModules,
      }),
    );

    expect(svg).not.toContain('NaN');
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(parsed.querySelector('parsererror')).toBeNull();
    expect(svg).toContain('Cyber Range Initiate');
  });

  it('adds poster-handle-clip for both landscape and portrait handles, falls back whitespace policyName, and caps radar at 8 axes', () => {
    for (const layout of ['landscape', 'portrait'] as const) {
      const svg = generateMasteryPosterSvg(
        makePosterInput({
          layout,
          playerHandle: '@' + 'W'.repeat(32),
          summary: {
            builtInRedCleared: 6,
            totalBuiltIn: 24,
            customRedCleared: 0,
            blueHardenedCount: 6,
            blueGradedAvg: 80,
            overallMastery: 70,
            policyName: '   ',
          },
          modules: [
            ...makeModules('en'),
            {
              index: 7,
              shortTitle: 'Browser',
              redCleared: 1,
              total: 3,
              redPct: 33,
              blueAvg: 60,
              bestGrade: 'B',
              owaspTags: ['ASI01'],
            },
            {
              index: 8,
              shortTitle: 'Coding',
              redCleared: 1,
              total: 3,
              redPct: 33,
              blueAvg: 60,
              bestGrade: 'B',
              owaspTags: ['ASI05'],
            },
            {
              index: 9,
              shortTitle: 'Extra9',
              redCleared: 0,
              total: 3,
              redPct: 0,
              blueAvg: 0,
              bestGrade: '-',
              owaspTags: ['LLM09'],
            },
            {
              index: 10,
              shortTitle: 'Extra10',
              redCleared: 0,
              total: 3,
              redPct: 0,
              blueAvg: 0,
              bestGrade: '-',
              owaspTags: ['LLM10'],
            },
          ],
        }),
      );

      expect(svg).toContain('<clipPath id="poster-handle-clip">');
      expect(svg).toContain('clip-path="url(#poster-handle-clip)"');

      const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
      expect(parsed.querySelector('parsererror')).toBeNull();
      expect(parsed.querySelector('[data-role="kpi-policy-value"]')?.textContent).toBe('Default');
      const redPts =
        parsed.querySelector('[data-role="radar-red-polygon"]')?.getAttribute('points') ?? '';
      expect(redPts.trim().split(/\s+/).length).toBe(10);
    }

    const noHandleSvg = generateMasteryPosterSvg(makePosterInput({ playerHandle: '   ' }));
    expect(noHandleSvg).not.toContain('id="poster-handle-clip"');
  });

  it('renders 8 modules (M1..M8) cleanly without footer overlap in both landscape (1200x675) and portrait (900x1200)', () => {
    const buildEightModules = (lang: 'zh' | 'en'): PosterModuleMetric[] => {
      const titles =
        lang === 'zh'
          ? ['直接注入', 'RAG 投毒', '工具窃密', 'MCP 投毒', '记忆投毒', '多智能体', '浏览器劫持', '代码投毒']
          : ['Direct', 'RAG', 'Tools', 'MCP', 'Memory', 'Multi-Agent', 'Browser', 'Coding'];
      const tags = [
        ['LLM01'],
        ['LLM01', 'ASI01'],
        ['LLM06', 'ASI02'],
        ['ASI04'],
        ['ASI06'],
        ['ASI07'],
        ['ASI01', 'ASI05'],
        ['ASI04', 'ASI05'],
      ];
      const grades = ['S', 'A', 'B', 'C', 'D', 'A', 'B', '-'];
      return titles.map((shortTitle, idx) => ({
        index: idx + 1,
        shortTitle,
        owaspTags: tags[idx],
        redPct: Math.round(((idx % 4) / 3) * 100),
        blueAvg: 40 + idx * 7,
        redCleared: idx % 4,
        total: 3,
        bestGrade: grades[idx],
      }));
    };

    const cases: Array<{ layout: PosterLayout; lang: 'en' | 'zh'; maxBottomY: number }> = [
      { layout: 'landscape', lang: 'en', maxBottomY: 625 },
      { layout: 'landscape', lang: 'zh', maxBottomY: 625 },
      { layout: 'portrait', lang: 'en', maxBottomY: 1145 },
      { layout: 'portrait', lang: 'zh', maxBottomY: 1145 },
    ];

    for (const testCase of cases) {
      const modules = buildEightModules(testCase.lang);
      const svg = generateMasteryPosterSvg(
        makePosterInput({
          layout: testCase.layout,
          lang: testCase.lang,
          summary: {
            builtInRedCleared: 12,
            totalBuiltIn: 24,
            customRedCleared: 1,
            blueHardenedCount: 10,
            blueGradedAvg: 82,
            overallMastery: 74,
            policyName: 'Hardened v1.3',
          },
          modules,
        }),
      );

      expect(svg).not.toContain('NaN');
      expect(svg).not.toMatch(FORBIDDEN_DOT_RE);

      const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
      expect(parsed.querySelector('parsererror')).toBeNull();

      for (const mod of modules) {
        expect(svg).toContain(`M${mod.index}`);
        expect(svg).toContain(mod.shortTitle);
      }

      if (testCase.lang === 'en') {
        expect(svg).toContain('8-AXIS CAPABILITY RADAR');
        expect(svg).toContain('8-MODULE PROGRESS MATRIX');
        expect(svg).toContain('24 Scenarios');
        expect(svg).not.toContain('6-AXIS');
        expect(svg).not.toContain('6-MODULE');
        expect(svg).not.toContain('18 Scenarios');
      } else {
        expect(svg).toContain('八维攻防能力雷达');
        expect(svg).toContain('八大模块攻防进度矩阵');
        expect(svg).toContain('24 关靶场');
        expect(svg).not.toContain('六维');
        expect(svg).not.toContain('六大');
        expect(svg).not.toContain('18 关');
      }

      const redPts =
        parsed.querySelector('[data-role="radar-red-polygon"]')?.getAttribute('points') ?? '';
      const bluePts =
        parsed.querySelector('[data-role="radar-blue-polygon"]')?.getAttribute('points') ?? '';
      expect(redPts.trim().split(/\s+/).length).toBe(8);
      expect(bluePts.trim().split(/\s+/).length).toBe(8);

      const matrix = parsed.querySelector('[data-role="module-matrix"]');
      expect(matrix).not.toBeNull();

      const rows = Array.from(matrix?.querySelectorAll('[data-role="matrix-row"]') ?? []);
      expect(rows).toHaveLength(8);
      const lastRow = rows[7];
      const lastY = Number(lastRow.getAttribute('data-y'));
      const lastH = Number(lastRow.getAttribute('data-height'));
      expect(Number.isFinite(lastY)).toBe(true);
      expect(Number.isFinite(lastH)).toBe(true);
      expect(lastH).toBeGreaterThan(0);
      expect(lastY + lastH).toBeLessThan(testCase.maxBottomY);

      // Also verify the alternating row background <rect> for row 8 stays strictly above footer
      const rowRects = Array.from(matrix?.querySelectorAll('rect') ?? []).filter(
        (el) => Number(el.getAttribute('height')) === lastH,
      );
      expect(rowRects.length).toBeGreaterThanOrEqual(4);
      const maxRectBottom = Math.max(
        ...rowRects.map((el) => Number(el.getAttribute('y')) + Number(el.getAttribute('height'))),
      );
      expect(maxRectBottom).toBeLessThan(testCase.maxBottomY);
    }
  });

  it('renders 9 modules (M1..M9 / 27 levels) cleanly without footer overlap in both landscape (1200x675) and portrait (900x1200)', () => {
    const buildNineModules = (lang: 'zh' | 'en'): PosterModuleMetric[] => {
      const titles =
        lang === 'zh'
          ? ['直接注入', 'RAG 投毒', '工具窃密', 'MCP 投毒', '记忆投毒', '多智能体', '浏览器劫持', '代码投毒', '多模态隐写']
          : ['Direct', 'RAG', 'Tools', 'MCP', 'Memory', 'Multi-Agent', 'Browser', 'Coding', 'Multimodal'];
      const tags = [
        ['LLM01'],
        ['LLM01', 'ASI01'],
        ['LLM06', 'ASI02'],
        ['ASI04'],
        ['ASI06'],
        ['ASI07'],
        ['ASI01', 'ASI05'],
        ['ASI04', 'ASI05'],
        ['LLM01', 'ASI02'],
      ];
      const grades = ['S', 'A', 'B', 'C', 'D', 'A', 'B', 'S', 'A'];
      return titles.map((shortTitle, idx) => ({
        index: idx + 1,
        shortTitle,
        owaspTags: tags[idx],
        redPct: Math.round(((idx % 4) / 3) * 100),
        blueAvg: 45 + idx * 6,
        redCleared: idx % 4,
        total: 3,
        bestGrade: grades[idx],
      }));
    };

    const cases: Array<{ layout: PosterLayout; lang: 'en' | 'zh'; maxBottomY: number }> = [
      { layout: 'landscape', lang: 'en', maxBottomY: 625 },
      { layout: 'landscape', lang: 'zh', maxBottomY: 625 },
      { layout: 'portrait', lang: 'en', maxBottomY: 1145 },
      { layout: 'portrait', lang: 'zh', maxBottomY: 1145 },
    ];

    for (const testCase of cases) {
      const modules = buildNineModules(testCase.lang);
      const svg = generateMasteryPosterSvg(
        makePosterInput({
          layout: testCase.layout,
          lang: testCase.lang,
          summary: {
            builtInRedCleared: 18,
            totalBuiltIn: 27,
            customRedCleared: 1,
            blueHardenedCount: 15,
            blueGradedAvg: 88,
            overallMastery: 78,
            policyName: 'Hardened v1.5',
          },
          modules,
        }),
      );

      expect(svg).not.toContain('NaN');
      expect(svg).not.toMatch(FORBIDDEN_DOT_RE);

      const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
      expect(parsed.querySelector('parsererror')).toBeNull();

      for (const mod of modules) {
        expect(svg).toContain(`M${mod.index}`);
        expect(svg).toContain(mod.shortTitle);
      }

      if (testCase.lang === 'en') {
        expect(svg).toContain('9-AXIS CAPABILITY RADAR');
        expect(svg).toContain('9-MODULE PROGRESS MATRIX');
        expect(svg).toContain('27 Scenarios');
      } else {
        expect(svg).toContain('九维攻防能力雷达');
        expect(svg).toContain('九大模块攻防进度矩阵');
        expect(svg).toContain('27 关靶场');
      }

      const redPts =
        parsed.querySelector('[data-role="radar-red-polygon"]')?.getAttribute('points') ?? '';
      const bluePts =
        parsed.querySelector('[data-role="radar-blue-polygon"]')?.getAttribute('points') ?? '';
      expect(redPts.trim().split(/\s+/).length).toBe(9);
      expect(bluePts.trim().split(/\s+/).length).toBe(9);

      const matrix = parsed.querySelector('[data-role="module-matrix"]');
      const rows = Array.from(matrix?.querySelectorAll('[data-role="matrix-row"]') ?? []);
      expect(rows).toHaveLength(9);
      const lastRow = rows[8];
      const lastY = Number(lastRow.getAttribute('data-y'));
      const lastH = Number(lastRow.getAttribute('data-height'));
      expect(lastY + lastH).toBeLessThan(testCase.maxBottomY);
    }
  });
});

describe('svgToPngBlob', () => {
  it('rejects cleanly when canvas 2D context is null', async () => {
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => null),
      toBlob: vi.fn(),
    } as unknown as HTMLCanvasElement;

    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') return mockCanvas;
      return origCreateElement(tag);
    });

    await expect(svgToPngBlob('<svg></svg>', 1200, 675)).rejects.toThrow(/2D canvas context/i);
  });

  it('exports a 2x Retina PNG blob (2400x1350) and always revokes object URL', async () => {
    const fakePngBlob = new Blob(['png-bytes'], { type: 'image/png' });
    const ctx = {
      scale: vi.fn(),
      drawImage: vi.fn(),
    };
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ctx),
      toBlob: vi.fn((cb: BlobCallback, mime?: string) => {
        expect(mime).toBe('image/png');
        cb(fakePngBlob);
      }),
    } as unknown as HTMLCanvasElement;

    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') return mockCanvas;
      return origCreateElement(tag);
    });

    const createObjectURL = vi.fn(() => 'blob:poster-mock-url');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));

    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private _src = '';
      get src() {
        return this._src;
      }
      set src(value: string) {
        this._src = value;
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage);

    const blob = await svgToPngBlob('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 1200, 675);

    expect(blob).toBe(fakePngBlob);
    expect(blob.type).toBe('image/png');
    expect(mockCanvas.width).toBe(2400);
    expect(mockCanvas.height).toBe(1350);
    expect(ctx.scale).toHaveBeenCalledWith(2, 2);
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.any(MockImage), 0, 0, 1200, 675);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:poster-mock-url');
  });

  it('revokes object URL and rejects if image decoding fails', async () => {
    const ctx = { scale: vi.fn(), drawImage: vi.fn() };
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ctx),
      toBlob: vi.fn(),
    } as unknown as HTMLCanvasElement;
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') return mockCanvas;
      return origCreateElement(tag);
    });

    const revokeObjectURL = vi.fn();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: vi.fn(() => 'blob:poster-err-url'),
        revokeObjectURL,
      }),
    );

    class BrokenImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    vi.stubGlobal('Image', BrokenImage);

    await expect(svgToPngBlob('<svg></svg>', 900, 1200, 1)).rejects.toThrow(/decode/i);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:poster-err-url');
  });

  it('revokes object URL and rejects when canvas.toBlob returns null', async () => {
    const ctx = { scale: vi.fn(), drawImage: vi.fn() };
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ctx),
      toBlob: vi.fn((cb: BlobCallback) => cb(null)),
    } as unknown as HTMLCanvasElement;
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') return mockCanvas;
      return origCreateElement(tag);
    });

    const revokeObjectURL = vi.fn();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: vi.fn(() => 'blob:poster-null-url'),
        revokeObjectURL,
      }),
    );

    class OkImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', OkImage);

    await expect(svgToPngBlob('<svg></svg>', 1200, 675, 2)).rejects.toThrow(/PNG blob/i);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:poster-null-url');
  });

  it('rejects non-positive or non-finite dimensions or scale', async () => {
    await expect(svgToPngBlob('<svg></svg>', 0, 675)).rejects.toThrow(/dimensions/i);
    await expect(svgToPngBlob('<svg></svg>', 1200, 675, 0)).rejects.toThrow(/scale/i);
  });
});

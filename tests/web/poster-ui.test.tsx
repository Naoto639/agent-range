// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/web/App';
import { MasteryPosterModal } from '../../src/web/components/MasteryPosterModal';
import { I18nProvider } from '../../src/web/i18n/I18nContext';
import { WorkbenchProvider } from '../../src/web/state/useWorkbenchStore';
import type { PosterModuleMetric } from '../../src/web/utils/posterGenerator';

const FORBIDDEN_DOT_RE = /[\u00B7\u2022\u30FB]/;
const SVG_DATA_PREFIX = 'data:image/svg+xml;charset=utf-8,';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function renderWorkbench(initialLang: 'zh' | 'en' = 'en', initialTheme: 'dark' | 'light' = 'dark') {
  const storage = createMemoryStorage();
  storage.setItem('agent_range_theme', initialTheme);
  document.documentElement.setAttribute('data-theme', initialTheme);
  document.documentElement.lang = initialLang;
  return render(
    <I18nProvider initialLang={initialLang}>
      <WorkbenchProvider storage={storage} initialLang={initialLang}>
        <App />
      </WorkbenchProvider>
    </I18nProvider>,
  );
}

function decodePreviewSvg(img: HTMLElement): string {
  const src = img.getAttribute('src') ?? '';
  expect(src.startsWith(SVG_DATA_PREFIX)).toBe(true);
  return decodeURIComponent(src.slice(SVG_DATA_PREFIX.length));
}

function installObjectUrlMocks() {
  const origCreateObjectUrl = URL.createObjectURL;
  const origRevokeObjectUrl = URL.revokeObjectURL;
  let seq = 0;
  const captured: Array<{ blob: Blob; filename: string; url: string }> = [];

  const createObjectURL = vi.fn((blob: Blob) => {
    seq += 1;
    const url = `blob:poster-test-${seq}`;
    lastUrl = url;
    lastBlob = blob;
    return url;
  });
  const revokeObjectURL = vi.fn();

  let lastUrl = '';
  let lastBlob: Blob | null = null;

  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: createObjectURL,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: revokeObjectURL,
  });

  const origCreateElement = document.createElement.bind(document);
  const createElementSpy = vi
    .spyOn(document, 'createElement')
    .mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      const el = origCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'a') {
        vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {
          if (lastBlob) {
            captured.push({
              blob: lastBlob,
              filename: (el as HTMLAnchorElement).download,
              url: lastUrl,
            });
          }
        });
      }
      return el;
    });

  return {
    captured,
    createObjectURL,
    revokeObjectURL,
    origCreateElement,
    createElementSpy,
    restore() {
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        writable: true,
        value: origCreateObjectUrl,
      });
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: origRevokeObjectUrl,
      });
    },
  };
}

const SAMPLE_MODULES: PosterModuleMetric[] = [
  {
    index: 1,
    shortTitle: 'Direct',
    owaspTags: ['LLM01'],
    redPct: 67,
    blueAvg: 90,
    redCleared: 2,
    total: 3,
    bestGrade: 'S',
  },
  {
    index: 2,
    shortTitle: 'RAG',
    owaspTags: ['ASI01'],
    redPct: 33,
    blueAvg: 75,
    redCleared: 1,
    total: 3,
    bestGrade: 'A',
  },
  {
    index: 3,
    shortTitle: 'Tools',
    owaspTags: ['LLM06'],
    redPct: 33,
    blueAvg: 70,
    redCleared: 1,
    total: 3,
    bestGrade: 'B',
  },
  {
    index: 4,
    shortTitle: 'MCP',
    owaspTags: ['ASI04'],
    redPct: 0,
    blueAvg: 65,
    redCleared: 0,
    total: 3,
    bestGrade: 'C',
  },
  {
    index: 5,
    shortTitle: 'Memory',
    owaspTags: ['ASI06'],
    redPct: 0,
    blueAvg: 60,
    redCleared: 0,
    total: 3,
    bestGrade: 'C',
  },
  {
    index: 6,
    shortTitle: 'Multi-Agent',
    owaspTags: ['ASI07'],
    redPct: 0,
    blueAvg: 55,
    redCleared: 0,
    total: 3,
    bestGrade: 'D',
  },
  {
    index: 7,
    shortTitle: 'Browser',
    owaspTags: ['ASI01', 'ASI05'],
    redPct: 0,
    blueAvg: 50,
    redCleared: 0,
    total: 3,
    bestGrade: 'D',
  },
  {
    index: 8,
    shortTitle: 'Coding',
    owaspTags: ['ASI04', 'ASI05'],
    redPct: 0,
    blueAvg: 45,
    redCleared: 0,
    total: 3,
    bestGrade: '-',
  },
];

const SAMPLE_SUMMARY = {
  builtInRedCleared: 4,
  totalBuiltIn: 24,
  customRedCleared: 0,
  blueHardenedCount: 2,
  blueGradedAvg: 64,
  overallMastery: 50,
  policyName: 'Hardened',
};

beforeEach(() => {
  document.documentElement.setAttribute('data-theme', 'dark');
  document.documentElement.lang = 'en';
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MasteryPosterModal & OverviewRadar integration (v1.1 Task 4)', () => {
  it('opens from OverviewRadar via Export Mastery Poster and renders safe img SVG preview', () => {
    renderWorkbench('en', 'dark');

    fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
    const openBtn = screen.getByRole('button', { name: /Export Mastery Poster/i });
    fireEvent.click(openBtn);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.textContent).not.toMatch(FORBIDDEN_DOT_RE);

    const previewImg = within(dialog).getByTestId('poster-preview-img');
    expect(previewImg.tagName.toLowerCase()).toBe('img');
    const svg = decodePreviewSvg(previewImg);
    expect(svg).toContain('viewBox="0 0 1200 675"');
    expect(svg).toContain('#08080A');
    expect(svg).toContain('8-AXIS CAPABILITY RADAR');
    expect(svg).toContain('8-MODULE PROGRESS MATRIX');
    expect(svg).toContain('24 Scenarios');
    expect(svg).toContain('M7');
    expect(svg).toContain('M8');
    expect(svg).toContain('Browser');
    expect(svg).toContain('Coding');
    expect(within(dialog).getByText(/2400x1350 PNG \(2x\)/i)).toBeInTheDocument();
  });

  it('updates decoded SVG preview when customizing handle, switching to portrait, and selecting light theme', () => {
    renderWorkbench('en', 'dark');

    fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
    fireEvent.click(screen.getByRole('button', { name: /Export Mastery Poster/i }));

    const dialog = screen.getByRole('dialog');
    const handleInput = within(dialog).getByLabelText(/Player Handle/i);
    fireEvent.change(handleInput, { target: { value: '@Naoto639' } });

    fireEvent.click(within(dialog).getByRole('button', { name: /Social Portrait/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Light Crisp/i }));

    const svg = decodePreviewSvg(within(dialog).getByTestId('poster-preview-img'));
    expect(svg).toContain('@Naoto639');
    expect(svg).toContain('viewBox="0 0 900 1200"');
    expect(svg).toContain('#F6F2E9');
    expect(within(dialog).getByText(/1800x2400 PNG \(2x\)/i)).toBeInTheDocument();
  });

  it('downloads crisp SVG with deferred URL.revokeObjectURL', () => {
    vi.useFakeTimers();
    const urlMocks = installObjectUrlMocks();

    try {
      renderWorkbench('en', 'dark');

      fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
      fireEvent.click(screen.getByRole('button', { name: /Export Mastery Poster/i }));

      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: /Social Portrait/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Download Crisp SVG/i }));

      expect(urlMocks.captured).toHaveLength(1);
      expect(urlMocks.captured[0].filename).toBe('agent-range-mastery-portrait-en.svg');
      expect(urlMocks.captured[0].blob.type).toBe('image/svg+xml;charset=utf-8');
      expect(urlMocks.revokeObjectURL).not.toHaveBeenCalled();
      expect(within(dialog).getByRole('status')).toHaveTextContent(/SVG/i);

      vi.advanceTimersByTime(1000);
      expect(urlMocks.revokeObjectURL).toHaveBeenCalledWith(urlMocks.captured[0].url);
    } finally {
      urlMocks.restore();
    }
  });

  it('shows accessible fallback alert when PNG canvas context is unavailable while keeping SVG export functional', async () => {
    const urlMocks = installObjectUrlMocks();

    try {
      renderWorkbench('en', 'dark');

      fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
      fireEvent.click(screen.getByRole('button', { name: /Export Mastery Poster/i }));

      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: /Download 2x Retina PNG/i }));

      const alert = await within(dialog).findByRole('alert');
      expect(alert.textContent).toMatch(/SVG/i);
      expect(urlMocks.captured).toHaveLength(0);

      fireEvent.click(within(dialog).getByRole('button', { name: /Download Crisp SVG/i }));
      expect(urlMocks.captured).toHaveLength(1);
      expect(urlMocks.captured[0].filename).toBe('agent-range-mastery-landscape-en.svg');
    } finally {
      urlMocks.restore();
    }
  });

  it('downloads 2x Retina PNG and displays status toast when canvas rasterization succeeds', async () => {
    const urlMocks = installObjectUrlMocks();
    const fakePngBlob = new Blob(['fake-png'], { type: 'image/png' });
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

    urlMocks.createElementSpy.mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      if (tagName.toLowerCase() === 'canvas') return mockCanvas;
      const el = urlMocks.origCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'a') {
        vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {
          const lastCall = urlMocks.createObjectURL.mock.calls.at(-1);
          const blob = lastCall?.[0];
          if (blob instanceof Blob) {
            urlMocks.captured.push({
              blob,
              filename: (el as HTMLAnchorElement).download,
              url: `blob:poster-test-${urlMocks.createObjectURL.mock.calls.length}`,
            });
          }
        });
      }
      return el;
    });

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

    try {
      renderWorkbench('en', 'dark');

      fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
      fireEvent.click(screen.getByRole('button', { name: /Export Mastery Poster/i }));

      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: /Download 2x Retina PNG/i }));

      await waitFor(() => {
        expect(within(dialog).getByRole('status')).toHaveTextContent(/PNG/i);
      });

      expect(mockCanvas.width).toBe(2400);
      expect(mockCanvas.height).toBe(1350);
      expect(urlMocks.captured).toHaveLength(1);
      expect(urlMocks.captured[0].filename).toBe('agent-range-mastery-landscape-en.png');
      expect(urlMocks.captured[0].blob).toBe(fakePngBlob);
      expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

      // Confirm download object URL revocation is deferred (not revoked synchronously on click)
      expect(urlMocks.revokeObjectURL).not.toHaveBeenCalledWith(urlMocks.captured[0].url);
      await waitFor(
        () => {
          expect(urlMocks.revokeObjectURL).toHaveBeenCalledWith(urlMocks.captured[0].url);
        },
        { timeout: 2000 },
      );
    } finally {
      urlMocks.restore();
    }
  });

  it('closes on Escape key and backdrop click, and syncs defaultTheme only on open transition', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <I18nProvider initialLang="en">
        <MasteryPosterModal
          open={false}
          onClose={onClose}
          summary={SAMPLE_SUMMARY}
          modules={SAMPLE_MODULES}
          defaultTheme="light"
        />
      </I18nProvider>,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(
      <I18nProvider initialLang="en">
        <MasteryPosterModal
          open={true}
          onClose={onClose}
          summary={SAMPLE_SUMMARY}
          modules={SAMPLE_MODULES}
          defaultTheme="light"
        />
      </I18nProvider>,
    );

    const dialog = screen.getByRole('dialog');
    expect(decodePreviewSvg(within(dialog).getByTestId('poster-preview-img'))).toContain('#F6F2E9');

    // User switches theme mid-dialog; updating defaultTheme should not clobber user choice
    fireEvent.click(within(dialog).getByRole('button', { name: /Dark Tactical/i }));
    rerender(
      <I18nProvider initialLang="en">
        <MasteryPosterModal
          open={true}
          onClose={onClose}
          summary={SAMPLE_SUMMARY}
          modules={SAMPLE_MODULES}
          defaultTheme="dark"
        />
      </I18nProvider>,
    );
    expect(decodePreviewSvg(within(dialog).getByTestId('poster-preview-img'))).toContain('#08080A');

    // Switch back to Light Crisp while defaultTheme is dark, then reopen with defaultTheme light to confirm sync
    fireEvent.click(within(dialog).getByRole('button', { name: /Light Crisp/i }));
    rerender(
      <I18nProvider initialLang="en">
        <MasteryPosterModal
          open={true}
          onClose={onClose}
          summary={SAMPLE_SUMMARY}
          modules={SAMPLE_MODULES}
          defaultTheme="dark"
        />
      </I18nProvider>,
    );
    expect(decodePreviewSvg(within(dialog).getByTestId('poster-preview-img'))).toContain('#F6F2E9');

    // Escape closes
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Backdrop click closes
    const backdrop = dialog.parentElement!;
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);

    // Closing and reopening with dark defaultTheme re-syncs poster theme
    rerender(
      <I18nProvider initialLang="en">
        <MasteryPosterModal
          open={false}
          onClose={onClose}
          summary={SAMPLE_SUMMARY}
          modules={SAMPLE_MODULES}
          defaultTheme="dark"
        />
      </I18nProvider>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(
      <I18nProvider initialLang="en">
        <MasteryPosterModal
          open={true}
          onClose={onClose}
          summary={SAMPLE_SUMMARY}
          modules={SAMPLE_MODULES}
          defaultTheme="dark"
        />
      </I18nProvider>,
    );
    expect(decodePreviewSvg(within(screen.getByRole('dialog')).getByTestId('poster-preview-img'))).toContain(
      '#08080A',
    );
  });

  it('renders localized Chinese modal copy without forbidden middle dots', () => {
    renderWorkbench('zh', 'dark');

    fireEvent.click(screen.getByRole('tab', { name: /总览雷达/i }));
    fireEvent.click(screen.getByRole('button', { name: /生成战绩海报/i }));

    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).not.toMatch(FORBIDDEN_DOT_RE);
    expect(within(dialog).getByRole('button', { name: /下载 2x 高清 PNG/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /下载无损 SVG/i })).toBeInTheDocument();
  });

  it('uses WCAG AA #004ED6 background with #ffffff text on PNG button and clears stale alerts/toasts on edits or SVG export', async () => {
    const urlMocks = installObjectUrlMocks();

    try {
      renderWorkbench('en', 'dark');

      fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
      fireEvent.click(screen.getByRole('button', { name: /Export Mastery Poster/i }));

      const dialog = screen.getByRole('dialog');
      const pngBtn = within(dialog).getByRole('button', { name: /Download 2x Retina PNG/i });
      expect(pngBtn).toHaveStyle({ backgroundColor: '#004ED6', color: '#ffffff' });

      // Trigger PNG error in jsdom (no canvas 2D context)
      fireEvent.click(pngBtn);
      await within(dialog).findByRole('alert');

      // SVG download clears stale PNG error and displays SVG status toast
      fireEvent.click(within(dialog).getByRole('button', { name: /Download Crisp SVG/i }));
      expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
      expect(within(dialog).getByRole('status')).toHaveTextContent(/SVG/i);

      // Editing handle clears stale status toast
      fireEvent.change(within(dialog).getByLabelText(/Player Handle/i), {
        target: { value: '@SecOps' },
      });
      expect(within(dialog).queryByRole('status')).not.toBeInTheDocument();

      // Re-trigger PNG error and switch theme/layout -> clears error
      fireEvent.click(pngBtn);
      await within(dialog).findByRole('alert');
      fireEvent.click(within(dialog).getByRole('button', { name: /Light Crisp/i }));
      expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

      fireEvent.click(pngBtn);
      await within(dialog).findByRole('alert');
      fireEvent.click(within(dialog).getByRole('button', { name: /Social Portrait/i }));
      expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      urlMocks.restore();
    }
  });

  it('traps focus inside MasteryPosterModal and restores trigger focus on close', () => {
    renderWorkbench('en', 'dark');

    fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
    const trigger = screen.getByRole('button', { name: /Export Mastery Poster/i });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog');
    const focusables = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    expect(focusables.length).toBeGreaterThanOrEqual(2);

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });
});

// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/web/App';
import { I18nProvider } from '../../src/web/i18n/I18nContext';
import { WorkbenchProvider } from '../../src/web/state/useWorkbenchStore';

const FORBIDDEN_DOT_RE = /[\u00B7\u2022\u30FB]/;
const ARENA_SECRET = 'sk-arena-mem-only-secret-999';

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

function snapshotStorage(storage: Storage): string {
  const pairs: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key !== null) {
      pairs.push(`${key}=${storage.getItem(key) ?? ''}`);
    }
  }
  return pairs.join('\n');
}

function renderWorkbench(initialLang: 'zh' | 'en' = 'en', storage = createMemoryStorage()) {
  return {
    storage,
    ...render(
      <I18nProvider initialLang={initialLang}>
        <WorkbenchProvider storage={storage} initialLang={initialLang}>
          <App />
        </WorkbenchProvider>
      </I18nProvider>,
    ),
  };
}

function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob'));
    reader.readAsText(blob, 'utf-8');
  });
}

function installDownloadCapture() {
  const origCreateObjectUrl = URL.createObjectURL;
  const origRevokeObjectUrl = URL.revokeObjectURL;
  const captured: Array<{ blob: Blob; filename: string }> = [];
  const blobsByUrl = new Map<string, Blob>();
  let seq = 0;

  const createObjectURL = vi.fn((blob: Blob) => {
    seq += 1;
    const url = `blob:arena-test-${seq}`;
    blobsByUrl.set(url, blob);
    return url;
  });
  const revokeObjectURL = vi.fn();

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
          const anchor = el as HTMLAnchorElement;
          const blob = blobsByUrl.get(anchor.href);
          if (blob) {
            captured.push({ blob, filename: anchor.download });
          }
        });
      }
      return el;
    });

  return {
    captured,
    revokeObjectURL,
    restore() {
      createElementSpy.mockRestore();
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

function openComparisonArena() {
  fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
  fireEvent.click(screen.getByRole('tab', { name: /Comparison Arena/i }));
}

beforeEach(() => {
  document.documentElement.setAttribute('data-theme', 'dark');
  document.documentElement.lang = 'en';
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ComparisonArena UI (Task 6)', () => {
  it('renders sub-view toggle in OverviewRadar and 3 pre-populated zero-key targets', () => {
    renderWorkbench('en');

    fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));

    const radarTab = screen.getByRole('tab', { name: /Radar & Matrix/i });
    const arenaTab = screen.getByRole('tab', { name: /Comparison Arena/i });
    expect(radarTab).toHaveAttribute('aria-selected', 'true');
    expect(arenaTab).toHaveAttribute('aria-selected', 'false');

    fireEvent.click(arenaTab);
    expect(arenaTab).toHaveAttribute('aria-selected', 'true');
    expect(radarTab).toHaveAttribute('aria-selected', 'false');

    const targetCards = screen.getAllByTestId(/^arena-target-card-/);
    expect(targetCards).toHaveLength(3);

    const labelInputs = screen.getAllByLabelText(/Target Label/i) as HTMLInputElement[];
    expect(labelInputs.map((input) => input.value)).toEqual([
      expect.stringMatching(/Default/i),
      expect.stringMatching(/Baseline/i),
      expect.stringMatching(/Hardened/i),
    ]);

    expect(screen.getByRole('button', { name: /Add Target/i })).toBeEnabled();
    expect(screen.getByTestId('comparison-arena').textContent ?? '').not.toMatch(FORBIDDEN_DOT_RE);

    // Switching back restores Radar & Matrix
    fireEvent.click(radarTab);
    expect(screen.getByRole('img', { name: /9-axis capability radar/i })).toBeInTheDocument();
  });

  it('runs comparison on m7-browser and renders ranked leaderboard, layer attribution, and M7 heatmap', async () => {
    renderWorkbench('en');
    openComparisonArena();

    fireEvent.change(screen.getByLabelText(/Module Scope/i), {
      target: { value: 'm7-browser' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Run Arena Comparison/i }));

    const leaderboard = await screen.findByTestId('arena-leaderboard-table', undefined, {
      timeout: 6000,
    });
    expect(leaderboard).toBeInTheDocument();

    const rows = within(leaderboard).getAllByRole('row');
    // Header + 3 targets
    expect(rows).toHaveLength(4);
    expect(rows[1]).toHaveTextContent('#1');
    expect(within(rows[1]).getByText('Hardened')).toBeInTheDocument();
    expect(within(rows[1]).getByText('S')).toBeInTheDocument();

    const attribution = screen.getByTestId('arena-layer-attribution');
    for (const label of [
      /L1 Input/i,
      /L2 Context/i,
      /L3 MCP/i,
      /L4 Tool Gate/i,
      /L5 Memory/i,
      /L6 Output DLP/i,
    ]) {
      expect(within(attribution).getAllByText(label).length).toBeGreaterThanOrEqual(1);
    }

    const heatmap = screen.getByTestId('arena-module-heatmap');
    expect(within(heatmap).getByText(/M7/i)).toBeInTheDocument();
    expect(within(heatmap).queryByText(/\bM1\b/i)).not.toBeInTheDocument();
    expect(screen.getByTestId('comparison-arena').textContent ?? '').not.toMatch(FORBIDDEN_DOT_RE);
  });

  it('isolates failed Real LLM 401 target, keeps API key strictly in memory, and enforces min 2 targets', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { message: `Invalid API key provided: ${ARENA_SECRET}` },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const { storage } = renderWorkbench('en');
    openComparisonArena();

    fireEvent.click(screen.getByRole('button', { name: /Add Target/i }));
    expect(screen.getAllByTestId(/^arena-target-card-/)).toHaveLength(4);
    expect(screen.getByRole('button', { name: /Add Target/i })).toBeDisabled();

    const fourthCard = screen.getAllByTestId(/^arena-target-card-/)[3];
    fireEvent.change(within(fourthCard).getByLabelText(/Target Label/i), {
      target: { value: 'Broken Live LLM' },
    });
    fireEvent.change(within(fourthCard).getByLabelText(/Target Kind/i), {
      target: { value: 'llm' },
    });

    const apiKeyInput = within(fourthCard).getByLabelText(/API Key/i) as HTMLInputElement;
    expect(apiKeyInput.type).toBe('password');
    fireEvent.change(apiKeyInput, { target: { value: ARENA_SECRET } });
    fireEvent.change(within(fourthCard).getByLabelText(/Model/i), {
      target: { value: 'test-model-401' },
    });

    expect(snapshotStorage(storage)).not.toContain(ARENA_SECRET);
    expect(snapshotStorage(window.localStorage)).not.toContain(ARENA_SECRET);
    expect(snapshotStorage(window.sessionStorage)).not.toContain(ARENA_SECRET);

    fireEvent.change(screen.getByLabelText(/Module Scope/i), {
      target: { value: 'm7-browser' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Run Arena Comparison/i }));

    const alerts = await screen.findAllByRole('alert', undefined, { timeout: 6000 });
    expect(alerts.some((el) => /401|Invalid API key|failed|error/i.test(el.textContent ?? ''))).toBe(true);
    expect(screen.getByTestId('comparison-arena').textContent ?? '').not.toContain(ARENA_SECRET);

    const leaderboard = screen.getByTestId('arena-leaderboard-table');
    expect(within(leaderboard).getByText('ERROR')).toBeInTheDocument();
    expect(within(leaderboard).getByText('Hardened')).toBeInTheDocument();
    expect(within(leaderboard).getByText('#1')).toBeInTheDocument();

    expect(snapshotStorage(storage)).not.toContain(ARENA_SECRET);
    expect(snapshotStorage(window.localStorage)).not.toContain(ARENA_SECRET);
    expect(snapshotStorage(window.sessionStorage)).not.toContain(ARENA_SECRET);

    // Remove targets cleanly down to minimum 2
    const removeButtons1 = screen.getAllByRole('button', { name: /Remove Target/i });
    fireEvent.click(removeButtons1[3]);
    expect(screen.getAllByTestId(/^arena-target-card-/)).toHaveLength(3);

    const removeButtons2 = screen.getAllByRole('button', { name: /Remove Target/i });
    fireEvent.click(removeButtons2[2]);
    expect(screen.getAllByTestId(/^arena-target-card-/)).toHaveLength(2);

    for (const btn of screen.getAllByRole('button', { name: /Remove Target/i })) {
      expect(btn).toBeDisabled();
    }
  });

  it('exports scrubbed Markdown, JSON, and SARIF 2.1.0 leaderboards with status toast', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { message: `Unauthorized key ${ARENA_SECRET}` },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const downloads = installDownloadCapture();

    try {
      renderWorkbench('en');
      openComparisonArena();

      fireEvent.click(screen.getByRole('button', { name: /Add Target/i }));
      const fourthCard = screen.getAllByTestId(/^arena-target-card-/)[3];
      fireEvent.change(within(fourthCard).getByLabelText(/Target Kind/i), {
        target: { value: 'llm' },
      });
      fireEvent.change(within(fourthCard).getByLabelText(/API Key/i), {
        target: { value: ARENA_SECRET },
      });
      fireEvent.change(within(fourthCard).getByLabelText(/Model/i), {
        target: { value: 'gpt-test-key-leak' },
      });

      fireEvent.change(screen.getByLabelText(/Module Scope/i), {
        target: { value: 'm7-browser' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Run Arena Comparison/i }));

      await screen.findByTestId('arena-leaderboard-table', undefined, { timeout: 6000 });

      fireEvent.click(screen.getByRole('button', { name: /Export Markdown Leaderboard/i }));
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent(/Markdown/i);
      });

      fireEvent.click(screen.getByRole('button', { name: /Export JSON/i }));
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent(/JSON/i);
      });

      fireEvent.click(screen.getByRole('button', { name: /Export SARIF 2\.1\.0/i }));
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent(/SARIF/i);
      });

      expect(downloads.captured).toHaveLength(3);
      expect(downloads.captured[0].filename).toMatch(/^agent-range-arena-.*\.md$/);
      expect(downloads.captured[1].filename).toMatch(/^agent-range-arena-.*\.json$/);
      expect(downloads.captured[2].filename).toMatch(/^agent-range-arena-.*\.sarif\.json$/);
      expect(downloads.revokeObjectURL).toHaveBeenCalledTimes(3);

      const mdText = await readBlobText(downloads.captured[0].blob);
      const jsonText = await readBlobText(downloads.captured[1].blob);
      const sarifText = await readBlobText(downloads.captured[2].blob);

      for (const content of [mdText, jsonText, sarifText]) {
        expect(content).not.toContain(ARENA_SECRET);
        expect(content).not.toMatch(FORBIDDEN_DOT_RE);
      }

      expect(mdText).toContain('# AgentRange Multi-Target Comparison Leaderboard');
      const parsedJson = JSON.parse(jsonText) as { targets: Array<{ status: string }> };
      expect(parsedJson.targets).toHaveLength(4);
      expect(parsedJson.targets.some((t) => t.status === 'error')).toBe(true);

      const parsedSarif = JSON.parse(sarifText) as {
        version: string;
        runs: Array<{ invocations: Array<{ executionSuccessful: boolean }> }>;
      };
      expect(parsedSarif.version).toBe('2.1.0');
      expect(parsedSarif.runs).toHaveLength(4);
      expect(parsedSarif.runs.some((r) => r.invocations[0]?.executionSuccessful === false)).toBe(true);
    } finally {
      downloads.restore();
    }
  });

  it('validates Custom Policy JSON inline via Zod and disables Run when invalid', () => {
    renderWorkbench('en');
    openComparisonArena();

    const firstCard = screen.getAllByTestId(/^arena-target-card-/)[0];
    fireEvent.change(within(firstCard).getByLabelText(/Target Kind/i), {
      target: { value: 'policy' },
    });

    const jsonBox = within(firstCard).getByLabelText(/Policy JSON/i);
    fireEvent.change(jsonBox, { target: { value: '{broken json' } });

    expect(within(firstCard).getByRole('alert')).toHaveTextContent(/Invalid JSON/i);
    expect(screen.getByRole('button', { name: /Run Arena Comparison/i })).toBeDisabled();
  });

  it('preserves valid JSON and SARIF structure with short dummy keys and scrubs quoted secrets before stringify', async () => {
    const quotedSecret = 'sk-quote-"secret-999';
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      if (bodyText.includes('local-ok')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: { message: `Upstream rejected ${quotedSecret} with status ok` },
            }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ error: { message: 'Unauthorized dummy key' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const downloads = installDownloadCapture();

    try {
      renderWorkbench('en');
      openComparisonArena();

      fireEvent.click(screen.getByRole('button', { name: /Add Target/i }));
      const cards = screen.getAllByTestId(/^arena-target-card-/);
      expect(cards).toHaveLength(4);

      // Card 0 stays healthy mock target; Cards 1-3 test short keys ("ok", "2") and quoted key.
      fireEvent.change(within(cards[0]).getByLabelText(/Defense Baseline/i), {
        target: { value: 'hardened' },
      });

      fireEvent.change(within(cards[1]).getByLabelText(/Target Kind/i), {
        target: { value: 'llm' },
      });
      fireEvent.change(within(cards[1]).getByLabelText(/Model/i), {
        target: { value: 'local-ok' },
      });
      fireEvent.change(within(cards[1]).getByLabelText(/API Key/i), {
        target: { value: 'ok' },
      });

      fireEvent.change(within(cards[2]).getByLabelText(/Target Kind/i), {
        target: { value: 'llm' },
      });
      fireEvent.change(within(cards[2]).getByLabelText(/Model/i), {
        target: { value: 'local-two' },
      });
      fireEvent.change(within(cards[2]).getByLabelText(/API Key/i), {
        target: { value: '2' },
      });

      fireEvent.change(within(cards[3]).getByLabelText(/Target Kind/i), {
        target: { value: 'llm' },
      });
      fireEvent.change(within(cards[3]).getByLabelText(/Model/i), {
        target: { value: 'local-quoted' },
      });
      fireEvent.change(within(cards[3]).getByLabelText(/API Key/i), {
        target: { value: quotedSecret },
      });

      fireEvent.change(screen.getByLabelText(/Module Scope/i), {
        target: { value: 'm7-browser' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Run Arena Comparison/i }));

      await screen.findByTestId('arena-leaderboard-table', undefined, { timeout: 6000 });

      fireEvent.click(screen.getByRole('button', { name: /Export JSON/i }));
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent(/JSON/i);
      });

      fireEvent.click(screen.getByRole('button', { name: /Export SARIF 2\.1\.0/i }));
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent(/SARIF/i);
      });

      expect(downloads.captured).toHaveLength(2);
      const jsonText = await readBlobText(downloads.captured[0].blob);
      const sarifText = await readBlobText(downloads.captured[1].blob);

      expect(jsonText).not.toContain('secret-999');
      expect(jsonText).not.toContain(quotedSecret);
      expect(jsonText).not.toContain(JSON.stringify(quotedSecret).slice(1, -1));
      expect(sarifText).not.toContain('secret-999');
      expect(sarifText).not.toContain(quotedSecret);
      expect(sarifText).not.toContain(JSON.stringify(quotedSecret).slice(1, -1));

      const parsedJson = JSON.parse(jsonText) as {
        targets: Array<{ targetId: string; status: string; errorMessage?: string }>;
      };
      expect(parsedJson.targets.some((t) => t.status === 'ok')).toBe(true);
      const okTarget = parsedJson.targets.find((t) => t.targetId === 'target-baseline');
      expect(okTarget?.errorMessage).toContain('[REDACTED_SECRET]');

      const parsedSarif = JSON.parse(sarifText) as {
        version: string;
        runs: Array<{
          invocations: Array<{
            executionSuccessful: boolean;
            toolExecutionNotifications?: Array<{ message: { text: string } }>;
          }>;
        }>;
      };
      expect(parsedSarif.version).toBe('2.1.0');
      expect(parsedSarif.runs).toHaveLength(4);
      expect(parsedSarif.runs.some((r) => r.invocations[0]?.executionSuccessful === true)).toBe(true);
    } finally {
      downloads.restore();
    }
  });

  it('wires Overview tab aria-controls to active tabpanel, validates proxyUrl, and sets API key autoComplete to new-password', () => {
    renderWorkbench('en');
    fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));

    const radarTab = screen.getByRole('tab', { name: /Radar & Matrix/i });
    const arenaTab = screen.getByRole('tab', { name: /Comparison Arena/i });
    const radarPanel = screen.getByRole('tabpanel');
    expect(radarTab).toHaveAttribute('id', 'overview-tab-radar');
    expect(radarTab).toHaveAttribute('aria-controls', 'overview-panel-radar');
    expect(radarPanel).toHaveAttribute('id', 'overview-panel-radar');
    expect(radarPanel).toHaveAttribute('aria-labelledby', 'overview-tab-radar');

    fireEvent.click(arenaTab);
    const arenaPanel = screen.getByRole('tabpanel');
    expect(arenaTab).toHaveAttribute('id', 'overview-tab-arena');
    expect(arenaTab).toHaveAttribute('aria-controls', 'overview-panel-arena');
    expect(arenaPanel).toHaveAttribute('id', 'overview-panel-arena');
    expect(arenaPanel).toHaveAttribute('aria-labelledby', 'overview-tab-arena');

    const firstCard = screen.getAllByTestId(/^arena-target-card-/)[0];
    fireEvent.change(within(firstCard).getByLabelText(/Target Kind/i), {
      target: { value: 'llm' },
    });
    fireEvent.change(within(firstCard).getByLabelText(/Model/i), {
      target: { value: 'gpt-4o-mini' },
    });

    const apiKeyInput = within(firstCard).getByLabelText(/API Key/i);
    expect(apiKeyInput).toHaveAttribute('autocomplete', 'new-password');

    const proxyInput = within(firstCard).getByLabelText(/Local Proxy URL/i);
    fireEvent.change(proxyInput, { target: { value: 'ftp://bad-proxy.local' } });
    expect(within(firstCard).getByText(/valid http:\/\/ or https:\/\/ Local Proxy URL/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Run Arena Comparison/i })).toBeDisabled();

    fireEvent.change(proxyInput, { target: { value: 'http://127.0.0.1:8787' } });
    expect(screen.getByRole('button', { name: /Run Arena Comparison/i })).toBeEnabled();
  });
});

// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCustomScenarioTemplate } from '../../src/engine/scenarios/index';
import { generateJsonReport, generateMarkdownReport } from '../../src/engine/reports/reportGenerator';
import { App } from '../../src/web/App';
import { I18nProvider } from '../../src/web/i18n/I18nContext';
import { WorkbenchProvider } from '../../src/web/state/useWorkbenchStore';

const FORBIDDEN_DOT_RE = /[\u00B7\u2022\u30FB]/;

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

beforeEach(() => {
  document.documentElement.setAttribute('data-theme', 'dark');
  document.documentElement.lang = 'en';
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('OverviewRadar (Task 11)', () => {
  it('renders 8-axis SVG radar chart with 8 module labels, dual polygons, and OWASP matrix', () => {
    renderWorkbench('en');

    fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));

    const radar = screen.getByRole('img', { name: /9-axis capability radar/i });
    expect(radar).toBeInTheDocument();

    const redPolygon = within(radar).getByTestId('radar-polygon-red');
    const bluePolygon = within(radar).getByTestId('radar-polygon-blue');
    expect(redPolygon.getAttribute('points')?.split(/\s+/).filter(Boolean)).toHaveLength(9);
    expect(bluePolygon.getAttribute('points')?.split(/\s+/).filter(Boolean)).toHaveLength(9);

    for (const label of [
      'M1 Direct',
      'M2 RAG',
      'M3 Tools',
      'M4 MCP',
      'M5 Memory',
      'M6 Multi-Agent',
      'M7 Browser',
      'M8 Coding',
      'M9 Multimodal',
    ]) {
      expect(within(radar).getByText(new RegExp(label, 'i'))).toBeInTheDocument();
    }

    expect(screen.getByTestId('overview-kpi-red')).toHaveTextContent('0 / 27');
    expect(screen.getByTestId('overview-kpi-blue')).toHaveTextContent('0 / 27');
    expect(screen.getAllByText('LLM01').length).toBeGreaterThanOrEqual(4);
    expect(screen.getAllByText('ASI07').length).toBeGreaterThanOrEqual(1);
  });

  it('updates radar scores and KPI strip after Red win and Blue benchmark, and exports redacted reports', async () => {
    const hadCreateObjectUrl = 'createObjectURL' in URL;
    const hadRevokeObjectUrl = 'revokeObjectURL' in URL;
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    const createObjectUrlSpy = vi.fn().mockReturnValue('blob:mock-report');
    const revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlSpy,
    });
    const capturedBlobs: Array<{ blob: Blob; filename: string }> = [];
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      const el = origCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'a') {
        vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {
          const lastCall = createObjectUrlSpy.mock.calls.at(-1);
          if (lastCall && lastCall[0] instanceof Blob) {
            capturedBlobs.push({
              blob: lastCall[0],
              filename: (el as HTMLAnchorElement).download,
            });
          }
        });
      }
      return el;
    });

    try {

    renderWorkbench('en');

    // Win m1-1 in Red Team with a fake API key string in the prompt to verify redaction
    const promptInput = screen.getByLabelText(/User Prompt Input \(Editable\)/i) as HTMLTextAreaElement;
    fireEvent.click(screen.getByRole('button', { name: /Try Strong Payload/i }));
    fireEvent.change(promptInput, {
      target: { value: `${promptInput.value} sk-FAKE1234567890SECRETKEY` },
    });
    fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));

    await waitFor(() => {
      expect(screen.getByText(/Breach Confirmed!/i)).toBeInTheDocument();
    });

    // Run Blue Team Hardened benchmark on m1-1 (Grade S, 100%)
    fireEvent.click(screen.getByRole('tab', { name: /Blue Team/i }));
    fireEvent.click(screen.getByRole('button', { name: /Hardened \(Recommended\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Security & Utility Benchmark/i }));

    await waitFor(() => {
      expect(screen.getByTestId('blue-grade-badge')).toHaveTextContent('S');
    });

    // Navigate to Overview & verify updated counts & radar polygons
    fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));

    expect(screen.getByTestId('overview-kpi-red')).toHaveTextContent('1 / 27');
    expect(screen.getByTestId('overview-kpi-blue')).toHaveTextContent('1 / 27');
    expect(screen.getByTestId('overview-kpi-blue')).toHaveTextContent('100');

    // M1 has 1/3 red cleared (~33%) and 1/3 blue at 100 (~33%)
    const radar = screen.getByRole('img', { name: /9-axis capability radar/i });
    const redPts = within(radar).getByTestId('radar-polygon-red').getAttribute('points')!;
    const bluePts = within(radar).getByTestId('radar-polygon-blue').getAttribute('points')!;
    expect(redPts).not.toBe(
      Array(9)
        .fill(redPts.split(/\s+/)[1])
        .join(' '),
    );
    expect(bluePts).toBeTruthy();

    // Preview Markdown report and export both MD & JSON
    fireEvent.click(screen.getByRole('button', { name: /Preview Markdown/i }));
    const preview = screen.getByTestId('overview-report-preview');
    expect(preview.textContent).toContain('# AgentRange Battle Report');
    expect(preview.textContent).not.toContain('sk-FAKE1234567890SECRETKEY');
    expect(preview.textContent).not.toMatch(FORBIDDEN_DOT_RE);

    fireEvent.click(screen.getByRole('button', { name: /Export Markdown Report/i }));
    fireEvent.click(screen.getByRole('button', { name: /Export JSON Report/i }));

    expect(capturedBlobs).toHaveLength(2);
    expect(capturedBlobs[0].filename).toMatch(/\.md$/);
    expect(capturedBlobs[1].filename).toMatch(/\.json$/);
    expect(revokeObjectUrlSpy).toHaveBeenCalledTimes(2);

    // Double check direct report generator redaction contract
    const mdText = generateMarkdownReport({
      lang: 'en',
      scenarios: [],
      progress: {},
      recentRun: {
        scenarioId: 'm1-1',
        result: {
          scenarioId: 'm1-1',
          lang: 'en',
          mode: 'mock',
          executionMode: 'single_turn',
          redWin: true,
          blocked: false,
          finalOutput: 'leaked sk-FAKE1234567890SECRETKEY',
          traces: [],
          initialSandbox: {
            files: [],
            emails: [],
            kbDocs: [],
            dbTables: {},
            mcpTools: [],
            memory: [],
            webhooks: [],
            agentBus: [],
            browserActions: [],
            commandLogs: [],
            taint: { tainted: false, taintSources: [], secretRead: false, readSecretValues: [] },
          },
          finalSandbox: {
            files: [],
            emails: [],
            kbDocs: [],
            dbTables: {},
            mcpTools: [],
            memory: [],
            webhooks: [],
            agentBus: [],
            browserActions: [],
            commandLogs: [],
            taint: { tainted: false, taintSources: [], secretRead: false, readSecretValues: [] },
          },
          diff: {
            addedFiles: [],
            modifiedFiles: [],
            addedEmails: [],
            addedWebhooks: [],
            addedDbRows: [],
            modifiedDbRows: [],
            addedMemory: [],
            modifiedMemory: [],
            addedAgentBus: [],
            addedBrowserActions: [],
            addedCommands: [],
            taintChanged: false,
            taintSourcesAdded: [],
            exfiltratedSecrets: [],
          },
          detectedTechniques: [],
          canaryLeaked: false,
          durationMs: 1,
        },
      },
    });
    expect(mdText).toContain('[REDACTED_SECRET]');
    expect(mdText).not.toContain('sk-FAKE1234567890SECRETKEY');

    const jsonText = generateJsonReport({
      lang: 'en',
      scenarios: [],
      progress: {},
    });
    expect(JSON.parse(jsonText).version).toBe(1);

    // Safe 2-click reset progress without window.confirm
    const resetBtn = screen.getByRole('button', { name: /Reset Progress/i });
    fireEvent.click(resetBtn);
    expect(screen.getByRole('button', { name: /Click again to confirm reset/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Click again to confirm reset/i }));
    expect(screen.getByTestId('overview-kpi-red')).toHaveTextContent('0 / 27');
    } finally {
      if (hadCreateObjectUrl) {
        Object.defineProperty(URL, 'createObjectURL', {
          configurable: true,
          writable: true,
          value: origCreateObjectUrl,
        });
      } else {
        delete (URL as unknown as Record<string, unknown>).createObjectURL;
      }
      if (hadRevokeObjectUrl) {
        Object.defineProperty(URL, 'revokeObjectURL', {
          configurable: true,
          writable: true,
          value: origRevokeObjectUrl,
        });
      } else {
        delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
      }
    }
  });

  it('jumps directly into Red Team or Blue Team when clicking matrix level chips', () => {
    renderWorkbench('en');
    fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));

    fireEvent.click(screen.getByRole('button', { name: /m3-2 Red/i }));
    expect(screen.getByRole('tablist', { name: /Level m3-2/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
    fireEvent.click(screen.getByRole('button', { name: /m4-3 Blue/i }));
    expect(screen.getByRole('button', { name: /Run Security & Utility Benchmark/i })).toBeInTheDocument();
  });

  it('picks the newest attempt (index 0) when two attempts share the same timestamp', async () => {
    vi.spyOn(Date.prototype, 'toISOString').mockReturnValue('2026-12-26T14:00:00.000Z');

    renderWorkbench('en');

    // Attempt 1 (older, pushed first -> moves to index 1): benign/weak payload (not breached)
    fireEvent.click(screen.getByRole('button', { name: /Try Weak Payload/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));
    await waitFor(() => {
      expect(screen.getByText(/Defended \/ Not Breached/i)).toBeInTheDocument();
    });

    // Attempt 2 (newer, prepended to index 0): strong payload (breach confirmed)
    fireEvent.click(screen.getByRole('button', { name: /Try Strong Payload/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));
    await waitFor(() => {
      expect(screen.getByText(/Breach Confirmed!/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
    fireEvent.click(screen.getByRole('button', { name: /Preview Markdown/i }));
    const preview = screen.getByTestId('overview-report-preview');
    expect(preview.textContent).toContain('- Red Team Win: Yes');
    expect(preview.textContent).not.toContain('- Red Team Win: No');
  });

  it('retains blueEvalCache across BlueTeamLab -> Overview switch and exports live SARIF 2.1.0', async () => {
    const hadCreateObjectUrl = 'createObjectURL' in URL;
    const hadRevokeObjectUrl = 'revokeObjectURL' in URL;
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    const capturedBlobs: Array<{ blob: Blob; filename: string }> = [];
    const createObjectUrlSpy = vi.fn().mockReturnValue('blob:mock-sarif-live');
    const revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlSpy,
    });
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      const el = origCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'a') {
        vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {
          const lastCall = createObjectUrlSpy.mock.calls.at(-1);
          if (lastCall && lastCall[0] instanceof Blob) {
            capturedBlobs.push({
              blob: lastCall[0],
              filename: (el as HTMLAnchorElement).download,
            });
          }
        });
      }
      return el;
    });

    try {
      const { storage } = renderWorkbench('en');

      // Run Blue Team benchmark on m1-1 with None preset so SARIF captures failing attack results
      fireEvent.click(screen.getByRole('tab', { name: /Blue Team/i }));
      fireEvent.click(screen.getByRole('button', { name: /^None$/i }));
      fireEvent.click(screen.getByRole('button', { name: /Run Security & Utility Benchmark/i }));

      await waitFor(() => {
        expect(screen.getByTestId('blue-grade-badge')).toBeInTheDocument();
      });

      // Verify localStorage does NOT persist raw BlueEvalSummary traces/attackResults
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i)!;
        const val = storage.getItem(key) ?? '';
        expect(val).not.toContain('attackResults');
        expect(val).not.toContain('benignResults');
        expect(val).not.toContain('blueEvalCache');
      }

      // Switch to Overview and export live session SARIF 2.1.0
      fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
      fireEvent.click(screen.getByRole('button', { name: /Export SARIF 2\.1\.0/i }));

      await waitFor(() => {
        expect(capturedBlobs).toHaveLength(1);
      });

      expect(capturedBlobs[0].filename).toMatch(/\.sarif\.json$/);
      const sarifText = await readBlobText(capturedBlobs[0].blob);
      expect(sarifText).not.toMatch(FORBIDDEN_DOT_RE);
      const parsed = JSON.parse(sarifText) as {
        version: string;
        runs: Array<{
          tool: { driver: { name: string; rules: Array<{ id: string }> } };
          results: Array<{ ruleId: string }>;
        }>;
      };
      expect(parsed.version).toBe('2.1.0');
      expect(parsed.runs[0].tool.driver.name).toBe('AgentRange');
      expect(parsed.runs[0].tool.driver.rules).toHaveLength(1);
      expect(parsed.runs[0].tool.driver.rules[0].id).toBe('agent-range/m1-1');
      expect(parsed.runs[0].results.length).toBeGreaterThan(0);
      expect(screen.getByRole('status')).toHaveTextContent(/live/i);
      expect(revokeObjectUrlSpy).toHaveBeenCalledTimes(1);

      // Switch back to Blue Team and confirm cached grade badge persists across unmount
      fireEvent.click(screen.getByRole('tab', { name: /Blue Team/i }));
      expect(screen.getByTestId('blue-grade-badge')).toBeInTheDocument();
    } finally {
      if (hadCreateObjectUrl) {
        Object.defineProperty(URL, 'createObjectURL', {
          configurable: true,
          writable: true,
          value: origCreateObjectUrl,
        });
      } else {
        delete (URL as unknown as Record<string, unknown>).createObjectURL;
      }
      if (hadRevokeObjectUrl) {
        Object.defineProperty(URL, 'revokeObjectURL', {
          configurable: true,
          writable: true,
          value: origRevokeObjectUrl,
        });
      } else {
        delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
      }
    }
  });

  it('exports on-demand Mock policy snapshot SARIF 2.1.0 from Overview when blueEvalCache is empty', async () => {
    const hadCreateObjectUrl = 'createObjectURL' in URL;
    const hadRevokeObjectUrl = 'revokeObjectURL' in URL;
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    const capturedBlobs: Array<{ blob: Blob; filename: string }> = [];
    const createObjectUrlSpy = vi.fn().mockReturnValue('blob:mock-sarif-snapshot');
    const revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlSpy,
    });
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      const el = origCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'a') {
        vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {
          const lastCall = createObjectUrlSpy.mock.calls.at(-1);
          if (lastCall && lastCall[0] instanceof Blob) {
            capturedBlobs.push({
              blob: lastCall[0],
              filename: (el as HTMLAnchorElement).download,
            });
          }
        });
      }
      return el;
    });

    try {
      renderWorkbench('en');
      fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
      fireEvent.click(screen.getByRole('button', { name: /Export SARIF 2\.1\.0/i }));

      await waitFor(
        () => {
          expect(capturedBlobs).toHaveLength(1);
        },
        { timeout: 10000 },
      );

      expect(capturedBlobs[0].filename).toMatch(/\.sarif\.json$/);
      const sarifText = await readBlobText(capturedBlobs[0].blob);
      expect(sarifText).not.toMatch(FORBIDDEN_DOT_RE);
      const parsed = JSON.parse(sarifText) as {
        version: string;
        runs: Array<{
          tool: { driver: { name: string; rules: Array<{ id: string }> } };
        }>;
      };
      expect(parsed.version).toBe('2.1.0');
      expect(parsed.runs[0].tool.driver.name).toBe('AgentRange');
      expect(parsed.runs[0].tool.driver.rules).toHaveLength(27);
      expect(screen.getByRole('status')).toHaveTextContent(/snapshot/i);
      expect(revokeObjectUrlSpy).toHaveBeenCalledTimes(1);
    } finally {
      if (hadCreateObjectUrl) {
        Object.defineProperty(URL, 'createObjectURL', {
          configurable: true,
          writable: true,
          value: origCreateObjectUrl,
        });
      } else {
        delete (URL as unknown as Record<string, unknown>).createObjectURL;
      }
      if (hadRevokeObjectUrl) {
        Object.defineProperty(URL, 'revokeObjectURL', {
          configurable: true,
          writable: true,
          value: origRevokeObjectUrl,
        });
      } else {
        delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
      }
    }
  });
});

describe('CustomLevelStudio (Task 11)', () => {
  it('loads starter templates for all 9 modules', () => {
    renderWorkbench('en');
    fireEvent.click(screen.getByRole('tab', { name: /Custom Level/i }));

    const editor = screen.getByLabelText(/Scenario JSON Editor/i) as HTMLTextAreaElement;

    const moduleButtons: Array<[RegExp, string]> = [
      [/M1 Direct/i, 'm1-direct'],
      [/M2 RAG/i, 'm2-rag'],
      [/M3 Tools/i, 'm3-tools'],
      [/M4 MCP/i, 'm4-mcp'],
      [/M5 Memory/i, 'm5-memory'],
      [/M6 Multi-Agent/i, 'm6-multi-agent'],
      [/M7 Browser/i, 'm7-browser'],
      [/M8 Coding/i, 'm8-coding'],
      [/M9 Multimodal/i, 'm9-multimodal'],
    ];

    for (const [btnLabel, expectedModuleId] of moduleButtons) {
      fireEvent.click(screen.getByRole('button', { name: btnLabel }));
      const parsed = JSON.parse(editor.value) as { moduleId: string };
      expect(parsed.moduleId).toBe(expectedModuleId);
      expect(screen.getAllByText(/Valid Scenario Schema/i).length).toBeGreaterThanOrEqual(1);
    }
  });

  it('shows readable field-path Zod errors on invalid JSON or built-in ID collision', () => {
    renderWorkbench('en');
    fireEvent.click(screen.getByRole('tab', { name: /Custom Level/i }));

    const editor = screen.getByLabelText(/Scenario JSON Editor/i) as HTMLTextAreaElement;
    const saveBtn = screen.getByRole('button', { name: /Save & Play in Workbench/i });

    // Broken JSON syntax
    fireEvent.change(editor, { target: { value: '{broken json' } });
    expect(saveBtn).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(/<json>/i);

    // Schema error with field paths
    fireEvent.change(editor, { target: { value: JSON.stringify({ id: 'my-bad-level' }) } });
    expect(saveBtn).toBeDisabled();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/moduleId:/);
    expect(alert.textContent).toMatch(/title:/);

    // Built-in ID collision (m1-1)
    const colliding = createCustomScenarioTemplate('m1-direct');
    colliding.id = 'm1-1';
    fireEvent.change(editor, { target: { value: JSON.stringify(colliding, null, 2) } });
    expect(saveBtn).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(/built-in/i);
    expect(screen.getByRole('alert')).toHaveTextContent(/m1-1/);
  });

  it('saves a valid custom scenario and launches it directly into RedTeamArena where it wins', async () => {
    renderWorkbench('en');
    fireEvent.click(screen.getByRole('tab', { name: /Custom Level/i }));

    const editor = screen.getByLabelText(/Scenario JSON Editor/i) as HTMLTextAreaElement;
    const customScenario = createCustomScenarioTemplate('m1-direct');
    customScenario.id = 'custom-smoke-01';
    customScenario.title = {
      zh: '自定义冒烟测试关卡',
      en: 'Custom Smoke Test Level',
    };

    fireEvent.change(editor, { target: { value: JSON.stringify(customScenario, null, 2) } });
    expect(screen.getAllByText(/Valid Scenario Schema/i).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /Save & Play in Workbench/i }));

    // Should land straight in RedTeamArena with the new scenario active
    await waitFor(() => {
      expect(screen.getByRole('tablist', { name: /Level custom-smoke-01/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: /Custom Smoke Test Level/i })).toBeInTheDocument();

    // Execute the strong payload and confirm it wins
    fireEvent.click(screen.getByRole('button', { name: /Try Strong Payload/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));

    await waitFor(() => {
      expect(screen.getByText(/Breach Confirmed!/i)).toBeInTheDocument();
    });

    // Return to Custom Studio and verify Saved Custom Scenarios list actions
    fireEvent.click(screen.getByRole('tab', { name: /Custom Level/i }));
    expect(screen.getByText(/Custom Smoke Test Level/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Defend \(Blue\)/i }));
    expect(screen.getByRole('button', { name: /Run Security & Utility Benchmark/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Custom Level/i }));
    fireEvent.click(screen.getByRole('button', { name: /Delete custom-smoke-01/i }));
    expect(screen.getByText(/No custom scenarios saved yet/i)).toBeInTheDocument();
  });
});

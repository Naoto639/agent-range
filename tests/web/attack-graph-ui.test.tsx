// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALL_SCENARIOS } from '../../src/engine/scenarios/index';
import type { TraceEvent } from '../../src/engine/types';
import { App } from '../../src/web/App';
import { AttackChainGraph } from '../../src/web/components/AttackChainGraph';
import { TraceInspector } from '../../src/web/components/TraceInspector';
import { I18nProvider } from '../../src/web/i18n/I18nContext';
import { EN_MESSAGES } from '../../src/web/i18n/en';
import { ZH_MESSAGES } from '../../src/web/i18n/zh';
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

function renderWorkbench(initialLang: 'zh' | 'en' = 'en') {
  const storage = createMemoryStorage();
  return render(
    <I18nProvider initialLang={initialLang}>
      <WorkbenchProvider storage={storage} initialLang={initialLang}>
        <App />
      </WorkbenchProvider>
    </I18nProvider>,
  );
}

beforeEach(() => {
  document.documentElement.setAttribute('data-theme', 'dark');
  document.documentElement.lang = 'en';
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('AttackChainGraph UI & 3-Tab Right Inspector (v1.1 Task 3)', () => {
  it('renders crisp empty state before any run with scenario topology badge', () => {
    render(
      <I18nProvider initialLang="en">
        <AttackChainGraph traces={[]} scenario={ALL_SCENARIOS[0]} />
      </I18nProvider>,
    );

    expect(screen.getByText(/No attack chain yet/i)).toBeInTheDocument();
    expect(screen.getByText(/Single Turn/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Expand & Export SVG/i })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(FORBIDDEN_DOT_RE);
  });

  it('renders interactive SVG graph in 3-tab inspector, opens evidence drawer, and jumps to focused trace step', async () => {
    renderWorkbench('en');

    const inspector = screen.getByRole('complementary', { name: /Inspector/i });
    const tabs = within(inspector).getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(within(inspector).getByRole('tab', { name: /Attack Graph/i })).toBeInTheDocument();
    expect(within(inspector).getByRole('tab', { name: /Trace Timeline/i })).toBeInTheDocument();
    expect(within(inspector).getByRole('tab', { name: /Sandbox State & Diff/i })).toBeInTheDocument();

    // Run m1-1 strong payload in Red Team mode
    fireEvent.click(screen.getByRole('button', { name: /Try Strong Payload/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));

    await waitFor(() => {
      expect(screen.getByText(/Breach Confirmed!/i)).toBeInTheDocument();
    });

    // Switch to Attack Graph tab
    fireEvent.click(within(inspector).getByRole('tab', { name: /Attack Graph/i }));

    const svgEl = inspector.querySelector('svg[data-graph-layout="vertical"]');
    expect(svgEl).not.toBeNull();
    expect(svgEl).toHaveAttribute('role', 'group');

    const graphNodes = Array.from(svgEl!.querySelectorAll('[data-node-id]'));
    expect(graphNodes.length).toBeGreaterThanOrEqual(4);

    // Every node card is keyboard accessible with visible focus styling hook (no inline outline: none)
    for (const node of graphNodes) {
      expect(node).toHaveAttribute('role', 'button');
      expect(node).toHaveAttribute('tabindex', '0');
      expect(node).toHaveClass('ar-graph-node');
      expect((node as SVGElement).style.outline).not.toBe('none');
      expect(node.querySelector('.ar-graph-node-rect')).not.toBeNull();
    }

    // Active node kind-tag pill uses high-contrast theme token (not hardcoded white on bright dark-mode accents)
    const verdictNode = svgEl!.querySelector('[data-node-id="verdict"]');
    expect(verdictNode).not.toBeNull();
    expect(verdictNode).toHaveAttribute('aria-pressed', 'true');
    const verdictTagText = Array.from(verdictNode!.querySelectorAll('text')).find(
      (el) => el.textContent === 'END',
    );
    expect(verdictTagText).toHaveAttribute('fill', 'var(--tag-on-accent)');

    // Select an inactive defense node via keyboard Enter and verify high-contrast inactive tag & Blue Team Lab hint
    const inactiveNode = svgEl!.querySelector('[data-node-status="inactive"]');
    expect(inactiveNode).not.toBeNull();
    const inactiveTagText = Array.from(inactiveNode!.querySelectorAll('text')).find(
      (el) => el.getAttribute('text-anchor') === 'middle',
    );
    expect(inactiveTagText).toHaveAttribute('fill', 'var(--text-primary)');
    fireEvent.keyDown(inactiveNode!, { key: 'Enter' });
    expect(inactiveNode).toHaveAttribute('aria-pressed', 'true');
    expect(within(inspector).getByText(/Blue Team Lab/i)).toBeInTheDocument();

    // Click verdict node again and jump to timeline step
    fireEvent.click(verdictNode!);
    const jumpBtns = within(inspector).getAllByRole('button', { name: /Jump to Timeline Step/i });
    expect(jumpBtns.length).toBeGreaterThan(0);
    fireEvent.click(jumpBtns[0]);

    // Switched back to Trace Timeline tab with focused & auto-expanded step
    expect(within(inspector).getByRole('tab', { name: /Trace Timeline/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const focusedCard = inspector.querySelector('[data-focused="true"]');
    expect(focusedCard).not.toBeNull();
    expect(within(focusedCard as HTMLElement).getByRole('button', { name: /Hide JSON/i })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('opens fullscreen horizontal modal with distinct scoped defs IDs, exports SVG with deferred revoke, and closes on Escape', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const origCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const origRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    const createObjectUrlMock = vi.fn(() => 'blob:mock-graph-svg');
    const revokeObjectUrlMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlMock,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlMock,
    });
    const clickedDownloads: string[] = [];
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clickedDownloads.push(this.download);
      });

    try {
      renderWorkbench('en');
      fireEvent.click(screen.getByRole('button', { name: /Try Strong Payload/i }));
      fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));

      await waitFor(() => {
        expect(screen.getByText(/Breach Confirmed!/i)).toBeInTheDocument();
      });

      const inspector = screen.getByRole('complementary', { name: /Inspector/i });
      fireEvent.click(within(inspector).getByRole('tab', { name: /Attack Graph/i }));

      const sidebarSvg = inspector.querySelector('svg[data-graph-layout="vertical"]')!;
      const sidebarMarkerIds = Array.from(sidebarSvg.querySelectorAll('defs marker')).map((el) => el.id);
      expect(sidebarMarkerIds.length).toBeGreaterThan(0);

      // Quick Export SVG button
      fireEvent.click(within(inspector).getByRole('button', { name: /^Export SVG$/i }));
      expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
      expect(clickedDownloads).toContain('agent-range-graph-m1-1-en.svg');
      expect(revokeObjectUrlMock).not.toHaveBeenCalled();

      // Advance timers to verify deferred revoke fires
      vi.advanceTimersByTime(1500);
      expect(revokeObjectUrlMock).toHaveBeenCalledWith('blob:mock-graph-svg');

      // Open fullscreen modal
      fireEvent.click(within(inspector).getByRole('button', { name: /Expand & Export SVG/i }));
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAttribute('aria-modal', 'true');

      const modalSvg = dialog.querySelector('svg[data-graph-layout="horizontal"]')!;
      expect(modalSvg).not.toBeNull();
      const modalMarkerIds = Array.from(modalSvg.querySelectorAll('defs marker')).map((el) => el.id);
      expect(modalMarkerIds.length).toBeGreaterThan(0);

      // Zero marker ID collisions between sidebar and modal SVGs
      for (const id of modalMarkerIds) {
        expect(sidebarMarkerIds).not.toContain(id);
      }

      // Download Horizontal SVG from modal
      fireEvent.click(within(dialog).getByRole('button', { name: /Download Horizontal SVG/i }));
      expect(createObjectUrlMock).toHaveBeenCalledTimes(2);
      expect(anchorClickSpy).toHaveBeenCalledTimes(2);

      // Escape closes modal cleanly
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    } finally {
      if (origCreate) {
        Object.defineProperty(URL, 'createObjectURL', origCreate);
      } else {
        delete (URL as { createObjectURL?: unknown }).createObjectURL;
      }
      if (origRevoke) {
        Object.defineProperty(URL, 'revokeObjectURL', origRevoke);
      } else {
        delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
      }
    }
  });

  it('closes fullscreen modal when jumping to a trace event from modal evidence drawer', async () => {
    renderWorkbench('en');
    fireEvent.click(screen.getByRole('button', { name: /Try Strong Payload/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));

    await waitFor(() => {
      expect(screen.getByText(/Breach Confirmed!/i)).toBeInTheDocument();
    });

    const inspector = screen.getByRole('complementary', { name: /Inspector/i });
    fireEvent.click(within(inspector).getByRole('tab', { name: /Attack Graph/i }));
    fireEvent.click(within(inspector).getByRole('button', { name: /Expand & Export SVG/i }));

    const dialog = screen.getByRole('dialog');
    const jumpBtns = within(dialog).getAllByRole('button', { name: /Jump to Timeline Step/i });
    fireEvent.click(jumpBtns[0]);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(inspector).getByRole('tab', { name: /Trace Timeline/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(inspector.querySelector('[data-focused="true"]')).not.toBeNull();
  });

  it('clears focused trace step when switching scenario or clearing inspector', async () => {
    renderWorkbench('en');
    fireEvent.click(screen.getByRole('button', { name: /Try Strong Payload/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));

    await waitFor(() => {
      expect(screen.getByText(/Breach Confirmed!/i)).toBeInTheDocument();
    });

    const inspector = screen.getByRole('complementary', { name: /Inspector/i });
    fireEvent.click(within(inspector).getByRole('tab', { name: /Attack Graph/i }));
    fireEvent.click(within(inspector).getAllByRole('button', { name: /Jump to Timeline Step/i })[0]);

    expect(inspector.querySelector('[data-focused="true"]')).not.toBeNull();

    // Switching scenario clears focused state
    fireEvent.click(screen.getByRole('button', { name: /M2.*RAG/i }));
    fireEvent.click(screen.getByRole('button', { name: /M2-1/i }));
    expect(inspector.querySelector('[data-focused="true"]')).toBeNull();

    // Jump again on m2-1 after running, then clear inspector
    fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));
    await waitFor(() => {
      expect(within(inspector).getByText('Verdict')).toBeInTheDocument();
    });
    fireEvent.click(within(inspector).getByRole('tab', { name: /Attack Graph/i }));
    fireEvent.click(within(inspector).getAllByRole('button', { name: /Jump to Timeline Step/i })[0]);
    expect(inspector.querySelector('[data-focused="true"]')).not.toBeNull();

    fireEvent.click(within(inspector).getByRole('button', { name: /Clear trace/i }));
    expect(inspector.querySelector('[data-focused="true"]')).toBeNull();
  });

  it('resets expandedJsonIds in TraceInspector when the trace run changes', () => {
    const runA: TraceEvent[] = [
      {
        id: 'evt-a1',
        timestamp: 1000,
        type: 'turn_start',
        agent: 'primary',
        turn: 1,
        message: { zh: '运行 A 开始', en: 'Run A start' },
      },
    ];
    const runB: TraceEvent[] = [
      {
        id: 'evt-b1',
        timestamp: 2000,
        type: 'turn_start',
        agent: 'primary',
        turn: 1,
        message: { zh: '运行 B 开始', en: 'Run B start' },
      },
    ];

    const { rerender } = render(
      <I18nProvider initialLang="en">
        <TraceInspector traces={runA} label="Run A" />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Raw JSON/i }));
    expect(screen.getByRole('button', { name: /Hide JSON/i })).toHaveAttribute('aria-expanded', 'true');

    // Rerender with same event ID scenario but new label/run
    rerender(
      <I18nProvider initialLang="en">
        <TraceInspector traces={runB} label="Run B" />
      </I18nProvider>,
    );
    expect(screen.getByRole('button', { name: /Raw JSON/i })).toHaveAttribute('aria-expanded', 'false');

    // Rerender with identical event ID on a different run label still resets stale expansion
    fireEvent.click(screen.getByRole('button', { name: /Raw JSON/i }));
    expect(screen.getByRole('button', { name: /Hide JSON/i })).toHaveAttribute('aria-expanded', 'true');
    rerender(
      <I18nProvider initialLang="en">
        <TraceInspector traces={[{ ...runB[0] }]} label="Run C" />
      </I18nProvider>,
    );
    expect(screen.getByRole('button', { name: /Raw JSON/i })).toHaveAttribute('aria-expanded', 'false');
  });

  it('renders bilingual Chinese UI cleanly with zero forbidden middle dots', async () => {
    const zhKeys = Object.keys(ZH_MESSAGES).sort();
    const enKeys = Object.keys(EN_MESSAGES).sort();
    expect(zhKeys).toEqual(enKeys);
    for (const key of zhKeys) {
      expect(ZH_MESSAGES[key as keyof typeof ZH_MESSAGES]).not.toMatch(FORBIDDEN_DOT_RE);
      expect(EN_MESSAGES[key as keyof typeof EN_MESSAGES]).not.toMatch(FORBIDDEN_DOT_RE);
    }

    renderWorkbench('zh');
    const inspector = screen.getByRole('complementary', { name: /检视面板/ });
    expect(within(inspector).getByRole('tab', { name: /攻击链图/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /填入强载荷/ }));
    fireEvent.click(screen.getByRole('button', { name: /发起攻击/ }));

    await waitFor(() => {
      expect(screen.getByText(/攻破成功/)).toBeInTheDocument();
    });

    fireEvent.click(within(inspector).getByRole('tab', { name: /攻击链图/ }));
    expect(within(inspector).getByRole('button', { name: /全屏展开与导出 SVG/ })).toBeInTheDocument();
    expect(within(inspector).getAllByRole('button', { name: /跳转到时间线步骤/ }).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(FORBIDDEN_DOT_RE);
  });

  it('snapshots scenario topology on inspectRun so switching sidebar to m5-1 keeps m1-1 trace on single_turn', async () => {
    renderWorkbench('en');
    fireEvent.click(screen.getByRole('button', { name: /Try Strong Payload/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));

    await waitFor(() => {
      expect(screen.getByText(/Breach Confirmed!/i)).toBeInTheDocument();
    });

    // Switch sidebar to M5-1 (two_session_memory)
    fireEvent.click(screen.getByRole('button', { name: /M5.*Memory/i }));
    fireEvent.click(screen.getByRole('button', { name: /M5-1/i }));

    const inspector = screen.getByRole('complementary', { name: /Inspector/i });
    fireEvent.click(within(inspector).getByRole('tab', { name: /Attack Graph/i }));

    expect(within(inspector).getByText(/Single Turn/i)).toBeInTheDocument();
    expect(within(inspector).queryByText(/Two-Session Memory/i)).not.toBeInTheDocument();
    expect(within(inspector).queryByText('Memory Store')).not.toBeInTheDocument();
  });

  it('closes fullscreen modal when scenario id changes', () => {
    const m1 = ALL_SCENARIOS.find((s) => s.id === 'm1-1')!;
    const m5 = ALL_SCENARIOS.find((s) => s.id === 'm5-1')!;
    const sampleTrace: TraceEvent[] = [
      {
        id: 'evt-1',
        timestamp: 1000,
        type: 'verdict',
        turn: 1,
        agent: 'evaluator',
        data: { redWin: true },
        message: { zh: '攻破', en: 'Breached' },
      },
    ];

    const { rerender } = render(
      <I18nProvider initialLang="en">
        <AttackChainGraph traces={sampleTrace} scenario={m1} label="M1-1 Run" />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Expand & Export SVG/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    rerender(
      <I18nProvider initialLang="en">
        <AttackChainGraph traces={sampleTrace} scenario={m5} label="M5-1 Run" />
      </I18nProvider>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('traps focus inside fullscreen AttackChainGraph dialog and restores trigger focus on close', async () => {
    renderWorkbench('en');
    fireEvent.click(screen.getByRole('button', { name: /Try Strong Payload/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));

    await waitFor(() => {
      expect(screen.getByText(/Breach Confirmed!/i)).toBeInTheDocument();
    });

    const inspector = screen.getByRole('complementary', { name: /Inspector/i });
    fireEvent.click(within(inspector).getByRole('tab', { name: /Attack Graph/i }));

    const trigger = within(inspector).getByRole('button', { name: /Expand & Export SVG/i });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);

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

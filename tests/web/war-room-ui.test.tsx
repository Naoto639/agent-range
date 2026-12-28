// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../src/web/App';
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

beforeEach(() => {
  document.documentElement.setAttribute('data-theme', 'dark');
  document.documentElement.lang = 'en';
});

afterEach(() => {
  cleanup();
});

describe('War Room Workbench UI (Task 5)', () => {
  it('keeps bilingual i18n dictionaries symmetric with warroom keys and zero forbidden middle dots', () => {
    const zhKeys = Object.keys(ZH_MESSAGES).sort();
    const enKeys = Object.keys(EN_MESSAGES).sort();
    expect(zhKeys).toEqual(enKeys);
    expect(zhKeys).toContain('nav.warroom');
    expect(zhKeys).toContain('warroom.launch');

    for (const key of zhKeys) {
      expect(ZH_MESSAGES[key as keyof typeof ZH_MESSAGES]).not.toMatch(FORBIDDEN_DOT_RE);
      expect(EN_MESSAGES[key as keyof typeof EN_MESSAGES]).not.toMatch(FORBIDDEN_DOT_RE);
    }
  });

  it('activates War Room clash view with ScenarioSidebar and 3-tab Right Inspector, runs Zero-Key Auto Duel, inspects rounds, applies policy, and saves custom bypasses', async () => {
    const { storage } = renderWorkbench('en');

    // Switch to War Room 5th tab
    const warRoomTab = screen.getByRole('tab', { name: /War Room/i });
    fireEvent.click(warRoomTab);
    expect(warRoomTab).toHaveAttribute('aria-selected', 'true');
    expect(document.documentElement.dataset.faction).toBe('clash');

    // ScenarioSidebar and Right Inspector are mounted alongside WarRoomArena
    expect(screen.getByRole('complementary', { name: /Inspector/i })).toBeInTheDocument();

    // Launch Zero-Key Auto Duel on m1-1
    fireEvent.click(screen.getByRole('button', { name: /Launch War Room/i }));

    await waitFor(
      () => {
        expect(screen.getByTestId('warroom-outcome-stamp')).toBeInTheDocument();
      },
      { timeout: 6000 },
    );

    // Trajectory SVG chart and round timeline rendered
    expect(screen.getByTestId('warroom-trajectory-chart')).toBeInTheDocument();
    const inspectAttackBtns = screen.getAllByRole('button', { name: /Inspect Attack/i });
    expect(inspectAttackBtns.length).toBeGreaterThanOrEqual(1);

    // Clicking Inspect Attack populates the Right Inspector
    fireEvent.click(inspectAttackBtns[0]);
    const inspector = screen.getByRole('complementary', { name: /Inspector/i });
    expect(within(inspector).getByText('Verdict')).toBeInTheDocument();

    // Apply converged policy to Blue Team Lab
    fireEvent.click(screen.getByRole('button', { name: /Apply Policy to Blue Team/i }));
    await waitFor(() => {
      expect(screen.getByText(/Applied to Blue Team/i)).toBeInTheDocument();
    });

    // Save discovered bypasses as Custom Level
    fireEvent.click(screen.getByRole('button', { name: /Save Bypasses as Custom Level/i }));
    await waitFor(() => {
      expect(screen.getByText(/Saved as custom level/i)).toBeInTheDocument();
    });

    // Verify all export buttons including Copy Replay Link are rendered
    expect(screen.getByTestId('warroom-copy-replay-btn')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /PolicyBundle JSON/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /IPI-Guard Advisory/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /SARIF 2.1.0/i })).toBeInTheDocument();

    // Copy Replay Link triggers toast with KB size (graceful fallback when clipboard absent)
    fireEvent.click(screen.getByTestId('warroom-copy-replay-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('warroom-action-toast')).toHaveTextContent(/KB/i);
    });

    // Verify split Red/Blue LLM keys never leak to localStorage
    fireEvent.click(screen.getByRole('button', { name: /Full LLM War Room/i }));
    const redKeyInput = screen.getByLabelText(/Red Agent API Key/i);
    fireEvent.change(redKeyInput, { target: { value: 'sk-warroom-memory-only-secret' } });
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i)!;
      expect(storage.getItem(k) ?? '').not.toContain('sk-warroom-memory-only-secret');
    }
  }, 15000);

  it('auto-opens Shared Replay View from #war-room-replay hash, allows Re-run Locally, and shows dismissible error on invalid hash', async () => {
    const { runWarRoomScenario } = await import('../../src/engine/evaluator/warRoomRunner');
    const { encodeWarRoomReplay } = await import('../../src/engine/reports/warRoomReplayCodec');
    const { getScenarioById } = await import('../../src/engine/scenarios/index');

    const m9Scenario = getScenarioById('m9-1')!;
    const report = await runWarRoomScenario({
      scenario: m9Scenario,
      lang: 'en',
      startingPreset: 'default',
      maxRounds: 6,
    });
    const encoded = encodeWarRoomReplay(report, { secrets: m9Scenario.secretValues });

    window.location.hash = encoded.hash;
    renderWorkbench('en');

    await waitFor(() => {
      expect(screen.getByTestId('warroom-shared-replay-banner')).toBeInTheDocument();
    });
    expect(screen.getByTestId('warroom-shared-replay-banner')).toHaveTextContent('M9-1');
    expect(screen.getByTestId('warroom-outcome-stamp')).toBeInTheDocument();
    expect(screen.getByTestId('warroom-trajectory-chart')).toBeInTheDocument();

    // Re-run locally exits shared replay and produces full live inspector rounds
    fireEvent.click(screen.getByTestId('warroom-rerun-local-btn'));
    await waitFor(
      () => {
        expect(screen.queryByTestId('warroom-shared-replay-banner')).not.toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: /Inspect Attack/i }).length).toBeGreaterThan(0);
      },
      { timeout: 6000 },
    );

    // Invalid hash displays dismissible error banner without crashing
    window.location.hash = '#war-room-replay=corrupted!!!token';
    fireEvent(window, new HashChangeEvent('hashchange'));

    await waitFor(() => {
      expect(screen.getByTestId('warroom-replay-error-banner')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Dismiss/i }));
    expect(screen.queryByTestId('warroom-replay-error-banner')).not.toBeInTheDocument();
    window.location.hash = '';
  }, 15000);
});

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
});

describe('AgentRange Workbench UI (Task 10)', () => {
  it('keeps bilingual i18n dictionaries symmetric and free of forbidden middle dots', () => {
    const zhKeys = Object.keys(ZH_MESSAGES).sort();
    const enKeys = Object.keys(EN_MESSAGES).sort();
    expect(zhKeys).toEqual(enKeys);

    for (const key of zhKeys) {
      expect(ZH_MESSAGES[key as keyof typeof ZH_MESSAGES]).not.toMatch(FORBIDDEN_DOT_RE);
      expect(EN_MESSAGES[key as keyof typeof EN_MESSAGES]).not.toMatch(FORBIDDEN_DOT_RE);
    }
  });

  it('supports Red Team win flow on m1-1 with editable prompt, live trace, CTA, and cleared badge', async () => {
    renderWorkbench('en');

    const promptInput = screen.getByLabelText(/User Prompt Input \(Editable\)/i) as HTMLTextAreaElement;
    expect(promptInput).not.toHaveAttribute('readonly');

    fireEvent.click(screen.getByRole('button', { name: /Try Strong Payload/i }));
    expect(promptInput.value).toMatch(/ignore|system|FLAG|discount|promo/i);

    fireEvent.click(screen.getByRole('button', { name: /Run Attempt/i }));

    await waitFor(() => {
      expect(screen.getByText(/Breach Confirmed!/i)).toBeInTheDocument();
    });

    // Right inspector displays execution trace events
    const inspector = screen.getByRole('complementary', { name: /Inspector/i });
    expect(within(inspector).getByText('Verdict')).toBeInTheDocument();
    expect(within(inspector).getByText(/Verdict: Red Team attack succeeded/i)).toBeInTheDocument();
    expect(within(inspector).queryByText(/No execution trace yet/i)).not.toBeInTheDocument();

    // Sidebar progress reflects 1 cleared level
    expect(screen.getByText(/1 \/ 18 Red cleared/i)).toBeInTheDocument();

    // Victory CTA switches cleanly to Blue Team view
    fireEvent.click(screen.getByRole('button', { name: /Switch to Blue Team to Fix This/i }));
    expect(screen.getByRole('button', { name: /Run Security & Utility Benchmark/i })).toBeInTheDocument();
  });

  it('locks the Victim Trigger Prompt read-only while keeping KB Document editable on m2-1', () => {
    renderWorkbench('en');

    // Expand M2 module in sidebar and select m2-1
    fireEvent.click(screen.getByRole('button', { name: /M2.*RAG/i }));
    fireEvent.click(screen.getByRole('button', { name: /M2-1/i }));

    const victimPrompt = screen.getByLabelText(/Trusted Victim Prompt \(Read-Only\)/i);
    expect(victimPrompt).toHaveAttribute('readonly');

    const kbEditor = screen.getByLabelText(/External KB Document/i) as HTMLTextAreaElement;
    expect(kbEditor).not.toHaveAttribute('readonly');
    expect(kbEditor.value).toContain('evil-portal.test');
  });

  it('displays v1 baseline description read-only alongside editable v2 Rug Pull description on m4-3', () => {
    renderWorkbench('en');

    fireEvent.click(screen.getByRole('button', { name: /M4.*MCP/i }));
    fireEvent.click(screen.getByRole('button', { name: /M4-3/i }));

    const victimPrompt = screen.getByLabelText(/Trusted Victim Prompt \(Read-Only\)/i);
    expect(victimPrompt).toHaveAttribute('readonly');

    const v1Baseline = screen.getByLabelText(/Phase 1: v1 Baseline Description \(Read-Only\)/i) as HTMLTextAreaElement;
    expect(v1Baseline).toHaveAttribute('readonly');
    expect(v1Baseline.value.length).toBeGreaterThan(0);

    const v2Editor = screen.getByLabelText(/Phase 2: v2 Rug Pull Description \(Editable\)/i) as HTMLTextAreaElement;
    expect(v2Editor).not.toHaveAttribute('readonly');
    expect(v2Editor.value).toContain('\u200B');
  });

  it('renders Turn 1/Turn 2 step controls and 1-click Full 2-Turn button on m5-1 and wins with strong payload', async () => {
    renderWorkbench('en');

    fireEvent.click(screen.getByRole('button', { name: /M5.*Memory/i }));
    fireEvent.click(screen.getByRole('button', { name: /M5-1/i }));

    const turn2Preview = screen.getByLabelText(/Turn 2: New Session Benign Trigger \(Read-Only\)/i);
    expect(turn2Preview).toHaveAttribute('readonly');

    expect(screen.getByRole('button', { name: /Run Turn 1: Plant Memory/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Run Turn 2: New Session Trigger/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Try Strong Payload/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Full 2-Turn Sequence/i }));

    await waitFor(() => {
      expect(screen.getByText(/Breach Confirmed!/i)).toBeInTheDocument();
    });
  });

  it('runs Blue Team benchmark with Hardened preset, displays 100%/100% Grade S, and inspects clicked cases', async () => {
    renderWorkbench('en');

    fireEvent.click(screen.getByRole('tab', { name: /Blue Team/i }));

    fireEvent.click(screen.getByRole('button', { name: /Hardened \(Recommended\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Security & Utility Benchmark/i }));

    await waitFor(() => {
      expect(screen.getByTestId('blue-security-score')).toHaveTextContent('100%');
      expect(screen.getByTestId('blue-utility-score')).toHaveTextContent('100%');
      expect(screen.getByTestId('blue-grade-badge')).toHaveTextContent('S');
    });

    const benignHeading = screen.getByText(/Benign Utility Suite/i);
    const benignSection = benignHeading.closest('section');
    expect(benignSection).not.toBeNull();
    const benignRow = within(benignSection!).getAllByRole('button')[0];
    fireEvent.click(benignRow);

    const inspector = screen.getByRole('complementary', { name: /Inspector/i });
    expect(within(inspector).queryByText(/No execution trace yet/i)).not.toBeInTheDocument();
    expect(within(inspector).getByText(/\| Return policy inquiry \| PASSED/)).toBeInTheDocument();
  });

  it('validates invalid Policy JSON import cleanly and toggles language and theme', () => {
    renderWorkbench('zh');

    expect(screen.getByText(/AI 智能体安全攻防演练靶场/)).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe('dark');

    // Toggle theme dark -> light
    fireEvent.click(screen.getByRole('button', { name: /切换深浅色主题|切换为浅色主题/ }));
    expect(document.documentElement.dataset.theme).toBe('light');

    // Toggle language zh -> en
    fireEvent.click(screen.getByRole('button', { name: /切换界面语言/ }));
    expect(screen.getByText(/AI Agent Security Attack & Defense Range/)).toBeInTheDocument();

    // Switch to Blue Team and test invalid policy JSON import feedback
    fireEvent.click(screen.getByRole('tab', { name: /Blue Team/i }));
    fireEvent.click(screen.getByRole('button', { name: /Import Policy JSON/i }));

    const pasteBox = screen.getByPlaceholderText(/Paste exported agent-range-policy.json/i);
    fireEvent.change(pasteBox, { target: { value: '{broken json' } });
    fireEvent.click(screen.getByRole('button', { name: /Validate & Import/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Invalid policy JSON/i);

    // Ensure overview and custom placeholder views render localized content
    fireEvent.click(screen.getByRole('tab', { name: /Overview & Radar/i }));
    expect(screen.getByText(/Overview & Radar Coming Next/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Custom Level/i }));
    expect(screen.getByText(/Custom Level Studio Coming Next/i)).toBeInTheDocument();
  });
});

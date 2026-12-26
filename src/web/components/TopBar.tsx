import React from 'react';
import {
  BarChart3,
  Cpu,
  Globe,
  Menu,
  Moon,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  Swords,
  Wrench,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { I18nKey } from '../i18n/zh';
import type { WorkbenchView } from '../state/storage';
import { useWorkbenchStore } from '../state/useWorkbenchStore';

interface NavTabDef {
  id: WorkbenchView;
  labelKey: I18nKey;
  icon: React.ComponentType<{ className?: string }>;
  activeStyle: React.CSSProperties;
}

const NAV_TABS: NavTabDef[] = [
  {
    id: 'red',
    labelKey: 'nav.red',
    icon: Swords,
    activeStyle: {
      backgroundColor: 'var(--accent-red-soft)',
      borderColor: 'var(--accent-red-border)',
      color: 'var(--accent-red)',
    },
  },
  {
    id: 'blue',
    labelKey: 'nav.blue',
    icon: ShieldCheck,
    activeStyle: {
      backgroundColor: 'var(--accent-blue-soft)',
      borderColor: 'var(--accent-blue-border)',
      color: 'var(--accent-blue)',
    },
  },
  {
    id: 'overview',
    labelKey: 'nav.overview',
    icon: BarChart3,
    activeStyle: {
      backgroundColor: 'var(--accent-emerald-soft)',
      borderColor: 'var(--accent-emerald-border)',
      color: 'var(--accent-emerald)',
    },
  },
  {
    id: 'custom',
    labelKey: 'nav.custom',
    icon: Wrench,
    activeStyle: {
      backgroundColor: 'var(--accent-amber-soft)',
      borderColor: 'var(--accent-amber-border)',
      color: 'var(--accent-amber)',
    },
  },
];

export function TopBar(): React.ReactElement {
  const { lang, setLang, t } = useI18n();
  const {
    activeView,
    setActiveView,
    theme,
    toggleTheme,
    runtimeMode,
    llmConfig,
    setLlmModalOpen,
    sidebarOpen,
    setSidebarOpen,
    persistLang,
  } = useWorkbenchStore();

  const handleToggleLang = () => {
    const next = lang === 'zh' ? 'en' : 'zh';
    setLang(next);
    persistLang(next);
  };

  return (
    <header
      className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-label={sidebarOpen ? t('nav.closeMenu') : t('nav.openMenu')}
          aria-expanded={sidebarOpen}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors lg:hidden"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>

        <div className="flex shrink-0 items-center gap-2">
          <div
            className="flex h-8 w-8 items-center justify-center rounded-lg border"
            style={{
              background:
                'linear-gradient(135deg, var(--accent-red-soft), var(--accent-blue-soft))',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Shield className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <div
              className="text-sm font-bold tracking-tight"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('app.name')}
            </div>
            <div
              className="hidden text-[11px] xl:block"
              style={{ color: 'var(--text-muted)' }}
            >
              {t('app.subtitle')}
            </div>
          </div>
        </div>
      </div>

      <nav
        aria-label={t('nav.primaryTabs')}
        role="tablist"
        className="flex min-w-0 items-center gap-1 overflow-x-auto py-1"
      >
        {NAV_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveView(tab.id)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3"
              style={
                active
                  ? tab.activeStyle
                  : {
                      backgroundColor: 'transparent',
                      borderColor: 'transparent',
                      color: 'var(--text-secondary)',
                    }
              }
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="whitespace-nowrap">{t(tab.labelKey)}</span>
            </button>
          );
        })}
      </nav>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setLlmModalOpen(true)}
          aria-label={t('runtime.configure')}
          title={runtimeMode === 'mock' ? t('runtime.tooltipMock') : t('runtime.tooltipLlm')}
          className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-semibold transition-colors"
          style={
            runtimeMode === 'mock'
              ? {
                  backgroundColor: 'var(--accent-emerald-soft)',
                  borderColor: 'var(--accent-emerald-border)',
                  color: 'var(--accent-emerald)',
                }
              : {
                  backgroundColor: 'var(--accent-amber-soft)',
                  borderColor: 'var(--accent-amber-border)',
                  color: 'var(--accent-amber)',
                }
          }
        >
          {runtimeMode === 'mock' ? (
            <Cpu className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="hidden whitespace-nowrap sm:inline">
            {runtimeMode === 'mock' ? t('runtime.mock') : t('runtime.llm')}
          </span>
          {runtimeMode === 'llm' && llmConfig.model ? (
            <span className="font-mono-code hidden max-w-[110px] truncate text-[10px] opacity-85 xl:inline">
              {llmConfig.model}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={handleToggleLang}
          aria-label={t('lang.toggle')}
          className="inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <Globe className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <span className="whitespace-nowrap">
            {lang === 'zh' ? t('lang.zh') : t('lang.en')} / {lang === 'zh' ? t('lang.en') : t('lang.zh')}
          </span>
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
          title={theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>
    </header>
  );
}

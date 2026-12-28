import React from 'react';
import {
  BarChart3,
  Cpu,
  Flame,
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
      backgroundColor: '#c40010',
      color: '#ffffff',
    },
  },
  {
    id: 'blue',
    labelKey: 'nav.blue',
    icon: ShieldCheck,
    activeStyle: {
      backgroundColor: '#004ed6',
      color: '#ffffff',
    },
  },
  {
    id: 'warroom',
    labelKey: 'nav.warroom',
    icon: Flame,
    activeStyle: {
      backgroundColor: '#ffe600',
      color: '#08080a',
    },
  },
  {
    id: 'overview',
    labelKey: 'nav.overview',
    icon: BarChart3,
    activeStyle: {
      backgroundColor: 'var(--pk-cutout-bg)',
      color: 'var(--pk-cutout-ink)',
    },
  },
  {
    id: 'custom',
    labelKey: 'nav.custom',
    icon: Wrench,
    activeStyle: {
      backgroundColor: 'var(--pk-cutout-bg)',
      color: 'var(--pk-cutout-ink)',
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

  const isBlueFaction = activeView === 'blue';

  return (
    <header
      className="ke-topbar sticky top-0 z-30 flex h-[58px] shrink-0 items-center justify-between gap-2 px-3 sm:px-4"
    >
      <div className="flex min-w-max shrink-0 items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-label={sidebarOpen ? t('nav.closeMenu') : t('nav.openMenu')}
          aria-expanded={sidebarOpen}
          className="pk-btn pk-hard-shadow-sm inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border-[1.5px] lg:hidden"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>

        <div className="flex shrink-0 items-center gap-2.5">
          <div
            className={`pk-hard-shadow-sm flex h-8 w-9 items-center justify-center border-[1.5px] ${
              isBlueFaction ? 'rounded-[4px]' : 'pk-ribbon'
            }`}
            style={{
              backgroundColor: 'var(--pk-faction-strong)',
              borderColor: isBlueFaction ? 'var(--ke-secondary-accent)' : 'var(--border-strong)',
              color: '#ffffff',
            }}
          >
            <span className={`${isBlueFaction ? '' : 'pk-unskew '}inline-flex items-center justify-center`}>
              <Shield className="h-4 w-4 stroke-[2.5]" />
            </span>
          </div>
          <div className="leading-none">
            <div
              aria-label={t('app.name')}
              className={`pk-display inline-flex items-baseline whitespace-nowrap text-[20px] leading-none ${
                isBlueFaction ? 'not-italic tracking-[0.09em]' : 'italic tracking-[0.06em]'
              }`}
            >
              <span style={{ color: 'var(--text-primary)' }}>AGENT</span>
              <span
                aria-hidden="true"
                className="mx-1 not-italic text-[15px] font-black"
                style={{ color: 'var(--pk-faction-text)' }}
              >
                //
              </span>
              <span style={{ color: 'var(--pk-faction-text)' }}>RANGE</span>
            </div>
            <div
              className="mt-0.5 hidden text-[10px] font-semibold uppercase tracking-[0.06em] 2xl:block"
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
              className="ke-top-tab pk-btn inline-flex shrink-0 items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold tracking-[0.02em] xl:gap-1.5 xl:px-3.5 xl:text-[12px]"
              style={
                active
                  ? tab.id === 'warroom' && theme === 'light'
                    ? { backgroundColor: '#0a0a0c', color: '#ffe600' }
                    : tab.activeStyle
                  : {
                      backgroundColor: isBlueFaction ? 'var(--ke-blue-tab-bg)' : 'var(--bg-elevated)',
                      color: 'var(--text-secondary)',
                    }
              }
            >
              {active && tab.id === 'red' ? (
                <span aria-hidden="true" className="ke-razor-star" />
              ) : (
                <Icon className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="pk-display whitespace-nowrap text-[12px] leading-none xl:text-[13px]">
                {t(tab.labelKey)}
              </span>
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
          className="pk-btn pk-hard-shadow-sm inline-flex h-8 items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 text-[11px] font-bold uppercase tracking-wider"
          style={
            runtimeMode === 'mock'
              ? {
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--accent-emerald)',
                  color: 'var(--text-primary)',
                }
              : {
                  backgroundColor: '#ffe600',
                  borderColor: '#08080a',
                  color: '#08080a',
                }
          }
        >
          {runtimeMode === 'mock' ? (
            <Cpu className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: '#08080a' }} />
          )}
          <span className="hidden whitespace-nowrap sm:inline">
            {runtimeMode === 'mock' ? t('runtime.mock') : t('runtime.llm')}
          </span>
          {runtimeMode === 'llm' && llmConfig.model ? (
            <span className="font-mono-code hidden max-w-[110px] truncate text-[10px] font-semibold opacity-90 xl:inline">
              {llmConfig.model}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={handleToggleLang}
          aria-label={t('lang.toggle')}
          className="pk-btn pk-hard-shadow-sm inline-flex h-8 items-center gap-1 rounded-[2px] border-[1.5px] px-2 text-[11px] font-bold uppercase tracking-wide"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <Globe className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--pk-faction-text)' }} />
          <span className="whitespace-nowrap">
            {lang === 'zh' ? t('lang.zh') : t('lang.en')} /{' '}
            {lang === 'zh' ? t('lang.en') : t('lang.zh')}
          </span>
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
          title={theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
          className="pk-btn pk-hard-shadow-sm inline-flex h-8 w-8 items-center justify-center rounded-[2px] border-[1.5px]"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>
    </header>
  );
}

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Lang, LocalizedText } from '../../engine/types';
import { EN_MESSAGES } from './en';
import { ZH_MESSAGES, type I18nKey } from './zh';

export interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: I18nKey, vars?: Record<string, string | number>) => string;
  localize: (text: LocalizedText | string | undefined) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const DICTIONARIES: Record<Lang, Record<I18nKey, string>> = {
  zh: ZH_MESSAGES,
  en: EN_MESSAGES,
};

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    const val = vars[key];
    return val !== undefined ? String(val) : '';
  });
}

export interface I18nProviderProps {
  children?: React.ReactNode;
  initialLang?: Lang;
  onLangChange?: (lang: Lang) => void;
}

export function I18nProvider({
  children,
  initialLang = 'zh',
  onLangChange,
}: I18nProviderProps): React.ReactElement {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    }
  }, [lang]);

  const setLang = useCallback(
    (next: Lang) => {
      setLangState(next);
      onLangChange?.(next);
    },
    [onLangChange],
  );

  const t = useCallback(
    (key: I18nKey, vars?: Record<string, string | number>) => {
      const dict = DICTIONARIES[lang];
      const template = dict[key] ?? EN_MESSAGES[key] ?? key;
      return interpolate(template, vars);
    },
    [lang],
  );

  const localize = useCallback(
    (text: LocalizedText | string | undefined): string => {
      if (text === undefined) return '';
      if (typeof text === 'string') return text;
      return text[lang] || text.en || text.zh || '';
    },
    [lang],
  );

  const value = useMemo<I18nContextValue>(
    () => ({ lang, setLang, t, localize }),
    [lang, setLang, t, localize],
  );

  return React.createElement(I18nContext.Provider, { value }, children);
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { I18nKey } from '../i18n/zh';
import { useWorkbenchStore } from '../state/useWorkbenchStore';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';

interface LlmPreset {
  id: string;
  labelKey: I18nKey;
  baseUrl: string;
  model: string;
}

const LLM_PRESETS: LlmPreset[] = [
  {
    id: 'openai',
    labelKey: 'llm.preset.openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    id: 'deepseek',
    labelKey: 'llm.preset.deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    id: 'openrouter',
    labelKey: 'llm.preset.openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
  },
  {
    id: 'ollama',
    labelKey: 'llm.preset.ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:7b',
  },
];

export function LlmSettingsModal(): React.ReactElement | null {
  const { t } = useI18n();
  const {
    llmModalOpen,
    setLlmModalOpen,
    llmConfig,
    updateLlmConfig,
    setRuntimeMode,
  } = useWorkbenchStore();

  const titleId = useId();
  const baseUrlId = useId();
  const modelId = useId();
  const apiKeyId = useId();
  const proxyUrlId = useId();
  const rememberId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap(llmModalOpen, dialogRef);

  const [baseUrl, setBaseUrl] = useState(llmConfig.baseUrl);
  const [model, setModel] = useState(llmConfig.model);
  const [apiKey, setApiKey] = useState(llmConfig.apiKey);
  const [proxyUrl, setProxyUrl] = useState(llmConfig.proxyUrl ?? '');
  const [rememberInBrowser, setRememberInBrowser] = useState(llmConfig.rememberInBrowser);
  const [showKey, setShowKey] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  useEffect(() => {
    if (!llmModalOpen) return;
    setBaseUrl(llmConfig.baseUrl);
    setModel(llmConfig.model);
    setApiKey(llmConfig.apiKey);
    setProxyUrl(llmConfig.proxyUrl ?? '');
    setRememberInBrowser(llmConfig.rememberInBrowser);
    setShowKey(false);
  }, [llmModalOpen, llmConfig]);

  useEffect(() => {
    if (!llmModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLlmModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [llmModalOpen, setLlmModalOpen]);

  if (!llmModalOpen) return null;

  const applyPreset = (preset: LlmPreset) => {
    setBaseUrl(preset.baseUrl);
    setModel(preset.model);
  };

  const handleCopy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedCmd(value);
      window.setTimeout(() => setCopiedCmd((prev) => (prev === value ? null : prev)), 1500);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const saveSettings = (switchToLlm: boolean) => {
    updateLlmConfig({
      baseUrl: baseUrl.trim() || 'https://api.openai.com/v1',
      model: model.trim() || 'gpt-4o-mini',
      apiKey,
      proxyUrl: proxyUrl.trim(),
      rememberInBrowser,
    });
    if (switchToLlm) {
      setRuntimeMode('llm');
    }
    setLlmModalOpen(false);
  };

  const handleUseMock = () => {
    setRuntimeMode('mock');
    setLlmModalOpen(false);
  };

  const proxyCmd = t('llm.corsProxyCmd');
  const ollamaCmd = t('llm.ollamaOriginsCmd');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--backdrop-overlay)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) setLlmModalOpen(false);
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="pk-cut-md pk-stamp-enter flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden border-[2px]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
      >
        <div
          className="flex items-start justify-between gap-3 border-b-[3px] px-5 py-4"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderBottomColor: 'var(--pk-faction)',
          }}
        >
          <div className="flex items-start gap-3">
            <div
              className="pk-ribbon pk-hard-shadow-sm mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center border-[1.5px]"
              style={{
                backgroundColor: 'var(--pk-faction-strong)',
                borderColor: 'var(--border-strong)',
                color: '#ffffff',
              }}
            >
              <span className="pk-unskew inline-flex items-center justify-center">
                <KeyRound className="h-4 w-4 stroke-[2.25]" />
              </span>
            </div>
            <div>
              <h2
                id={titleId}
                className="pk-display text-[20px] uppercase italic leading-tight tracking-[0.04em]"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('llm.title')}
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {t('llm.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLlmModalOpen(false)}
            aria-label={t('common.close')}
            className="pk-btn pk-hard-shadow-sm inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border-[1.5px]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div>
            <div
              className="pk-display mb-2 text-[12px] uppercase tracking-[0.08em]"
              style={{ color: 'var(--text-muted)' }}
            >
              {t('llm.presets')}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {LLM_PRESETS.map((preset) => {
                const active = baseUrl.trim() === preset.baseUrl;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`pk-btn rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs font-bold ${
                      active ? 'pk-hard-shadow-sm' : ''
                    }`}
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--pk-faction-strong)',
                            borderColor: 'var(--pk-faction-strong)',
                            color: '#ffffff',
                          }
                        : {
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    {t(preset.labelKey)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor={baseUrlId}
                className="mb-1 block text-xs font-bold"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t('llm.baseUrl')}
              </label>
              <input
                id={baseUrlId}
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={t('llm.baseUrlPlaceholder')}
                className="font-mono-code w-full rounded-[2px] border-[1.5px] px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor={modelId}
                className="mb-1 block text-xs font-bold"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t('llm.model')}
              </label>
              <input
                id={modelId}
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={t('llm.modelPlaceholder')}
                className="font-mono-code w-full rounded-[2px] border-[1.5px] px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor={apiKeyId}
              className="mb-1 block text-xs font-bold"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('llm.apiKey')}
            </label>
            <div className="relative flex items-center">
              <input
                id={apiKeyId}
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={t('llm.apiKeyPlaceholder')}
                autoComplete="new-password"
                className="font-mono-code w-full rounded-[2px] border-[1.5px] py-2 pl-3 pr-10 text-xs"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? t('llm.apiKeyHide') : t('llm.apiKeyShow')}
                className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded-[2px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div
            className="rounded-[2px] border-[1.5px] border-l-[4px] p-3"
            style={{
              backgroundColor: rememberInBrowser
                ? 'var(--accent-amber-soft)'
                : 'var(--accent-emerald-soft)',
              borderColor: rememberInBrowser
                ? 'var(--accent-amber-border)'
                : 'var(--accent-emerald-border)',
              borderLeftColor: rememberInBrowser
                ? 'var(--accent-amber)'
                : 'var(--accent-emerald)',
            }}
          >
            <label
              htmlFor={rememberId}
              className="flex cursor-pointer items-start gap-2.5 text-xs"
            >
              <input
                id={rememberId}
                type="checkbox"
                checked={rememberInBrowser}
                onChange={(e) => setRememberInBrowser(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded-[2px]"
              />
              <span className="leading-relaxed">
                <span className="block font-bold" style={{ color: 'var(--text-primary)' }}>
                  {t('llm.rememberInBrowser')}
                </span>
                <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {rememberInBrowser ? t('llm.rememberHint') : t('llm.memoryOnlyNotice')}
                </span>
              </span>
            </label>
          </div>

          <div>
            <label
              htmlFor={proxyUrlId}
              className="mb-1 block text-xs font-bold"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t('llm.proxyUrl')}
            </label>
            <input
              id={proxyUrlId}
              type="url"
              value={proxyUrl}
              onChange={(e) => setProxyUrl(e.target.value)}
              placeholder={t('llm.proxyUrlPlaceholder')}
              className="font-mono-code w-full rounded-[2px] border-[1.5px] px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t('llm.proxyHint')}
            </p>
          </div>

          <div
            className="rounded-[2px] border-[1.5px] p-3"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="mb-1.5 flex items-center gap-1.5 text-xs font-bold"
              style={{ color: 'var(--text-primary)' }}
            >
              <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--pk-faction-text)' }} />
              <span>{t('llm.corsHelpTitle')}</span>
            </div>
            <p className="mb-2 text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {t('llm.corsHelpDesc')}
            </p>
            <div className="space-y-1.5">
              {[proxyCmd, ollamaCmd].map((cmd) => (
                <div
                  key={cmd}
                  className="flex items-center justify-between gap-2 rounded-[2px] border-[1.5px] px-2.5 py-1.5"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <code className="font-mono-code text-[11px]" style={{ color: 'var(--accent-blue)' }}>
                    {cmd}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy(cmd)}
                    aria-label={copiedCmd === cmd ? t('common.copied') : `${t('common.copy')} ${cmd}`}
                    className="pk-btn inline-flex h-6 items-center gap-1 rounded-[2px] border px-1.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {copiedCmd === cmd ? (
                      <Check className="h-3 w-3" style={{ color: 'var(--accent-emerald)' }} />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedCmd === cmd ? t('common.copied') : t('common.copy')}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t-[1.5px] px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <button
            type="button"
            onClick={handleUseMock}
            className="pk-btn pk-hard-shadow-sm rounded-[2px] border-[1.5px] px-3 py-1.5 text-xs font-bold"
            style={{
              backgroundColor: 'var(--accent-emerald-soft)',
              borderColor: 'var(--accent-emerald)',
              color: 'var(--accent-emerald)',
            }}
          >
            {t('llm.switchToMock')}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => saveSettings(false)}
              className="pk-btn rounded-[2px] border-[1.5px] px-3 py-1.5 text-xs font-bold"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              {t('llm.saveConfig')}
            </button>
            <button
              type="button"
              onClick={() => saveSettings(true)}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wide"
              style={{
                backgroundColor: '#ffe600',
                borderColor: '#08080a',
                color: '#08080a',
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t('llm.saveAndUseLlm')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

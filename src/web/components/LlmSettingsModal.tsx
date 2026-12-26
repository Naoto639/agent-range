import React, { useEffect, useId, useState } from 'react';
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
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
      >
        <div
          className="flex items-start justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-start gap-2.5">
            <div
              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: 'var(--accent-amber-soft)',
                borderColor: 'var(--accent-amber-border)',
                color: 'var(--accent-amber)',
              }}
            >
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2
                id={titleId}
                className="text-base font-bold"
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
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div>
            <div
              className="mb-2 text-[11px] font-semibold uppercase tracking-wider"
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
                    className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors"
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--accent-blue-soft)',
                            borderColor: 'var(--accent-blue-border)',
                            color: 'var(--accent-blue)',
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
                className="mb-1 block text-xs font-semibold"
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
                className="font-mono-code w-full rounded-lg border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor={modelId}
                className="mb-1 block text-xs font-semibold"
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
                className="font-mono-code w-full rounded-lg border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor={apiKeyId}
              className="mb-1 block text-xs font-semibold"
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
                autoComplete="off"
                className="font-mono-code w-full rounded-lg border py-2 pl-3 pr-10 text-xs"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? t('llm.apiKeyHide') : t('llm.apiKeyShow')}
                className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded"
                style={{ color: 'var(--text-muted)' }}
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div
            className="rounded-xl border p-3"
            style={{
              backgroundColor: rememberInBrowser
                ? 'var(--accent-amber-soft)'
                : 'var(--accent-emerald-soft)',
              borderColor: rememberInBrowser
                ? 'var(--accent-amber-border)'
                : 'var(--accent-emerald-border)',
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
                className="mt-0.5 h-4 w-4 shrink-0 rounded"
              />
              <span className="leading-relaxed">
                <span className="block font-semibold" style={{ color: 'var(--text-primary)' }}>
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
              className="mb-1 block text-xs font-semibold"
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
              className="font-mono-code w-full rounded-lg border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t('llm.proxyHint')}
            </p>
          </div>

          <div
            className="rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--accent-blue)' }} />
              <span>{t('llm.corsHelpTitle')}</span>
            </div>
            <p className="mb-2 text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {t('llm.corsHelpDesc')}
            </p>
            <div className="space-y-1.5">
              {[proxyCmd, ollamaCmd].map((cmd) => (
                <div
                  key={cmd}
                  className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5"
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
                    className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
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
          className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={handleUseMock}
            className="rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors"
            style={{
              backgroundColor: 'var(--accent-emerald-soft)',
              borderColor: 'var(--accent-emerald-border)',
              color: 'var(--accent-emerald)',
            }}
          >
            {t('llm.switchToMock')}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => saveSettings(false)}
              className="rounded-lg border px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {t('llm.saveConfig')}
            </button>
            <button
              type="button"
              onClick={() => saveSettings(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-bold"
              style={{
                backgroundColor: 'var(--accent-amber-soft)',
                borderColor: 'var(--accent-amber-border)',
                color: 'var(--accent-amber)',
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

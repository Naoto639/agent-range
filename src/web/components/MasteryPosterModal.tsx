import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  Image as ImageIcon,
  Loader2,
  Lock,
  Monitor,
  Moon,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import {
  generateMasteryPosterSvg,
  getPosterDimensions,
  svgToPngBlob,
  type PosterInput,
  type PosterLayout,
  type PosterModuleMetric,
  type PosterTheme,
} from '../utils/posterGenerator';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { useI18n } from '../i18n/I18nContext';

export interface MasteryPosterModalProps {
  open: boolean;
  onClose: () => void;
  summary: PosterInput['summary'];
  modules: PosterModuleMetric[];
  defaultTheme: PosterTheme;
}

const SVG_DATA_PREFIX = 'data:image/svg+xml;charset=utf-8,';

function downloadBlobDeferred(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  }, 1000);
}

export function MasteryPosterModal({
  open,
  onClose,
  summary,
  modules,
  defaultTheme,
}: MasteryPosterModalProps): React.ReactElement | null {
  const { lang, t } = useI18n();
  const titleId = useId();
  const handleInputId = useId();
  const handleHintId = useId();

  const [posterTheme, setPosterTheme] = useState<PosterTheme>(defaultTheme);
  const [layout, setLayout] = useState<PosterLayout>('landscape');
  const [playerHandle, setPlayerHandle] = useState('');
  const [exportingPng, setExportingPng] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pngError, setPngError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const prevOpenRef = useRef(false);
  const openRef = useRef(open);
  const mountedRef = useRef(true);
  const sessionSeqRef = useRef(0);

  useDialogFocusTrap(open, dialogRef);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    openRef.current = open;
    if (open && !wasOpen) {
      sessionSeqRef.current += 1;
      setPosterTheme(defaultTheme);
      setExportingPng(false);
      setStatusMessage(null);
      setPngError(null);
    }
  }, [open, defaultTheme]);

  useEffect(() => {
    setStatusMessage(null);
    setPngError(null);
  }, [playerHandle, posterTheme, layout, lang]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const dims = useMemo(() => getPosterDimensions(layout), [layout]);

  const svgMarkup = useMemo(
    () =>
      generateMasteryPosterSvg({
        lang,
        theme: posterTheme,
        layout,
        playerHandle,
        summary,
        modules,
      }),
    [lang, posterTheme, layout, playerHandle, summary, modules],
  );

  const svgDataUrl = useMemo(
    () => `${SVG_DATA_PREFIX}${encodeURIComponent(svgMarkup)}`,
    [svgMarkup],
  );

  const handleDownloadSvg = useCallback(() => {
    const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    downloadBlobDeferred(`agent-range-mastery-${layout}-${lang}.svg`, svgBlob);
    setPngError(null);
    setStatusMessage(t('poster.exportedSvgToast'));
  }, [svgMarkup, layout, lang, t]);

  const handleDownloadPng = useCallback(async () => {
    const runSession = sessionSeqRef.current;
    setExportingPng(true);
    setStatusMessage(null);
    setPngError(null);
    try {
      const pngBlob = await svgToPngBlob(svgMarkup, dims.width, dims.height, 2);
      if (!mountedRef.current || !openRef.current || sessionSeqRef.current !== runSession) {
        return;
      }
      downloadBlobDeferred(`agent-range-mastery-${layout}-${lang}.png`, pngBlob);
      setStatusMessage(t('poster.exportedPngToast'));
    } catch (err) {
      if (!mountedRef.current || !openRef.current || sessionSeqRef.current !== runSession) {
        return;
      }
      const reason =
        err instanceof Error && err.message.trim().length > 0 ? err.message.trim() : String(err);
      setPngError(t('poster.pngErrorFallback', { reason }));
    } finally {
      if (mountedRef.current && sessionSeqRef.current === runSession) {
        setExportingPng(false);
      }
    }
  }, [svgMarkup, dims.width, dims.height, layout, lang, t]);

  if (!open) return null;

  const retinaWidth = dims.width * 2;
  const retinaHeight = dims.height * 2;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      style={{ backgroundColor: 'var(--backdrop-overlay)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="pk-cut-md pk-stamp-enter flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden border-[2px]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
        }}
      >
        {/* Slanted Clash Header */}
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
                <ImageIcon className="h-4 w-4 stroke-[2.25]" />
              </span>
            </div>
            <div>
              <h2
                id={titleId}
                className="pk-display text-[21px] uppercase italic leading-tight tracking-[0.04em]"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('poster.title')}
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {t('poster.subtitle')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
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

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[316px_minmax(0,1fr)]">
            {/* Controls Column */}
            <div className="flex flex-col gap-4">
              {/* Crisp 0deg Player Handle */}
              <div>
                <label
                  htmlFor={handleInputId}
                  className="pk-display mb-1.5 block text-[12px] uppercase tracking-[0.08em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('poster.handleLabel')}
                </label>
                <input
                  id={handleInputId}
                  type="text"
                  maxLength={48}
                  value={playerHandle}
                  onChange={(e) => setPlayerHandle(e.target.value)}
                  placeholder={t('poster.handlePlaceholder')}
                  aria-describedby={handleHintId}
                  className="font-mono-code w-full rounded-[2px] border-[1.5px] px-3 py-2 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <p
                  id={handleHintId}
                  className="mt-1.5 text-[11px] leading-relaxed"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('poster.handleHint')}
                </p>
              </div>

              {/* Theme Switcher */}
              <div
                className="pt-4"
                style={{ borderTop: '1px solid var(--border-subtle)' }}
              >
                <div
                  className="pk-display mb-2 text-[12px] uppercase tracking-[0.08em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('poster.themeLabel')}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={posterTheme === 'dark'}
                    onClick={() => setPosterTheme('dark')}
                    className="pk-parallelogram pk-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-extrabold"
                    style={
                      posterTheme === 'dark'
                        ? {
                            backgroundColor: '#004ED6',
                            color: '#ffffff',
                          }
                        : {
                            backgroundColor: 'var(--bg-elevated)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    <Moon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{t('poster.themeDark')}</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={posterTheme === 'light'}
                    onClick={() => setPosterTheme('light')}
                    className="pk-parallelogram pk-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-extrabold"
                    style={
                      posterTheme === 'light'
                        ? {
                            backgroundColor: '#004ED6',
                            color: '#ffffff',
                          }
                        : {
                            backgroundColor: 'var(--bg-elevated)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    <Sun className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{t('poster.themeLight')}</span>
                  </button>
                </div>
              </div>

              {/* Format Switcher */}
              <div
                className="pt-4"
                style={{ borderTop: '1px solid var(--border-subtle)' }}
              >
                <div
                  className="pk-display mb-2 text-[12px] uppercase tracking-[0.08em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('poster.layoutLabel')}
                </div>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    aria-pressed={layout === 'landscape'}
                    onClick={() => setLayout('landscape')}
                    className="pk-parallelogram pk-btn inline-flex items-center justify-start gap-2 px-5 py-2 text-xs font-extrabold"
                    style={
                      layout === 'landscape'
                        ? {
                            backgroundColor: '#C40010',
                            color: '#ffffff',
                          }
                        : {
                            backgroundColor: 'var(--bg-elevated)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    <Monitor className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('poster.layoutLandscape')}</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={layout === 'portrait'}
                    onClick={() => setLayout('portrait')}
                    className="pk-parallelogram pk-btn inline-flex items-center justify-start gap-2 px-5 py-2 text-xs font-extrabold"
                    style={
                      layout === 'portrait'
                        ? {
                            backgroundColor: '#C40010',
                            color: '#ffffff',
                          }
                        : {
                            backgroundColor: 'var(--bg-elevated)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    <Smartphone className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('poster.layoutPortrait')}</span>
                  </button>
                </div>
              </div>

              {/* Export Actions */}
              <div
                className="flex flex-col gap-2.5 pt-4"
                style={{ borderTop: '1px solid var(--border-subtle)' }}
              >
                <button
                  type="button"
                  disabled={exportingPng}
                  onClick={() => void handleDownloadPng()}
                  className="pk-btn rounded-[2px] pk-hard-shadow-sm inline-flex w-full items-center justify-center gap-2 border-[1.5px] px-4 py-2.5 text-xs font-extrabold uppercase tracking-[0.04em] disabled:cursor-not-allowed disabled:opacity-60"
                  style={{
                    backgroundColor: '#004ED6',
                    borderColor: 'var(--border-strong)',
                    color: '#ffffff',
                  }}
                >
                  {exportingPng ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none shrink-0" />
                  ) : (
                    <Download className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{exportingPng ? t('poster.downloadingPng') : t('poster.downloadPng')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadSvg}
                  className="pk-btn pk-hard-shadow-sm inline-flex w-full items-center justify-center gap-2 rounded-[2px] border-[1.5px] px-3.5 py-2 text-xs font-bold"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
                  <span>{t('poster.downloadSvg')}</span>
                </button>

                <div
                  className="flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <Lock className="h-3 w-3 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
                  <span>{t('poster.localNote')}</span>
                </div>

                {pngError && (
                  <div
                    role="alert"
                    className="pk-cut-sm flex items-start gap-2 border-[1.5px] px-3 py-2 text-xs font-semibold leading-relaxed"
                    style={{
                      backgroundColor: 'var(--accent-red-soft)',
                      borderColor: 'var(--accent-red-border)',
                      color: 'var(--accent-red)',
                    }}
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{pngError}</span>
                  </div>
                )}

                {statusMessage && (
                  <div
                    role="status"
                    className="pk-cut-sm flex items-center gap-2 border-[1.5px] px-3 py-2 text-xs font-extrabold"
                    style={{
                      backgroundColor: 'var(--accent-emerald)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--tag-on-accent)',
                    }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{statusMessage}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Preview Stage Column */}
            <div
              className="pk-panel flex flex-col gap-3 p-4"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className="pk-display text-[12px] uppercase tracking-[0.08em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('poster.previewLabel')}
                </span>
                <span
                  className="font-mono-code rounded-[2px] border-[1.5px] px-2.5 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {t('poster.dimensionsBadge', {
                    width: retinaWidth,
                    height: retinaHeight,
                  })}
                </span>
              </div>

              <div
                className="flex min-h-[280px] flex-1 items-center justify-center overflow-hidden rounded-[2px] border-[1.5px] p-3 sm:p-4"
                style={{
                  backgroundColor: posterTheme === 'light' ? '#E4DDD0' : '#050507',
                  borderColor: 'var(--border-strong)',
                }}
              >
                <div
                  className="relative flex w-full items-center justify-center"
                  style={{
                    aspectRatio: `${dims.width} / ${dims.height}`,
                    maxWidth: layout === 'portrait' ? '390px' : '100%',
                    maxHeight: '58vh',
                  }}
                >
                  <img
                    data-testid="poster-preview-img"
                    src={svgDataUrl}
                    alt={t('poster.previewAlt')}
                    className="h-full w-full object-contain"
                    style={{
                      boxShadow: posterTheme === 'light' ? '6px 6px 0 #0A0A0C' : '6px 6px 0 #000000',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

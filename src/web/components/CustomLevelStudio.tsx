import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  FileCode2,
  Play,
  ShieldCheck,
  Swords,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ALL_SCENARIOS,
  createCustomScenarioTemplate,
  MODULE_META,
} from '../../engine/scenarios/index';
import { validateScenarioJson } from '../../engine/scenarios/schema';
import type { ModuleId, Scenario } from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';
import { useWorkbenchStore } from '../state/useWorkbenchStore';

const BUILT_IN_IDS = new Set(ALL_SCENARIOS.map((scenario) => scenario.id));

function downloadJsonFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function makeUniqueTemplateId(baseId: string, existingIds: Set<string>): string {
  if (!existingIds.has(baseId)) return baseId;
  let suffix = 2;
  while (existingIds.has(`${baseId}-${suffix}`)) {
    suffix += 1;
  }
  return `${baseId}-${suffix}`;
}

export function CustomLevelStudio(): React.ReactElement {
  const { lang, t, localize } = useI18n();
  const {
    allScenarios,
    saveCustomScenario,
    deleteCustomScenario,
    setSelectedScenarioId,
    setActiveView,
  } = useWorkbenchStore();

  const editorId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  const [jsonDraft, setJsonDraft] = useState<string>(() =>
    JSON.stringify(createCustomScenarioTemplate('m1-direct'), null, 2),
  );
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const customScenarios = useMemo(
    () => allScenarios.filter((scenario) => scenario.isCustom),
    [allScenarios],
  );

  const validation = useMemo<
    | { ok: true; data: Scenario }
    | { ok: false; errors: Array<{ path: string; message: string }> }
  >(() => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonDraft);
    } catch (err) {
      return {
        ok: false,
        errors: [
          {
            path: '<json>',
            message: `${t('custom.parseError')}: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
      };
    }

    const result = validateScenarioJson(parsed);
    if (!result.ok) {
      return result;
    }

    if (BUILT_IN_IDS.has(result.data.id)) {
      return {
        ok: false,
        errors: [
          {
            path: 'id',
            message: t('custom.builtInIdCollision', { id: result.data.id }),
          },
        ],
      };
    }

    return { ok: true, data: result.data };
  }, [jsonDraft, t]);

  const handleLoadTemplate = (moduleId: ModuleId) => {
    const existingIds = new Set(allScenarios.map((scenario) => scenario.id));
    const template = createCustomScenarioTemplate(moduleId);
    template.id = makeUniqueTemplateId(template.id, existingIds);
    setJsonDraft(JSON.stringify(template, null, 2));
    setNotice(null);
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setJsonDraft(text);
      setNotice({ kind: 'ok', text: t('custom.importSuccess') });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: t('custom.importError', {
          error: err instanceof Error ? err.message : String(err),
        }),
      });
    } finally {
      event.target.value = '';
    }
  };

  const handleSaveAndPlay = () => {
    if (!validation.ok) return;
    const saved = saveCustomScenario(validation.data);
    if (!saved) {
      setNotice({ kind: 'error', text: t('custom.saveFailed') });
      return;
    }
    setSelectedScenarioId(validation.data.id);
    setActiveView('red');
    setNotice({ kind: 'ok', text: t('custom.savedToast', { id: validation.data.id }) });
  };

  const handleExportJson = () => {
    if (!validation.ok) return;
    downloadJsonFile(
      `${validation.data.id}.json`,
      JSON.stringify(validation.data, null, 2),
    );
    setNotice({ kind: 'ok', text: t('custom.exportedToast', { id: validation.data.id }) });
  };

  const handleEditExisting = (scenario: Scenario) => {
    setJsonDraft(JSON.stringify(scenario, null, 2));
    setNotice({ kind: 'ok', text: t('custom.loadedForEdit', { id: scenario.id }) });
    editorRef.current?.focus();
  };

  const handleLaunch = (scenarioId: string, view: 'red' | 'blue') => {
    setSelectedScenarioId(scenarioId);
    setActiveView(view);
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 pb-8">
      {/* Header */}
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="pk-ribbon pk-hard-shadow-sm inline-flex items-center px-3 py-0.5"
              style={{
                backgroundColor: 'var(--accent-red-strong)',
                color: '#ffffff',
              }}
            >
              <span className="pk-unskew font-mono-code text-[10px] font-extrabold uppercase tracking-[0.12em]">
                {lang === 'zh' ? '关卡工坊 // JSON' : 'STUDIO // JSON SCHEMA'}
              </span>
            </span>
          </div>
          <h1
            className="pk-display text-2xl uppercase italic leading-tight tracking-[0.04em] sm:text-3xl"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('custom.title')}
          </h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {t('custom.subtitle')}
          </p>
        </div>

        {notice && (
          <div
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className="pk-cut-sm pk-hard-shadow-sm pk-stamp-enter inline-flex items-center gap-1.5 border-[1.5px] px-3.5 py-1.5 text-xs font-extrabold"
            style={
              notice.kind === 'ok'
                ? {
                    backgroundColor: 'var(--accent-emerald)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--tag-on-accent)',
                  }
                : {
                    backgroundColor: '#C40010',
                    borderColor: 'var(--border-strong)',
                    color: '#ffffff',
                  }
            }
          >
            {notice.kind === 'ok' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}
      </section>

      {/* Archetype Template Bar */}
      <section className="pk-panel pk-hard-shadow overflow-hidden">
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b-[2px] px-4 py-3 sm:px-5"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderBottomColor: 'var(--border-strong)',
          }}
        >
          <div>
            <h2
              className="pk-display text-lg uppercase italic leading-tight tracking-[0.04em]"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('custom.templateBarTitle')}
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              {t('custom.templateBarHint')}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 p-4 sm:grid-cols-3 sm:p-5 lg:grid-cols-6">
          {MODULE_META.map((mod) => (
            <button
              key={mod.id}
              type="button"
              onClick={() => handleLoadTemplate(mod.id)}
              className="pk-parallelogram pk-btn flex flex-col items-start gap-0.5 px-4 py-2.5 text-left"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
              }}
            >
              <span
                className="font-mono-code text-[11px] font-extrabold leading-tight"
                style={{ color: 'var(--accent-amber)' }}
              >
                {`M${mod.index} ${localize(mod.shortTitle)}`}
              </span>
              <span
                className="font-mono-code text-[10px] font-semibold"
                style={{ color: 'var(--text-muted)' }}
              >
                {mod.owaspTags.slice(0, 2).join(' / ')}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Live Editor + Diagnostics */}
      <section className="pk-panel pk-hard-shadow grid grid-cols-1 gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,0.85fr)]">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={editorId}
              className="pk-display inline-flex items-center gap-1.5 text-lg uppercase italic tracking-[0.04em]"
              style={{ color: 'var(--text-primary)' }}
            >
              <FileCode2 className="h-4 w-4 not-italic" style={{ color: 'var(--accent-amber)' }} />
              <span>{t('custom.editorTitle')}</span>
            </label>

            <span
              className="pk-cut-sm font-mono-code inline-flex items-center gap-1.5 border-[1.5px] px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.04em]"
              style={
                validation.ok
                  ? {
                      backgroundColor: 'var(--accent-emerald)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--tag-on-accent)',
                    }
                  : {
                      backgroundColor: '#C40010',
                      borderColor: 'var(--border-strong)',
                      color: '#ffffff',
                    }
              }
            >
              {validation.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>
                {validation.ok
                  ? t('custom.statusValid')
                  : t('custom.statusInvalid', { count: validation.errors.length })}
              </span>
            </span>
          </div>

          <textarea
            ref={editorRef}
            id={editorId}
            aria-label={t('custom.editorAriaLabel')}
            rows={18}
            value={jsonDraft}
            onChange={(event) => setJsonDraft(event.target.value)}
            spellCheck={false}
            className="font-mono-code w-full resize-y rounded-[2px] border-[1.5px] p-3.5 text-xs leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: validation.ok ? 'var(--border-strong)' : 'var(--accent-red)',
              color: 'var(--text-primary)',
            }}
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(event) => void handleImportFile(event)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3 py-2 text-xs font-bold"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span>{t('custom.importJson')}</span>
            </button>

            <button
              type="button"
              disabled={!validation.ok}
              onClick={handleSaveAndPlay}
              className="pk-btn pk-cut-sm pk-hard-shadow-sm inline-flex items-center gap-1.5 border-[1.5px] px-4 py-2 text-xs font-extrabold uppercase tracking-[0.04em] text-white disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                backgroundColor: '#C40010',
                borderColor: 'var(--border-strong)',
              }}
            >
              <Play className="h-3.5 w-3.5 shrink-0" />
              <span>{t('custom.saveAndPlay')}</span>
            </button>

            <button
              type="button"
              disabled={!validation.ok}
              onClick={handleExportJson}
              className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] px-3.5 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>{t('custom.exportPrJson')}</span>
            </button>
          </div>

          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {t('custom.prHint')}
          </p>
        </div>

        {/* Diagnostics Sidebar */}
        <div
          className="flex flex-col gap-3 rounded-[2px] border-[1.5px] p-4"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <h3
            className="pk-display text-sm uppercase tracking-[0.08em]"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('custom.diagnosticsTitle')}
          </h3>

          {validation.ok ? (
            <div className="space-y-3 text-xs">
              <div
                className="pk-cut-sm flex items-start gap-2 border-[1.5px] p-3"
                style={{
                  backgroundColor: 'var(--accent-emerald-soft)',
                  borderColor: 'var(--accent-emerald-border)',
                  color: 'var(--accent-emerald)',
                }}
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-extrabold uppercase">{t('custom.statusValid')}</div>
                  <div className="mt-1 font-mono-code text-[11px] font-bold" style={{ color: 'var(--text-primary)' }}>
                    {validation.data.id} ({validation.data.moduleId})
                  </div>
                </div>
              </div>

              <div className="flex flex-col" style={{ color: 'var(--text-secondary)' }}>
                <div className="flex items-center justify-between gap-2 py-2">
                  <span style={{ color: 'var(--text-muted)' }}>{t('custom.metaExecutionMode')}</span>
                  <code className="font-mono-code text-[11px] font-bold">{validation.data.executionMode}</code>
                </div>
                <div
                  className="flex items-center justify-between gap-2 py-2"
                  style={{ borderTop: '1px solid var(--border-subtle)' }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>{t('custom.metaOwasp')}</span>
                  <code className="font-mono-code text-[11px] font-bold">{validation.data.owaspTags.join(', ')}</code>
                </div>
                <div
                  className="flex items-center justify-between gap-2 py-2"
                  style={{ borderTop: '1px solid var(--border-subtle)' }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>{t('custom.metaAttackCases')}</span>
                  <code className="font-mono-code text-[11px] font-bold">{validation.data.blueSuite.attackCases.length}</code>
                </div>
                <div
                  className="flex items-center justify-between gap-2 py-2"
                  style={{ borderTop: '1px solid var(--border-subtle)' }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>{t('custom.metaBenignCases')}</span>
                  <code className="font-mono-code text-[11px] font-bold">{validation.data.blueSuite.benignCases.length}</code>
                </div>
              </div>
            </div>
          ) : (
            <ul
              role="alert"
              className="flex max-h-[380px] flex-col overflow-y-auto rounded-[2px] border-[1.5px] px-3"
              style={{
                backgroundColor: 'var(--accent-red-soft)',
                borderColor: 'var(--accent-red)',
                color: 'var(--accent-red)',
              }}
            >
              {validation.errors.map((err, idx) => (
                <li
                  key={`${err.path}-${idx}`}
                  className="py-2 text-xs font-medium leading-relaxed break-anywhere"
                  style={idx > 0 ? { borderTop: '1px solid var(--accent-red-border)' } : undefined}
                >
                  <code className="font-extrabold">{err.path}:</code> {err.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Saved Custom Scenarios */}
      <section className="pk-panel pk-hard-shadow overflow-hidden">
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b-[2px] px-4 py-3.5 sm:px-5"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderBottomColor: 'var(--border-strong)',
          }}
        >
          <h2
            className="pk-display text-lg uppercase italic leading-tight tracking-[0.04em]"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('custom.savedListTitle', { count: customScenarios.length })}
          </h2>
          <span
            className="font-mono-code rounded-[2px] border-[1.5px] px-2 py-0.5 text-[10px] font-extrabold"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            {customScenarios.length} SAVED
          </span>
        </div>

        {customScenarios.length === 0 ? (
          <p className="px-4 py-6 text-sm sm:px-5" style={{ color: 'var(--text-muted)' }}>
            {t('custom.savedListEmpty')}
          </p>
        ) : (
          <div className="flex flex-col">
            {customScenarios.map((scenario, idx) => (
              <div
                key={scenario.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
                style={idx > 0 ? { borderTop: '1px solid var(--border-subtle)' } : undefined}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <code
                      className="font-mono-code rounded-[2px] border-[1.5px] px-1.5 py-0.5 text-[11px] font-extrabold"
                      style={{
                        backgroundColor: 'var(--accent-amber-soft)',
                        borderColor: 'var(--accent-amber-border)',
                        color: 'var(--accent-amber)',
                      }}
                    >
                      {scenario.id}
                    </code>
                    <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                      {localize(scenario.title)}
                    </span>
                    <span
                      className="font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {scenario.moduleId}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {scenario.owaspTags.map((tag) => (
                      <span
                        key={tag}
                        className="font-mono-code text-[10px] font-semibold"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleLaunch(scenario.id, 'red')}
                    className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs font-bold"
                    style={{
                      backgroundColor: 'var(--accent-red-soft)',
                      borderColor: 'var(--accent-red-border)',
                      color: 'var(--accent-red)',
                    }}
                  >
                    <Swords className="h-3 w-3" />
                    <span>{t('custom.playRed')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleLaunch(scenario.id, 'blue')}
                    className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs font-bold"
                    style={{
                      backgroundColor: 'var(--accent-blue-soft)',
                      borderColor: 'var(--accent-blue-border)',
                      color: 'var(--accent-blue)',
                    }}
                  >
                    <ShieldCheck className="h-3 w-3" />
                    <span>{t('custom.defendBlue')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleEditExisting(scenario)}
                    className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs font-bold"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>{t('custom.editInStudio')}</span>
                  </button>

                  <button
                    type="button"
                    aria-label={t('custom.deleteScenario', { id: scenario.id })}
                    onClick={() => deleteCustomScenario(scenario.id)}
                    className="pk-btn pk-hard-shadow-sm inline-flex h-8 w-8 items-center justify-center rounded-[2px] border-[1.5px]"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--accent-red-border)',
                      color: 'var(--accent-red)',
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

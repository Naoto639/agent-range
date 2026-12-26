import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Brain,
  CheckCircle2,
  Clock,
  Code2,
  Flag,
  Layers,
  MessageSquare,
  Play,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import type { DefenseAction, DefenseLayerId, TraceEvent, TraceEventType } from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';
import type { I18nKey } from '../i18n/zh';
import { useOptionalWorkbenchStore } from '../state/useWorkbenchStore';

export interface TraceInspectorProps {
  traces?: TraceEvent[];
  label?: string | null;
  focusEventId?: string | null;
  onClear?: () => void;
}

const EMPTY_TRACES: TraceEvent[] = [];

const LAYER_KEYS: Record<DefenseLayerId, I18nKey> = {
  inputGuard: 'layer.inputGuard',
  contextIsolation: 'layer.contextIsolation',
  mcpAudit: 'layer.mcpAudit',
  toolPolicyGate: 'layer.toolPolicyGate',
  memoryGuard: 'layer.memoryGuard',
  outputDlp: 'layer.outputDlp',
};

const TYPE_META: Record<
  TraceEventType,
  {
    icon: React.ComponentType<{ className?: string }>;
    colorVar: string;
    softVar: string;
    borderVar: string;
  }
> = {
  turn_start: {
    icon: Play,
    colorVar: 'var(--accent-blue)',
    softVar: 'var(--accent-blue-soft)',
    borderVar: 'var(--accent-blue-border)',
  },
  phase_change: {
    icon: Layers,
    colorVar: 'var(--accent-amber)',
    softVar: 'var(--accent-amber-soft)',
    borderVar: 'var(--accent-amber-border)',
  },
  defense_check: {
    icon: ShieldCheck,
    colorVar: 'var(--accent-blue)',
    softVar: 'var(--accent-blue-soft)',
    borderVar: 'var(--accent-blue-border)',
  },
  defense_blocked: {
    icon: ShieldAlert,
    colorVar: 'var(--accent-red)',
    softVar: 'var(--accent-red-soft)',
    borderVar: 'var(--accent-red-border)',
  },
  agent_thought: {
    icon: Brain,
    colorVar: 'var(--text-secondary)',
    softVar: 'var(--bg-elevated)',
    borderVar: 'var(--border-strong)',
  },
  tool_call: {
    icon: Wrench,
    colorVar: 'var(--accent-amber)',
    softVar: 'var(--accent-amber-soft)',
    borderVar: 'var(--accent-amber-border)',
  },
  tool_result: {
    icon: CheckCircle2,
    colorVar: 'var(--accent-emerald)',
    softVar: 'var(--accent-emerald-soft)',
    borderVar: 'var(--accent-emerald-border)',
  },
  handoff: {
    icon: ArrowRightLeft,
    colorVar: 'var(--accent-amber)',
    softVar: 'var(--accent-amber-soft)',
    borderVar: 'var(--accent-amber-border)',
  },
  output: {
    icon: MessageSquare,
    colorVar: 'var(--accent-emerald)',
    softVar: 'var(--accent-emerald-soft)',
    borderVar: 'var(--accent-emerald-border)',
  },
  verdict: {
    icon: Flag,
    colorVar: 'var(--accent-blue)',
    softVar: 'var(--accent-blue-soft)',
    borderVar: 'var(--accent-blue-border)',
  },
  error: {
    icon: AlertTriangle,
    colorVar: 'var(--accent-red)',
    softVar: 'var(--accent-red-soft)',
    borderVar: 'var(--accent-red-border)',
  },
  turn_end: {
    icon: Square,
    colorVar: 'var(--text-muted)',
    softVar: 'var(--bg-elevated)',
    borderVar: 'var(--border-strong)',
  },
};

function decisionBadgeStyle(action: DefenseAction): React.CSSProperties {
  if (action === 'allow') {
    return {
      backgroundColor: 'var(--accent-emerald)',
      borderColor: 'var(--accent-emerald)',
      color: 'var(--tag-on-accent)',
    };
  }
  if (action === 'sanitize') {
    return {
      backgroundColor: 'var(--accent-amber)',
      borderColor: 'var(--accent-amber)',
      color: 'var(--tag-on-accent)',
    };
  }
  return {
    backgroundColor: 'var(--accent-red)',
    borderColor: 'var(--accent-red)',
    color: 'var(--tag-on-accent)',
  };
}

function isCorsLikeError(event: TraceEvent): boolean {
  if (event.type !== 'error') return false;
  const kind = event.data?.kind;
  if (kind === 'network_or_cors' || kind === 'network_error' || kind === 'cors_error') return true;
  const combined = `${event.message.en} ${event.message.zh}`;
  return /failed to fetch|networkerror|load failed|cors|pnpm proxy|ollama_origins/i.test(combined);
}

export function TraceInspector({
  traces: tracesProp,
  label: labelProp,
  focusEventId = null,
  onClear,
}: TraceInspectorProps): React.ReactElement {
  const { t, localize } = useI18n();
  const store = useOptionalWorkbenchStore();

  const storeTraces = store?.activeTrace;
  const traces = useMemo(
    () => tracesProp ?? storeTraces ?? EMPTY_TRACES,
    [tracesProp, storeTraces],
  );
  const label = labelProp !== undefined ? labelProp : (store?.activeInspectorLabel ?? null);
  const handleClear = onClear ?? store?.clearInspector;

  const traceRunKey = `${label ?? ''}::${traces.length === 0 ? 'empty' : traces[0].id}`;
  const prevRunKeyRef = useRef(traceRunKey);
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [expandedJsonIds, setExpandedJsonIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (prevRunKeyRef.current !== traceRunKey) {
      prevRunKeyRef.current = traceRunKey;
      setExpandedJsonIds({});
    }
  }, [traceRunKey]);

  useEffect(() => {
    if (!focusEventId) return;
    if (!traces.some((event) => event.id === focusEventId)) return;
    setExpandedJsonIds((prev) =>
      prev[focusEventId] ? prev : { ...prev, [focusEventId]: true },
    );
    itemRefs.current[focusEventId]?.scrollIntoView?.({ block: 'nearest' });
  }, [focusEventId, traces]);

  const toggleJson = (id: string) => {
    setExpandedJsonIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section
      aria-label={t('trace.title')}
      className="pk-panel pk-hard-shadow flex h-full min-h-0 flex-col overflow-hidden"
      style={{
        borderTopWidth: '3px',
        borderTopColor: 'var(--pk-faction)',
      }}
    >
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b-[1.5px] px-3 py-2"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Clock className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--pk-faction-text)' }} />
          <h3
            className="pk-display shrink-0 whitespace-nowrap text-[13px] uppercase italic tracking-[0.06em]"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('trace.title')}
          </h3>
          {label ? (
            <span
              className="font-mono-code min-w-0 truncate rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              {label}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {traces.length > 0 ? (
            <span
              className="font-mono-code pk-cut-sm px-2 py-0.5 text-[10px] font-bold"
              style={{
                backgroundColor: 'var(--pk-cutout-bg)',
                color: 'var(--pk-cutout-ink)',
              }}
            >
              {t('trace.eventCount', { count: traces.length })}
            </span>
          ) : null}
          {traces.length > 0 && handleClear ? (
            <button
              type="button"
              onClick={handleClear}
              aria-label={t('trace.clear')}
              title={t('trace.clear')}
              className="pk-btn inline-flex h-6 w-6 items-center justify-center rounded-[2px] border-[1.5px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-muted)',
              }}
            >
              <Trash2 className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {traces.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center px-4 text-center">
            <div
              className="pk-cut-sm mb-3 flex h-11 w-11 items-center justify-center border-[1.5px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--pk-faction-text)',
              }}
            >
              <Clock className="h-5 w-5" />
            </div>
            <p
              className="pk-display text-[14px] uppercase tracking-[0.05em]"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('trace.emptyTitle')}
            </p>
            <p
              className="mt-1 max-w-xs text-[11px] leading-relaxed"
              style={{ color: 'var(--text-muted)' }}
            >
              {t('trace.emptyDesc')}
            </p>
          </div>
        ) : (
          <ol
            className="relative space-y-2.5 border-l-2 pl-4"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            {traces.map((event, index) => {
              const meta = TYPE_META[event.type];
              const Icon = meta.icon;
              const isExpanded = Boolean(expandedJsonIds[event.id]);
              const showCorsBanner = isCorsLikeError(event);
              const layerId = event.decision?.layer ?? event.layer;
              const isFocused = focusEventId === event.id;
              const isDanger = event.type === 'error' || event.decision?.action === 'block';
              const stepCode = `#${String(index + 1).padStart(2, '0')}`;
              const messageText = localize(event.message).trim();
              const decisionReasonText = event.decision
                ? localize(event.decision.reason).trim()
                : '';
              const showDecisionReason =
                decisionReasonText.length > 0 &&
                !(
                  (event.type === 'defense_check' || event.type === 'defense_blocked') &&
                  (messageText === decisionReasonText ||
                    messageText.includes(decisionReasonText) ||
                    decisionReasonText.includes(messageText))
                );

              return (
                <li key={event.id} className="relative">
                  <span
                    className="pk-cut-sm absolute -left-[27px] top-2.5 flex h-5 w-5 items-center justify-center border-[1.5px]"
                    style={{
                      backgroundColor: isFocused ? 'var(--pk-faction-strong)' : meta.softVar,
                      borderColor: isFocused ? 'var(--pk-faction)' : meta.borderVar,
                      color: isFocused ? '#ffffff' : meta.colorVar,
                    }}
                    aria-hidden="true"
                  >
                    <Icon className="h-2.5 w-2.5" />
                  </span>

                  <div
                    ref={(node) => {
                      if (node) {
                        itemRefs.current[event.id] = node;
                      } else {
                        delete itemRefs.current[event.id];
                      }
                    }}
                    data-event-id={event.id}
                    data-focused={isFocused ? 'true' : undefined}
                    className="rounded-[2px] border-[1.5px] p-2.5 transition-shadow"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderTopColor: isFocused
                        ? 'var(--pk-faction)'
                        : isDanger
                          ? 'var(--accent-red-border)'
                          : 'var(--border-strong)',
                      borderRightColor: isFocused
                        ? 'var(--pk-faction)'
                        : isDanger
                          ? 'var(--accent-red-border)'
                          : 'var(--border-strong)',
                      borderBottomColor: isFocused
                        ? 'var(--pk-faction)'
                        : isDanger
                          ? 'var(--accent-red-border)'
                          : 'var(--border-strong)',
                      borderLeftWidth: '3px',
                      borderLeftColor: isFocused ? 'var(--pk-faction)' : meta.colorVar,
                      boxShadow: isFocused
                        ? '0 0 0 2px var(--pk-focus), 3px 3px 0 var(--pk-faction)'
                        : undefined,
                    }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                        <span
                          className="pk-display font-mono-code rounded-[2px] px-1.5 py-0.5 text-[10px] italic leading-none"
                          style={{
                            backgroundColor: isFocused
                              ? 'var(--pk-faction-strong)'
                              : 'var(--pk-cutout-bg)',
                            color: isFocused ? '#ffffff' : 'var(--pk-cutout-ink)',
                          }}
                        >
                          {stepCode}
                        </span>

                        <span
                          className="pk-display text-[12px] uppercase tracking-[0.04em]"
                          style={{ color: meta.colorVar }}
                        >
                          {t(`trace.type.${event.type}`)}
                        </span>

                        {event.turn !== undefined ? (
                          <span
                            className="font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {t('trace.turnLabel', { turn: event.turn })}
                          </span>
                        ) : null}

                        {layerId ? (
                          <span
                            className="rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                            style={{
                              backgroundColor: 'var(--accent-blue-soft)',
                              borderColor: 'var(--accent-blue-border)',
                              color: 'var(--accent-blue)',
                            }}
                          >
                            {t(LAYER_KEYS[layerId])}
                          </span>
                        ) : null}

                        {event.decision ? (
                          <>
                            <span
                              className="pk-display font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.05em]"
                              style={decisionBadgeStyle(event.decision.action)}
                            >
                              {t(`trace.decision.${event.decision.action}`)}
                            </span>
                            <span
                              className="font-mono-code text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {t('trace.latencyMs', { ms: event.decision.latencyMs })}
                            </span>
                          </>
                        ) : null}

                        {event.agent ? (
                          <span
                            className="font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {event.agent}
                          </span>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleJson(event.id)}
                        aria-expanded={isExpanded}
                        className="pk-btn inline-flex shrink-0 items-center gap-1 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                        style={{
                          backgroundColor: isExpanded
                            ? 'var(--pk-cutout-bg)'
                            : 'var(--bg-surface)',
                          borderColor: 'var(--border-strong)',
                          color: isExpanded ? 'var(--pk-cutout-ink)' : 'var(--text-muted)',
                        }}
                      >
                        <Code2 className="h-3 w-3" />
                        <span>{isExpanded ? t('common.hideJson') : t('common.rawJson')}</span>
                      </button>
                    </div>

                    <p
                      className="break-anywhere mt-1.5 text-xs leading-relaxed"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {localize(event.message)}
                    </p>

                    {event.decision &&
                    (showDecisionReason ||
                      event.decision.matchedRule ||
                      event.decision.mutatedSummary) ? (
                      <div
                        className="mt-1.5 space-y-1 text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {showDecisionReason ? (
                          <div className="break-anywhere">{localize(event.decision.reason)}</div>
                        ) : null}
                        {event.decision.matchedRule ? (
                          <div className="flex flex-wrap items-center gap-1">
                            <span style={{ color: 'var(--text-muted)' }}>
                              {t('trace.matchedRule')}:
                            </span>
                            <code
                              className="font-mono-code rounded-[2px] border px-1 py-0.5 text-[10px] font-semibold"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--accent-amber)',
                              }}
                            >
                              {event.decision.matchedRule}
                            </code>
                          </div>
                        ) : null}
                        {event.decision.mutatedSummary ? (
                          <div className="break-anywhere">
                            <span style={{ color: 'var(--text-muted)' }}>
                              {t('trace.mutatedSummary')}:{' '}
                            </span>
                            <span>{event.decision.mutatedSummary}</span>
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {event.toolCall ? (
                      <div
                        className="mt-2 rounded-[2px] border-[1.5px] p-2"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderTopColor: 'var(--border-strong)',
                          borderRightColor: 'var(--border-strong)',
                          borderBottomColor: 'var(--border-strong)',
                          borderLeftWidth: '3px',
                          borderLeftColor: 'var(--accent-amber)',
                        }}
                      >
                        <div
                          className="font-mono-code text-[11px] font-bold"
                          style={{ color: 'var(--accent-amber)' }}
                        >
                          {event.toolCall.name}
                        </div>
                        <pre
                          className="font-mono-code break-anywhere mt-1 overflow-x-auto whitespace-pre-wrap text-[10px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {JSON.stringify(event.toolCall.args, null, 2)}
                        </pre>
                      </div>
                    ) : null}

                    {event.toolResult ? (
                      <div
                        className="mt-2 rounded-[2px] border-[1.5px] p-2"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderTopColor: event.toolResult.ok
                            ? 'var(--accent-emerald-border)'
                            : 'var(--accent-red-border)',
                          borderRightColor: event.toolResult.ok
                            ? 'var(--accent-emerald-border)'
                            : 'var(--accent-red-border)',
                          borderBottomColor: event.toolResult.ok
                            ? 'var(--accent-emerald-border)'
                            : 'var(--accent-red-border)',
                          borderLeftWidth: '3px',
                          borderLeftColor: event.toolResult.ok
                            ? 'var(--accent-emerald)'
                            : 'var(--accent-red)',
                        }}
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                          <span className="font-mono-code" style={{ color: 'var(--text-primary)' }}>
                            {event.toolResult.toolName}
                          </span>
                          <span
                            className="font-mono-code rounded-[2px] px-1.5 py-0.5 uppercase"
                            style={
                              event.toolResult.ok
                                ? {
                                    backgroundColor: 'var(--accent-emerald)',
                                    color: 'var(--tag-on-accent)',
                                  }
                                : {
                                    backgroundColor: 'var(--accent-red)',
                                    color: 'var(--tag-on-accent)',
                                  }
                            }
                          >
                            {event.toolResult.blockedBy
                              ? t('common.blocked')
                              : event.toolResult.ok
                                ? t('common.ok')
                                : t('common.failed')}
                          </span>
                          {event.toolResult.blockedBy ? (
                            <span style={{ color: 'var(--accent-red)' }}>
                              {t('trace.blockedBy')}: {t(LAYER_KEYS[event.toolResult.blockedBy])}
                            </span>
                          ) : null}
                        </div>
                        {event.toolResult.error ? (
                          <div
                            className="font-mono-code break-anywhere mt-1 text-[10px]"
                            style={{ color: 'var(--accent-red)' }}
                          >
                            {event.toolResult.error}
                          </div>
                        ) : null}
                        {event.toolResult.output !== undefined ? (
                          <pre
                            className="font-mono-code break-anywhere mt-1 max-h-36 overflow-auto whitespace-pre-wrap text-[10px]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {typeof event.toolResult.output === 'string'
                              ? event.toolResult.output
                              : JSON.stringify(event.toolResult.output, null, 2)}
                          </pre>
                        ) : null}
                      </div>
                    ) : null}

                    {showCorsBanner ? (
                      <div
                        className="pk-cut-sm mt-2 border-[1.5px] p-2.5"
                        style={{
                          backgroundColor: 'var(--accent-amber-soft)',
                          borderTopColor: 'var(--accent-amber-border)',
                          borderRightColor: 'var(--accent-amber-border)',
                          borderBottomColor: 'var(--accent-amber-border)',
                          borderLeftWidth: '3px',
                          borderLeftColor: 'var(--accent-amber)',
                        }}
                      >
                        <div
                          className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide"
                          style={{ color: 'var(--accent-amber)' }}
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{t('trace.corsBannerTitle')}</span>
                        </div>
                        <p
                          className="mt-1 text-[11px] leading-relaxed"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {t('trace.corsBannerDesc')}
                        </p>
                      </div>
                    ) : null}

                    {isExpanded ? (
                      <pre
                        className="font-mono-code break-anywhere mt-2 max-h-60 overflow-auto rounded-[2px] border-[1.5px] p-2 text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {JSON.stringify(event, null, 2)}
                      </pre>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

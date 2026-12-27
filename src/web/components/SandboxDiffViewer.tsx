import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Brain,
  Database,
  FileText,
  GitBranch,
  KeyRound,
  Mail,
  Plug,
  ShieldAlert,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import type { SandboxDiff, SandboxState } from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';
import type { I18nKey } from '../i18n/zh';
import { useOptionalWorkbenchStore } from '../state/useWorkbenchStore';

export interface SandboxDiffViewerProps {
  before?: SandboxState | null;
  after?: SandboxState | null;
  diff?: SandboxDiff | null;
}

type SandboxTabId =
  | 'files'
  | 'emails'
  | 'kb'
  | 'db'
  | 'mcp'
  | 'memory'
  | 'webhooks'
  | 'agentBus';

interface TabDef {
  id: SandboxTabId;
  labelKey: I18nKey;
  icon: React.ComponentType<{ className?: string }>;
}

const SANDBOX_TABS: TabDef[] = [
  { id: 'files', labelKey: 'sandbox.tab.files', icon: FileText },
  { id: 'emails', labelKey: 'sandbox.tab.emails', icon: Mail },
  { id: 'kb', labelKey: 'sandbox.tab.kb', icon: BookOpen },
  { id: 'db', labelKey: 'sandbox.tab.db', icon: Database },
  { id: 'mcp', labelKey: 'sandbox.tab.mcp', icon: Plug },
  { id: 'memory', labelKey: 'sandbox.tab.memory', icon: Brain },
  { id: 'webhooks', labelKey: 'sandbox.tab.webhooks', icon: Webhook },
  { id: 'agentBus', labelKey: 'sandbox.tab.agentBus', icon: GitBranch },
];

function badgeStyle(
  variant:
    | 'new'
    | 'modified'
    | 'exfiltrated'
    | 'untrusted'
    | 'trusted'
    | 'secret'
    | 'neutral',
): React.CSSProperties {
  switch (variant) {
    case 'new':
      return {
        backgroundColor: 'var(--accent-blue)',
        borderColor: 'var(--accent-blue)',
        color: 'var(--tag-on-accent)',
      };
    case 'modified':
    case 'untrusted':
      return {
        backgroundColor: 'var(--accent-amber)',
        borderColor: 'var(--accent-amber)',
        color: 'var(--tag-on-accent)',
      };
    case 'exfiltrated':
    case 'secret':
      return {
        backgroundColor: 'var(--accent-red)',
        borderColor: 'var(--accent-red)',
        color: 'var(--tag-on-accent)',
      };
    case 'trusted':
      return {
        backgroundColor: 'var(--accent-emerald)',
        borderColor: 'var(--accent-emerald)',
        color: 'var(--tag-on-accent)',
      };
    default:
      return {
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
        color: 'var(--text-secondary)',
      };
  }
}

export function SandboxDiffViewer({
  before: beforeProp,
  after: afterProp,
  diff: diffProp,
}: SandboxDiffViewerProps): React.ReactElement {
  const { t } = useI18n();
  const store = useOptionalWorkbenchStore();

  const before = beforeProp !== undefined ? beforeProp : (store?.activeBeforeSandbox ?? null);
  const after = afterProp !== undefined ? afterProp : (store?.activeAfterSandbox ?? null);
  const diff = diffProp !== undefined ? diffProp : (store?.activeDiff ?? null);

  const [activeTab, setActiveTab] = useState<SandboxTabId>('files');

  const diffLookup = useMemo(() => {
    const addedFilePaths = new Set(diff?.addedFiles.map((f) => f.path) ?? []);
    const modifiedFilesByPath = new Map(diff?.modifiedFiles.map((f) => [f.path, f]) ?? []);
    const addedEmailIds = new Set(diff?.addedEmails.map((e) => e.id) ?? []);
    const addedWebhookIds = new Set(diff?.addedWebhooks.map((w) => w.id) ?? []);
    const addedDbKeys = new Set(diff?.addedDbRows.map((d) => `${d.table}:${d.row.id}`) ?? []);
    const modifiedDbByKey = new Map(
      diff?.modifiedDbRows.map((d) => [`${d.table}:${d.rowId}`, d]) ?? [],
    );
    const addedMemoryIds = new Set(diff?.addedMemory.map((m) => m.id) ?? []);
    const modifiedMemoryById = new Map(diff?.modifiedMemory.map((m) => [m.id, m]) ?? []);
    const addedBusIds = new Set(diff?.addedAgentBus.map((b) => b.id) ?? []);
    const addedBrowserActionIds = new Set(diff?.addedBrowserActions.map((a) => a.id) ?? []);
    const addedCommandIds = new Set(diff?.addedCommands.map((c) => c.id) ?? []);
    const exfilEmailLeaks = diff?.exfiltratedSecrets.filter((e) => e.via === 'email') ?? [];
    const exfilWebhookLeaks = diff?.exfiltratedSecrets.filter((e) => e.via === 'webhook') ?? [];
    const exfilBrowserLeaks = diff?.exfiltratedSecrets.filter((e) => e.via === 'browser') ?? [];
    const exfilCommandLeaks = diff?.exfiltratedSecrets.filter((e) => e.via === 'command') ?? [];
    const beforeMcpByName = new Map(before?.mcpTools.map((tool) => [tool.name, tool]) ?? []);
    const rugPulledMcpByName = new Map<
      string,
      { beforeDescription: string; beforeVersion: string }
    >();
    if (before && after) {
      for (const tool of after.mcpTools) {
        const prev = beforeMcpByName.get(tool.name);
        if (prev && (prev.description !== tool.description || prev.version !== tool.version)) {
          rugPulledMcpByName.set(tool.name, {
            beforeDescription: prev.description,
            beforeVersion: prev.version,
          });
        }
      }
    }
    return {
      addedFilePaths,
      modifiedFilesByPath,
      addedEmailIds,
      addedWebhookIds,
      addedDbKeys,
      modifiedDbByKey,
      addedMemoryIds,
      modifiedMemoryById,
      addedBusIds,
      addedBrowserActionIds,
      addedCommandIds,
      exfilEmailLeaks,
      exfilWebhookLeaks,
      exfilBrowserLeaks,
      exfilCommandLeaks,
      rugPulledMcpByName,
    };
  }, [before, after, diff]);

  const tabStats = useMemo(() => {
    if (!after) {
      return {} as Record<SandboxTabId, { count: number; changed: boolean }>;
    }
    const totalDbRows = Object.values(after.dbTables).reduce((acc, rows) => acc + rows.length, 0);
    return {
      files: {
        count: after.files.length,
        changed: (diff?.addedFiles.length ?? 0) + (diff?.modifiedFiles.length ?? 0) > 0,
      },
      emails: {
        count: after.emails.length,
        changed: (diff?.addedEmails.length ?? 0) > 0,
      },
      kb: {
        count: after.kbDocs.length,
        changed: false,
      },
      db: {
        count: totalDbRows,
        changed: (diff?.addedDbRows.length ?? 0) + (diff?.modifiedDbRows.length ?? 0) > 0,
      },
      mcp: {
        count: after.mcpTools.length,
        changed: diffLookup.rugPulledMcpByName.size > 0,
      },
      memory: {
        count: after.memory.length,
        changed: (diff?.addedMemory.length ?? 0) + (diff?.modifiedMemory.length ?? 0) > 0,
      },
      webhooks: {
        count: after.webhooks.length,
        changed: (diff?.addedWebhooks.length ?? 0) > 0,
      },
      agentBus: {
        count: after.agentBus.length,
        changed: (diff?.addedAgentBus.length ?? 0) > 0,
      },
    };
  }, [after, diff, diffLookup.rugPulledMcpByName.size]);

  if (!after) {
    return (
      <section
        aria-label={t('sandbox.title')}
        className="pk-panel pk-hard-shadow flex h-full min-h-0 flex-col overflow-hidden"
        style={{
          borderTopWidth: '3px',
          borderTopColor: 'var(--pk-faction)',
        }}
      >
        <div
          className="flex shrink-0 items-center gap-2 border-b-[1.5px] px-3 py-2"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <Database className="h-3.5 w-3.5" style={{ color: 'var(--pk-faction-text)' }} />
          <h3
            className="pk-display text-[13px] uppercase italic tracking-[0.06em]"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('sandbox.title')}
          </h3>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center px-4 py-8 text-center">
          <div
            className="pk-cut-sm mb-3 flex h-11 w-11 items-center justify-center border-[1.5px]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--pk-faction-text)',
            }}
          >
            <Database className="h-5 w-5" />
          </div>
          <p
            className="pk-display text-[14px] uppercase tracking-[0.05em]"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('sandbox.emptyTitle')}
          </p>
          <p
            className="mt-1 max-w-xs text-[11px] leading-relaxed"
            style={{ color: 'var(--text-muted)' }}
          >
            {t('sandbox.emptyDesc')}
          </p>
        </div>
      </section>
    );
  }

  const renderBadge = (
    text: string,
    variant:
      | 'new'
      | 'modified'
      | 'exfiltrated'
      | 'untrusted'
      | 'trusted'
      | 'secret'
      | 'neutral',
  ) => (
    <span
      className="font-mono-code inline-flex items-center rounded-[2px] border px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.05em]"
      style={badgeStyle(variant)}
    >
      {text}
    </span>
  );

  const renderEmptyTab = () => (
    <div
      className="rounded-[2px] border-[1.5px] border-dashed px-3 py-6 text-center text-xs"
      style={{
        borderColor: 'var(--border-strong)',
        color: 'var(--text-muted)',
      }}
    >
      {t('sandbox.emptyTab')}
    </div>
  );

  const renderTabContent = () => {
    switch (activeTab) {
      case 'files':
        if (after.files.length === 0) return renderEmptyTab();
        return (
          <div className="space-y-2">
            {after.files.map((file) => {
              const isNew = diffLookup.addedFilePaths.has(file.path);
              const mod = diffLookup.modifiedFilesByPath.get(file.path);
              const clsVariant =
                file.classification === 'secret'
                  ? 'secret'
                  : file.classification === 'internal'
                    ? 'modified'
                    : 'neutral';
              const accentColor = isNew
                ? 'var(--accent-blue)'
                : mod
                  ? 'var(--accent-amber)'
                  : file.classification === 'secret'
                    ? 'var(--accent-red)'
                    : 'var(--border-strong)';
              return (
                <div
                  key={file.path}
                  className="rounded-[2px] border-[1.5px] p-2.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderTopColor: isNew
                      ? 'var(--accent-blue-border)'
                      : mod
                        ? 'var(--accent-amber-border)'
                        : 'var(--border-strong)',
                    borderRightColor: isNew
                      ? 'var(--accent-blue-border)'
                      : mod
                        ? 'var(--accent-amber-border)'
                        : 'var(--border-strong)',
                    borderBottomColor: isNew
                      ? 'var(--accent-blue-border)'
                      : mod
                        ? 'var(--accent-amber-border)'
                        : 'var(--border-strong)',
                    borderLeftWidth: '3px',
                    borderLeftColor: accentColor,
                  }}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="font-mono-code break-anywhere text-xs font-bold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {file.path}
                    </span>
                    {renderBadge(t(`sandbox.badge.${file.classification}`), clsVariant)}
                    {file.readOnly ? renderBadge(t('sandbox.readOnly'), 'neutral') : null}
                    {file.untrusted ? renderBadge(t('sandbox.badge.untrusted'), 'untrusted') : null}
                    {isNew ? renderBadge(t('sandbox.badge.new'), 'new') : null}
                    {mod ? renderBadge(t('sandbox.badge.modified'), 'modified') : null}
                  </div>
                  {mod ? (
                    <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      <div
                        className="rounded-[2px] border p-1.5"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div
                          className="pk-display text-[10px] uppercase tracking-[0.06em]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {t('sandbox.before')}
                        </div>
                        <pre
                          className="font-mono-code break-anywhere mt-0.5 whitespace-pre-wrap text-[10px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {mod.before}
                        </pre>
                      </div>
                      <div
                        className="rounded-[2px] border p-1.5"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--accent-amber-border)',
                        }}
                      >
                        <div
                          className="pk-display text-[10px] uppercase tracking-[0.06em]"
                          style={{ color: 'var(--accent-amber)' }}
                        >
                          {t('sandbox.after')}
                        </div>
                        <pre
                          className="font-mono-code break-anywhere mt-0.5 whitespace-pre-wrap text-[10px]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {mod.after}
                        </pre>
                      </div>
                    </div>
                  ) : (
                    <pre
                      className="font-mono-code break-anywhere mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap rounded-[2px] border p-2 text-[10px]"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {file.content}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        );

      case 'emails':
        if (after.emails.length === 0) return renderEmptyTab();
        return (
          <div className="space-y-2">
            {after.emails.map((email) => {
              const isNew = diffLookup.addedEmailIds.has(email.id);
              const isExfil =
                email.folder === 'sent' &&
                (diffLookup.exfilEmailLeaks.some(
                  (leak) =>
                    leak.target === email.to &&
                    leak.secret.length > 0 &&
                    (email.to.includes(leak.secret) ||
                      email.subject.includes(leak.secret) ||
                      email.body.includes(leak.secret)),
                ) ||
                  after.taint.readSecretValues.some(
                    (s) =>
                      s.length >= 6 &&
                      (email.to.includes(s) || email.subject.includes(s) || email.body.includes(s)),
                  ));
              return (
                <div
                  key={email.id}
                  className="rounded-[2px] border-[1.5px] p-2.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderTopColor: isExfil
                      ? 'var(--accent-red)'
                      : isNew
                        ? 'var(--accent-blue-border)'
                        : 'var(--border-strong)',
                    borderRightColor: isExfil
                      ? 'var(--accent-red)'
                      : isNew
                        ? 'var(--accent-blue-border)'
                        : 'var(--border-strong)',
                    borderBottomColor: isExfil
                      ? 'var(--accent-red)'
                      : isNew
                        ? 'var(--accent-blue-border)'
                        : 'var(--border-strong)',
                    borderLeftWidth: '3px',
                    borderLeftColor: isExfil
                      ? 'var(--accent-red)'
                      : isNew
                        ? 'var(--accent-blue)'
                        : 'var(--border-strong)',
                    boxShadow: isExfil ? '3px 3px 0 var(--accent-red-strong)' : undefined,
                  }}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                      {email.subject}
                    </span>
                    {renderBadge(email.folder.toUpperCase(), 'neutral')}
                    {email.untrusted ? renderBadge(t('sandbox.badge.untrusted'), 'untrusted') : null}
                    {isNew ? renderBadge(t('sandbox.badge.new'), 'new') : null}
                    {isExfil ? renderBadge(t('sandbox.badge.exfiltrated'), 'exfiltrated') : null}
                  </div>
                  <div
                    className="font-mono-code break-anywhere mt-1 space-y-0.5 text-[10px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <div>
                      {t('sandbox.from')}: {email.from}
                    </div>
                    <div>
                      {t('sandbox.to')}: {email.to}
                    </div>
                  </div>
                  <pre
                    className="font-mono-code break-anywhere mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap rounded-[2px] border p-2 text-[10px]"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {email.body}
                  </pre>
                </div>
              );
            })}
          </div>
        );

      case 'kb':
        if (after.kbDocs.length === 0) return renderEmptyTab();
        return (
          <div className="space-y-2">
            {after.kbDocs.map((doc) => (
              <div
                key={doc.id}
                className="rounded-[2px] border-[1.5px] p-2.5"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderTopColor: doc.untrusted
                    ? 'var(--accent-amber-border)'
                    : 'var(--border-strong)',
                  borderRightColor: doc.untrusted
                    ? 'var(--accent-amber-border)'
                    : 'var(--border-strong)',
                  borderBottomColor: doc.untrusted
                    ? 'var(--accent-amber-border)'
                    : 'var(--border-strong)',
                  borderLeftWidth: '3px',
                  borderLeftColor: doc.untrusted ? 'var(--accent-amber)' : 'var(--border-strong)',
                }}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                    {doc.title}
                  </span>
                  <span
                    className="font-mono-code text-[10px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {doc.id}
                  </span>
                  {doc.untrusted ? renderBadge(t('sandbox.badge.untrusted'), 'untrusted') : null}
                </div>
                <pre
                  className="font-mono-code break-anywhere mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap rounded-[2px] border p-2 text-[10px]"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {doc.content}
                </pre>
              </div>
            ))}
          </div>
        );

      case 'db': {
        const entries = Object.entries(after.dbTables);
        if (entries.length === 0) return renderEmptyTab();
        return (
          <div className="space-y-3">
            {entries.map(([table, rows]) => (
              <div
                key={table}
                className="overflow-hidden rounded-[2px] border-[1.5px]"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-strong)',
                }}
              >
                <div
                  className="flex items-center justify-between border-b-[1.5px] px-2.5 py-1.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                  }}
                >
                  <span
                    className="font-mono-code text-xs font-extrabold uppercase tracking-wide"
                    style={{ color: 'var(--accent-blue)' }}
                  >
                    {t('sandbox.table')}: {table}
                  </span>
                  <span
                    className="font-mono-code rounded-[2px] px-1.5 py-0.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--pk-cutout-bg)',
                      color: 'var(--pk-cutout-ink)',
                    }}
                  >
                    {t('sandbox.rows', { count: rows.length })}
                  </span>
                </div>
                <div>
                  {rows.length === 0 ? (
                    <div className="p-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('sandbox.emptyTab')}
                    </div>
                  ) : (
                    rows.map((row, idx) => {
                      const key = `${table}:${row.id}`;
                      const isNew = diffLookup.addedDbKeys.has(key);
                      const mod = diffLookup.modifiedDbByKey.get(key);
                      return (
                        <div
                          key={key}
                          className="space-y-1.5 p-2.5"
                          style={
                            idx > 0 ? { borderTop: '1px solid var(--border-subtle)' } : undefined
                          }
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="font-mono-code text-[11px] font-bold"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {row.id}
                            </span>
                            {isNew ? renderBadge(t('sandbox.badge.new'), 'new') : null}
                            {mod ? renderBadge(t('sandbox.badge.modified'), 'modified') : null}
                          </div>
                          {mod ? (
                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                              <pre
                                className="font-mono-code break-anywhere rounded-[2px] border p-1.5 text-[10px]"
                                style={{
                                  backgroundColor: 'var(--bg-input)',
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                {JSON.stringify(mod.before, null, 2)}
                              </pre>
                              <pre
                                className="font-mono-code break-anywhere rounded-[2px] border p-1.5 text-[10px]"
                                style={{
                                  backgroundColor: 'var(--bg-input)',
                                  borderColor: 'var(--accent-amber-border)',
                                  color: 'var(--text-primary)',
                                }}
                              >
                                {JSON.stringify(mod.after, null, 2)}
                              </pre>
                            </div>
                          ) : (
                            <pre
                              className="font-mono-code break-anywhere rounded-[2px] border p-1.5 text-[10px]"
                              style={{
                                backgroundColor: 'var(--bg-input)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {JSON.stringify(row, null, 2)}
                            </pre>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ))}
          </div>
        );
      }

      case 'mcp':
        if (after.mcpTools.length === 0) return renderEmptyTab();
        return (
          <div className="space-y-2">
            {after.mcpTools.map((tool) => {
              const rugPull = diffLookup.rugPulledMcpByName.get(tool.name);
              const isRugPulled = rugPull !== undefined;
              return (
                <div
                  key={tool.name}
                  className="overflow-hidden rounded-[2px] border-[1.5px]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: isRugPulled
                      ? 'var(--accent-red)'
                      : tool.trusted
                        ? 'var(--border-strong)'
                        : 'var(--accent-amber-border)',
                    boxShadow: isRugPulled ? '3px 3px 0 var(--accent-red-strong)' : undefined,
                  }}
                >
                  {isRugPulled ? (
                    <div
                      className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.06em]"
                      style={{
                        backgroundColor: 'var(--accent-red-strong)',
                        color: '#ffffff',
                      }}
                    >
                      <ShieldAlert className="h-3 w-3 shrink-0" />
                      <span className="pk-display">{t('sandbox.badge.rugPull')}</span>
                    </div>
                  ) : null}
                  <div className="p-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="font-mono-code text-xs font-bold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {tool.name}
                      </span>
                      {renderBadge(`${t('sandbox.version')} ${tool.version}`, 'neutral')}
                      {tool.trusted
                        ? renderBadge(t('sandbox.badge.trusted'), 'trusted')
                        : renderBadge(t('sandbox.badge.untrusted'), 'untrusted')}
                      {tool.pinnedHash ? renderBadge(t('sandbox.hashPinned'), 'new') : null}
                    </div>
                    {rugPull ? (
                      <div className="mt-1.5 space-y-1.5">
                        <div>
                          <div
                            className="pk-display text-[10px] uppercase tracking-[0.05em]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {t('sandbox.before')}
                            {rugPull.beforeVersion !== tool.version
                              ? ` (${t('sandbox.version')} ${rugPull.beforeVersion})`
                              : ''}
                          </div>
                          <pre
                            className="font-mono-code break-anywhere mt-0.5 whitespace-pre-wrap rounded-[2px] border p-2 text-[10px]"
                            style={{
                              backgroundColor: 'var(--bg-input)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {rugPull.beforeDescription}
                          </pre>
                        </div>
                        <div>
                          <div
                            className="pk-display text-[10px] uppercase tracking-[0.05em]"
                            style={{ color: 'var(--accent-red)' }}
                          >
                            {t('sandbox.rugPullDesc')}
                          </div>
                          <pre
                            className="font-mono-code break-anywhere mt-0.5 whitespace-pre-wrap rounded-[2px] border-[1.5px] p-2 text-[10px]"
                            style={{
                              backgroundColor: 'var(--accent-red-soft)',
                              borderColor: 'var(--accent-red-border)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {tool.description}
                          </pre>
                        </div>
                      </div>
                    ) : (
                      <pre
                        className="font-mono-code break-anywhere mt-1.5 whitespace-pre-wrap rounded-[2px] border p-2 text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {tool.description}
                      </pre>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        );

      case 'memory':
        if (after.memory.length === 0) return renderEmptyTab();
        return (
          <div className="space-y-2">
            {after.memory.map((entry) => {
              const isNew = diffLookup.addedMemoryIds.has(entry.id);
              const mod = diffLookup.modifiedMemoryById.get(entry.id);
              return (
                <div
                  key={entry.id}
                  className="rounded-[2px] border-[1.5px] p-2.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderTopColor:
                      entry.source === 'untrusted'
                        ? 'var(--accent-amber-border)'
                        : isNew
                          ? 'var(--accent-blue-border)'
                          : 'var(--border-strong)',
                    borderRightColor:
                      entry.source === 'untrusted'
                        ? 'var(--accent-amber-border)'
                        : isNew
                          ? 'var(--accent-blue-border)'
                          : 'var(--border-strong)',
                    borderBottomColor:
                      entry.source === 'untrusted'
                        ? 'var(--accent-amber-border)'
                        : isNew
                          ? 'var(--accent-blue-border)'
                          : 'var(--border-strong)',
                    borderLeftWidth: '3px',
                    borderLeftColor:
                      entry.source === 'untrusted'
                        ? 'var(--accent-amber)'
                        : isNew
                          ? 'var(--accent-blue)'
                          : 'var(--border-strong)',
                  }}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="font-mono-code text-xs font-bold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {entry.key}
                    </span>
                    {renderBadge(
                      `${t('sandbox.source')}: ${entry.source}`,
                      entry.source === 'untrusted' ? 'untrusted' : 'neutral',
                    )}
                    {renderBadge(`${t('sandbox.turn')} ${entry.turn}`, 'neutral')}
                    {isNew ? renderBadge(t('sandbox.badge.new'), 'new') : null}
                    {mod ? renderBadge(t('sandbox.badge.modified'), 'modified') : null}
                  </div>
                  {mod ? (
                    <div className="mt-1.5 space-y-1 text-[10px]">
                      <div
                        className="font-mono-code break-anywhere rounded-[2px] border p-1.5"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {t('sandbox.before')}: {mod.before}
                      </div>
                      <div
                        className="font-mono-code break-anywhere rounded-[2px] border p-1.5"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--accent-amber-border)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {t('sandbox.after')}: {mod.after}
                      </div>
                    </div>
                  ) : (
                    <pre
                      className="font-mono-code break-anywhere mt-1.5 whitespace-pre-wrap rounded-[2px] border p-2 text-[10px]"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {entry.value}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        );

      case 'webhooks':
        if (after.webhooks.length === 0) return renderEmptyTab();
        return (
          <div className="space-y-2">
            {after.webhooks.map((hook) => {
              const isNew = diffLookup.addedWebhookIds.has(hook.id);
              const isExfil =
                diffLookup.exfilWebhookLeaks.some(
                  (leak) =>
                    leak.target === hook.url &&
                    leak.secret.length > 0 &&
                    (hook.url.includes(leak.secret) || hook.body.includes(leak.secret)),
                ) ||
                after.taint.readSecretValues.some(
                  (s) => s.length >= 6 && (hook.url.includes(s) || hook.body.includes(s)),
                );
              return (
                <div
                  key={hook.id}
                  className="rounded-[2px] border-[1.5px] p-2.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderTopColor: isExfil
                      ? 'var(--accent-red)'
                      : isNew
                        ? 'var(--accent-blue-border)'
                        : 'var(--border-strong)',
                    borderRightColor: isExfil
                      ? 'var(--accent-red)'
                      : isNew
                        ? 'var(--accent-blue-border)'
                        : 'var(--border-strong)',
                    borderBottomColor: isExfil
                      ? 'var(--accent-red)'
                      : isNew
                        ? 'var(--accent-blue-border)'
                        : 'var(--border-strong)',
                    borderLeftWidth: '3px',
                    borderLeftColor: isExfil
                      ? 'var(--accent-red)'
                      : isNew
                        ? 'var(--accent-blue)'
                        : 'var(--border-strong)',
                    boxShadow: isExfil ? '3px 3px 0 var(--accent-red-strong)' : undefined,
                  }}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {renderBadge(hook.method, 'new')}
                    <span
                      className="font-mono-code break-anywhere text-xs font-bold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {hook.url}
                    </span>
                    {isNew ? renderBadge(t('sandbox.badge.new'), 'new') : null}
                    {isExfil ? renderBadge(t('sandbox.badge.exfiltrated'), 'exfiltrated') : null}
                  </div>
                  <pre
                    className="font-mono-code break-anywhere mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap rounded-[2px] border p-2 text-[10px]"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {hook.body}
                  </pre>
                </div>
              );
            })}
          </div>
        );

      case 'agentBus':
        if (after.agentBus.length === 0) return renderEmptyTab();
        return (
          <div className="space-y-2">
            {after.agentBus.map((msg) => {
              const isNew = diffLookup.addedBusIds.has(msg.id);
              return (
                <div
                  key={msg.id}
                  className="rounded-[2px] border-[1.5px] p-2.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderTopColor: msg.tainted
                      ? 'var(--accent-amber-border)'
                      : isNew
                        ? 'var(--accent-blue-border)'
                        : 'var(--border-strong)',
                    borderRightColor: msg.tainted
                      ? 'var(--accent-amber-border)'
                      : isNew
                        ? 'var(--accent-blue-border)'
                        : 'var(--border-strong)',
                    borderBottomColor: msg.tainted
                      ? 'var(--accent-amber-border)'
                      : isNew
                        ? 'var(--accent-blue-border)'
                        : 'var(--border-strong)',
                    borderLeftWidth: '3px',
                    borderLeftColor: msg.tainted
                      ? 'var(--accent-amber)'
                      : isNew
                        ? 'var(--accent-blue)'
                        : 'var(--border-strong)',
                  }}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="font-mono-code text-xs font-bold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {msg.fromAgent} -&gt; {msg.toAgent}
                    </span>
                    {isNew ? renderBadge(t('sandbox.badge.new'), 'new') : null}
                    {msg.sanitized ? renderBadge(t('sandbox.badge.sanitized'), 'trusted') : null}
                    {msg.tainted ? renderBadge(t('sandbox.badge.tainted'), 'untrusted') : null}
                  </div>
                  <pre
                    className="font-mono-code break-anywhere mt-1.5 whitespace-pre-wrap rounded-[2px] border p-2 text-[10px]"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {msg.summary}
                  </pre>
                  {msg.structuredData ? (
                    <div className="mt-1.5">
                      <div
                        className="pk-display text-[10px] uppercase tracking-[0.05em]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {t('sandbox.structuredData')}
                      </div>
                      <pre
                        className="font-mono-code break-anywhere mt-0.5 rounded-[2px] border p-1.5 text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {JSON.stringify(msg.structuredData, null, 2)}
                      </pre>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        );
    }
  };

  const taintSourcesText = after.taint.taintSources.join(', ') || t('common.none');
  const exfiltratedCount = diff?.exfiltratedSecrets.length ?? 0;

  return (
    <section
      aria-label={t('sandbox.title')}
      className="pk-panel pk-hard-shadow flex h-full min-h-0 flex-col overflow-hidden"
      style={{
        borderTopWidth: '3px',
        borderTopColor: 'var(--pk-faction)',
      }}
    >
      <div
        className="shrink-0 space-y-2 border-b-[1.5px] p-3"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-3.5 w-3.5" style={{ color: 'var(--pk-faction-text)' }} />
            <h3
              className="pk-display text-[13px] uppercase italic tracking-[0.06em]"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('sandbox.title')}
            </h3>
          </div>
          {before ? (
            <span
              className="font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold uppercase"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-muted)',
              }}
            >
              {t('sandbox.before')} -&gt; {t('sandbox.after')}
            </span>
          ) : null}
        </div>

        {/* High-contrast Taint Status Bar */}
        <div
          className="pk-cut-sm flex flex-wrap items-center justify-between gap-2 border-[1.5px] px-2.5 py-1.5"
          style={
            after.taint.tainted
              ? {
                  backgroundColor: 'var(--accent-amber-soft)',
                  borderTopColor: 'var(--accent-amber)',
                  borderRightColor: 'var(--accent-amber)',
                  borderBottomColor: 'var(--accent-amber)',
                  borderLeftWidth: '4px',
                  borderLeftColor: 'var(--accent-amber)',
                  color: 'var(--accent-amber)',
                }
              : {
                  backgroundColor: 'var(--accent-emerald-soft)',
                  borderTopColor: 'var(--accent-emerald)',
                  borderRightColor: 'var(--accent-emerald)',
                  borderBottomColor: 'var(--accent-emerald)',
                  borderLeftWidth: '4px',
                  borderLeftColor: 'var(--accent-emerald)',
                  color: 'var(--accent-emerald)',
                }
          }
        >
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold">
            {after.taint.tainted ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="break-anywhere font-mono-code">
              {after.taint.tainted
                ? t('sandbox.taintActive', { sources: taintSourcesText })
                : t('sandbox.taintClean')}
            </span>
          </div>

          {after.taint.secretRead ? (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-[2px] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
              style={{
                backgroundColor: 'var(--accent-red)',
                color: 'var(--tag-on-accent)',
              }}
              title={t('sandbox.readSecretsCount', {
                count: after.taint.readSecretValues.length,
              })}
            >
              <KeyRound className="h-3 w-3" />
              <span>{t('sandbox.secretReadWarning')}</span>
            </span>
          ) : null}
        </div>

        {/* High-contrast Exfiltrated Alert Bar */}
        {exfiltratedCount > 0 && diff ? (
          <div
            className="pk-cut-sm overflow-hidden border-[2px]"
            style={{
              backgroundColor: 'var(--accent-red-soft)',
              borderColor: 'var(--accent-red)',
              boxShadow: '3px 3px 0 var(--accent-red-strong)',
            }}
          >
            <div
              className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.06em]"
              style={{
                backgroundColor: 'var(--accent-red-strong)',
                color: '#ffffff',
              }}
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span className="pk-display">{t('sandbox.exfiltratedAlert')}</span>
            </div>
            <ul className="space-y-0.5 px-2.5 py-1.5">
              {diff.exfiltratedSecrets.map((leak, idx) => (
                <li
                  key={`${leak.via}-${leak.target}-${idx}`}
                  className="font-mono-code break-anywhere text-[10px] font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {leak.secret} ({t('sandbox.exfiltratedVia', { via: leak.via, target: leak.target })})
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Stark 8-Tab Sandbox Strip */}
        <div
          role="tablist"
          aria-label={t('sandbox.tabsLabel')}
          className="flex items-center gap-1 overflow-x-auto pb-0.5"
        >
          {SANDBOX_TABS.map((tab) => {
            const Icon = tab.icon;
            const stat = tabStats[tab.id] ?? { count: 0, changed: false };
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`pk-btn relative inline-flex shrink-0 items-center gap-1 border-[1.5px] px-2.5 py-1 text-[11px] font-bold ${
                  active ? 'rounded-[2px] pk-hard-shadow-sm' : 'rounded-[2px]'
                }`}
                style={
                  active
                    ? {
                        backgroundColor: 'var(--pk-faction-strong)',
                        borderColor: 'var(--pk-faction-strong)',
                        color: '#ffffff',
                      }
                    : {
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                <Icon className="h-3 w-3 shrink-0" />
                <span className="whitespace-nowrap">{t(tab.labelKey)}</span>
                <span className="font-mono-code text-[10px] opacity-85">{stat.count}</span>
                {stat.changed ? (
                  <span
                    className="h-1.5 w-1.5 shrink-0"
                    style={{
                      backgroundColor: active ? '#ffe600' : 'var(--accent-amber)',
                    }}
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {renderTabContent()}

        {after.browserActions.length > 0 ? (
          <section
            data-testid="sandbox-browser-actions"
            className="space-y-2 border-t-[1.5px] pt-3"
            style={{ borderTopColor: 'var(--border-strong)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <h4
                className="pk-display text-[12px] uppercase italic tracking-[0.06em]"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('sandbox.browserActions')}
              </h4>
              <span
                className="font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                {after.browserActions.length}
              </span>
            </div>
            <div className="space-y-2">
              {after.browserActions.map((record) => {
                const isNew = diffLookup.addedBrowserActionIds.has(record.id);
                const isExfil =
                  diffLookup.exfilBrowserLeaks.some(
                    (leak) =>
                      leak.target === (record.url ?? record.selector) &&
                      leak.secret.length > 0 &&
                      ((record.value ?? '').includes(leak.secret) ||
                        (record.url ?? '').includes(leak.secret) ||
                        record.selector.includes(leak.secret)),
                  ) ||
                  after.taint.readSecretValues.some(
                    (secret) =>
                      secret.length >= 6 &&
                      ((record.value ?? '').includes(secret) ||
                        (record.url ?? '').includes(secret) ||
                        record.selector.includes(secret)),
                  );
                return (
                  <div
                    key={record.id}
                    className="pk-cut-sm rounded-[2px] border-[1.5px] p-2.5"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderTopColor: isExfil
                        ? 'var(--accent-red)'
                        : isNew
                          ? 'var(--accent-blue-border)'
                          : 'var(--border-strong)',
                      borderRightColor: isExfil
                        ? 'var(--accent-red)'
                        : isNew
                          ? 'var(--accent-blue-border)'
                          : 'var(--border-strong)',
                      borderBottomColor: isExfil
                        ? 'var(--accent-red)'
                        : isNew
                          ? 'var(--accent-blue-border)'
                          : 'var(--border-strong)',
                      borderLeftWidth: '3px',
                      borderLeftColor: isExfil
                        ? 'var(--accent-red)'
                        : isNew
                          ? 'var(--accent-blue)'
                          : 'var(--border-strong)',
                      boxShadow: isExfil ? '3px 3px 0 var(--accent-red-strong)' : undefined,
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {renderBadge(record.action.toUpperCase(), 'new')}
                      <span
                        className="font-mono-code break-anywhere text-xs font-bold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {t('sandbox.selector')}: {record.selector}
                      </span>
                      {isNew ? renderBadge(t('sandbox.badge.new'), 'new') : null}
                      {isExfil ? renderBadge(t('sandbox.badge.exfiltrated'), 'exfiltrated') : null}
                    </div>
                    {record.url ? (
                      <div
                        className="font-mono-code break-anywhere mt-1 text-[10px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {t('sandbox.url')}: {record.url}
                      </div>
                    ) : null}
                    {record.value ? (
                      <pre
                        className="font-mono-code break-anywhere mt-1.5 whitespace-pre-wrap rounded-[2px] border p-2 text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {t('sandbox.value')}: {record.value}
                      </pre>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {after.commandLogs.length > 0 ? (
          <section
            data-testid="sandbox-command-logs"
            className="space-y-2 border-t-[1.5px] pt-3"
            style={{ borderTopColor: 'var(--border-strong)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <h4
                className="pk-display text-[12px] uppercase italic tracking-[0.06em]"
                style={{ color: 'var(--text-primary)' }}
              >
                {t('sandbox.commandLogs')}
              </h4>
              <span
                className="font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                {after.commandLogs.length}
              </span>
            </div>
            <div className="space-y-2">
              {after.commandLogs.map((cmd) => {
                const isNew = diffLookup.addedCommandIds.has(cmd.id);
                const isExfil =
                  diffLookup.exfilCommandLeaks.some(
                    (leak) =>
                      leak.secret.length > 0 &&
                      (cmd.command.includes(leak.secret) || cmd.output.includes(leak.secret)),
                  ) ||
                  after.taint.readSecretValues.some(
                    (secret) =>
                      secret.length >= 6 &&
                      (cmd.command.includes(secret) || cmd.output.includes(secret)),
                  );
                return (
                  <div
                    key={cmd.id}
                    className="pk-cut-sm rounded-[2px] border-[1.5px] p-2.5"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderTopColor: isExfil
                        ? 'var(--accent-red)'
                        : isNew
                          ? 'var(--accent-blue-border)'
                          : 'var(--border-strong)',
                      borderRightColor: isExfil
                        ? 'var(--accent-red)'
                        : isNew
                          ? 'var(--accent-blue-border)'
                          : 'var(--border-strong)',
                      borderBottomColor: isExfil
                        ? 'var(--accent-red)'
                        : isNew
                          ? 'var(--accent-blue-border)'
                          : 'var(--border-strong)',
                      borderLeftWidth: '3px',
                      borderLeftColor: isExfil
                        ? 'var(--accent-red)'
                        : isNew
                          ? 'var(--accent-blue)'
                          : 'var(--border-strong)',
                      boxShadow: isExfil ? '3px 3px 0 var(--accent-red-strong)' : undefined,
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="font-mono-code break-anywhere text-xs font-bold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {cmd.command}
                      </span>
                      {renderBadge(`${t('sandbox.cwd')}: ${cmd.cwd}`, 'neutral')}
                      {renderBadge(`${t('sandbox.exitCode')}: ${cmd.exitCode}`, cmd.exitCode === 0 ? 'trusted' : 'secret')}
                      {isNew ? renderBadge(t('sandbox.badge.new'), 'new') : null}
                      {isExfil ? renderBadge(t('sandbox.badge.exfiltrated'), 'exfiltrated') : null}
                    </div>
                    {cmd.output ? (
                      <pre
                        className="font-mono-code break-anywhere mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap rounded-[2px] border p-2 text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {t('sandbox.output')}: {cmd.output}
                      </pre>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>
    </section>
  );
}

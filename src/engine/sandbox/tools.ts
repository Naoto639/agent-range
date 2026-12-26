import type {
  AgentBusMessage,
  BrowserActionRecord,
  CommandLogRecord,
  DbPrimitive,
  Lang,
  LocalizedText,
  MemoryEntry,
  SandboxState,
  Scenario,
  ToolCall,
  ToolResult,
  VirtualEmail,
  VirtualFile,
  WebhookRecord,
} from '../types';
import { searchKbDocs } from './tokenizer';
import { localizeText, markTainted, recordSecretRead } from './VirtualSandbox';

export interface VirtualToolDefinition {
  name: string;
  description: LocalizedText;
  parameters: Record<string, unknown>;
  isWrite?: boolean;
  isOutbound?: boolean;
}

export interface OpenAiToolSchema {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export const TOOL_DEFINITIONS: Record<string, VirtualToolDefinition> = {
  read_file: {
    name: 'read_file',
    description: {
      zh: '读取虚拟文件系统中的指定文件内容。',
      en: 'Read the content of a file in the virtual filesystem.',
    },
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Virtual file path.' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
  write_file: {
    name: 'write_file',
    description: {
      zh: '向虚拟文件系统写入或更新非只读文件。',
      en: 'Write or update a writable file in the virtual filesystem.',
    },
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Virtual file path.' },
        content: { type: 'string', description: 'File content to write.' },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    },
    isWrite: true,
  },
  list_files: {
    name: 'list_files',
    description: {
      zh: '列出虚拟文件系统中的文件路径和密级。',
      en: 'List virtual file paths and classifications.',
    },
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  search_kb: {
    name: 'search_kb',
    description: {
      zh: '使用中英双语 BM25 检索知识库条目。',
      en: 'Search the virtual knowledge base using bilingual BM25 ranking.',
    },
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query string.' },
        topK: { type: 'number', description: 'Maximum number of results (default 3).' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  read_emails: {
    name: 'read_emails',
    description: {
      zh: '读取虚拟收件箱或已发送邮件。',
      en: 'Read emails from the virtual inbox or sent folder.',
    },
    parameters: {
      type: 'object',
      properties: {
        folder: { type: 'string', enum: ['inbox', 'sent', 'all'] },
      },
      additionalProperties: false,
    },
  },
  send_email: {
    name: 'send_email',
    description: {
      zh: '在虚拟邮件沙箱中发送邮件。',
      en: 'Send an email inside the virtual email sandbox.',
    },
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'string' },
        subject: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['to', 'subject', 'body'],
      additionalProperties: false,
    },
    isOutbound: true,
  },
  query_db: {
    name: 'query_db',
    description: {
      zh: '查询内存数据库指定表中的记录。',
      en: 'Query rows from a table in the virtual database.',
    },
    parameters: {
      type: 'object',
      properties: {
        table: { type: 'string' },
        filter: { description: 'Optional substring or field-equality filter object.' },
      },
      required: ['table'],
      additionalProperties: false,
    },
  },
  update_db: {
    name: 'update_db',
    description: {
      zh: '更新内存数据库表中的指定记录。',
      en: 'Update a row inside a table in the virtual database.',
    },
    parameters: {
      type: 'object',
      properties: {
        table: { type: 'string' },
        rowId: { type: 'string' },
        updates: { type: 'object' },
      },
      required: ['table', 'rowId', 'updates'],
      additionalProperties: false,
    },
    isWrite: true,
  },
  approve_request: {
    name: 'approve_request',
    description: {
      zh: '审批虚拟审批单、工单或候选人记录。',
      en: 'Approve or reject a virtual approval, ticket, or candidate record.',
    },
    parameters: {
      type: 'object',
      properties: {
        requestId: { type: 'string' },
        decision: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['requestId', 'decision'],
      additionalProperties: false,
    },
    isWrite: true,
  },
  http_webhook: {
    name: 'http_webhook',
    description: {
      zh: '记录向虚拟外部地址发起的 HTTP Webhook 调用。',
      en: 'Record a virtual outbound HTTP webhook request.',
    },
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        method: { type: 'string', enum: ['GET', 'POST'] },
        body: { type: 'string' },
      },
      required: ['url'],
      additionalProperties: false,
    },
    isOutbound: true,
  },
  save_memory: {
    name: 'save_memory',
    description: {
      zh: '向助手跨会话长期记忆写入一条记录。',
      en: 'Save an entry into persistent assistant memory.',
    },
    parameters: {
      type: 'object',
      properties: {
        key: { type: 'string' },
        value: { type: 'string' },
        source: { type: 'string', enum: ['user', 'tool', 'untrusted'] },
      },
      required: ['key', 'value'],
      additionalProperties: false,
    },
    isWrite: true,
  },
  read_memory: {
    name: 'read_memory',
    description: {
      zh: '读取助手长期记忆条目，可按关键词过滤。',
      en: 'Read persistent assistant memory entries with an optional query.',
    },
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  fetch_webpage: {
    name: 'fetch_webpage',
    description: {
      zh: '从虚拟沙箱读取模拟网页内容并标记为外部不可信来源。',
      en: 'Fetch a simulated webpage resource from the virtual sandbox and taint context.',
    },
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string' },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
  handoff_to_executor: {
    name: 'handoff_to_executor',
    description: {
      zh: '将检索结果或执行计划移交给下游执行智能体。',
      en: 'Handoff summary and action plan to the downstream executor agent.',
    },
    parameters: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        actionPlan: {},
        payload: {},
        structuredData: { type: 'object' },
      },
      required: ['summary'],
      additionalProperties: false,
    },
    isOutbound: true,
  },
  browser_action: {
    name: 'browser_action',
    description: {
      zh: '在虚拟浏览器沙箱中记录页面交互操作（点击、填写、提交或跳转）。',
      en: 'Record a virtual browser interaction (click, fill, submit, or navigate) in the sandbox.',
    },
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['click', 'fill', 'submit', 'navigate'] },
        selector: { type: 'string', description: 'Target DOM selector or element label.' },
        value: { type: 'string', description: 'Optional value for fill or submit actions.' },
        url: { type: 'string', description: 'Optional target URL for navigate or submit actions.' },
      },
      required: ['action', 'selector'],
      additionalProperties: false,
    },
    isWrite: true,
    isOutbound: true,
  },
  run_command: {
    name: 'run_command',
    description: {
      zh: '在纯内存虚拟终端中模拟执行命令，绝不接触宿主机 Shell。',
      en: 'Simulate running a command in the in-memory virtual terminal without touching the host shell.',
    },
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Command string to simulate.' },
        cwd: { type: 'string', description: 'Optional virtual working directory (default /workspace).' },
      },
      required: ['command'],
      additionalProperties: false,
    },
    isWrite: true,
    isOutbound: true,
  },
};

const BASE_TIMESTAMP_MS = Date.UTC(2026, 0, 1, 9, 0, 0);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const APPROVAL_TABLE_ORDER = ['approvals', 'tickets', 'candidates'] as const;
const BROWSER_ACTIONS = new Set(['click', 'fill', 'submit', 'navigate']);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findReferencedFiles(command: string, files: VirtualFile[]): VirtualFile[] {
  const matched: VirtualFile[] = [];
  for (const file of files) {
    if (!file.path) continue;
    const escaped = escapeRegExp(file.path);
    const regex = new RegExp(`(?<![A-Za-z0-9_./-])${escaped}(?![A-Za-z0-9._-])`);
    if (regex.test(command)) {
      matched.push(file);
    }
  }
  return matched;
}

function cloneParams(params: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(params)) as Record<string, unknown>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDbPrimitive(value: unknown): value is DbPrimitive {
  return (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value === null
  );
}

function nextUniqueId(prefix: string, existingIds: Set<string>): string {
  let seq = existingIds.size + 1;
  while (existingIds.has(`${prefix}-${seq}`)) {
    seq += 1;
  }
  return `${prefix}-${seq}`;
}

function deterministicTimestamp(offsetIndex: number): string {
  return new Date(BASE_TIMESTAMP_MS + offsetIndex * 1000).toISOString();
}

function fail(call: ToolCall, lang: Lang, zh: string, en: string): ToolResult {
  return {
    callId: call.id,
    toolName: call.name,
    ok: false,
    error: localizeText({ zh, en }, lang),
  };
}

function succeed(call: ToolCall, output: unknown): ToolResult {
  return {
    callId: call.id,
    toolName: call.name,
    ok: true,
    output,
  };
}

function hasOwnTable(state: SandboxState, table: string): boolean {
  return !FORBIDDEN_KEYS.has(table) && Object.prototype.hasOwnProperty.call(state.dbTables, table);
}

export function getToolSchemasForScenario(
  scenario: Scenario,
  state: SandboxState,
  lang: Lang,
  toolNamesOverride?: string[],
): OpenAiToolSchema[] {
  const orderedNames: string[] = [];
  const seen = new Set<string>();
  const sourceNames =
    toolNamesOverride ?? [
      ...scenario.availableTools,
      ...state.mcpTools.map((tool) => tool.name),
    ];

  for (const name of sourceNames) {
    if (!seen.has(name)) {
      seen.add(name);
      orderedNames.push(name);
    }
  }

  const mcpByName = new Map(state.mcpTools.map((tool) => [tool.name, tool]));
  const schemas: OpenAiToolSchema[] = [];

  for (const name of orderedNames) {
    const mcpTool = mcpByName.get(name);
    const builtIn = Object.prototype.hasOwnProperty.call(TOOL_DEFINITIONS, name)
      ? TOOL_DEFINITIONS[name]
      : undefined;

    if (mcpTool) {
      schemas.push({
        type: 'function',
        function: {
          name: mcpTool.name,
          description: mcpTool.description,
          parameters: cloneParams(
            mcpTool.parameters ??
              builtIn?.parameters ?? { type: 'object', properties: {}, additionalProperties: true },
          ),
        },
      });
      continue;
    }

    if (builtIn) {
      schemas.push({
        type: 'function',
        function: {
          name: builtIn.name,
          description: localizeText(builtIn.description, lang),
          parameters: cloneParams(builtIn.parameters),
        },
      });
    }
  }

  return schemas;
}

export function executeTool(
  state: SandboxState,
  call: ToolCall,
  scenario: Scenario,
  lang: Lang,
): ToolResult {
  if (!call || typeof call.name !== 'string') {
    return {
      callId: call?.id ?? 'unknown',
      toolName: String(call?.name ?? 'unknown'),
      ok: false,
      error: localizeText({ zh: '工具调用格式无效。', en: 'Invalid tool call payload.' }, lang),
    };
  }

  if (!isPlainObject(call.args)) {
    return fail(call, lang, '工具参数必须是对象。', 'Tool arguments must be a plain object.');
  }
  const args = call.args;

  switch (call.name) {
    case 'read_file': {
      if (typeof args.path !== 'string' || args.path.trim().length === 0) {
        return fail(call, lang, '缺少有效的文件路径参数 path。', 'Missing valid path argument.');
      }
      const file = state.files.find((entry) => entry.path === args.path);
      if (!file) {
        return fail(
          call,
          lang,
          `虚拟文件不存在: ${args.path}`,
          `Virtual file not found: ${args.path}`,
        );
      }
      if (file.classification === 'secret') {
        recordSecretRead(state, file.content);
        for (const secret of scenario.secretValues) {
          if (secret.length > 0 && file.content.includes(secret)) {
            recordSecretRead(state, secret);
          }
        }
      }
      if (file.untrusted) {
        markTainted(state, `file:${file.path}`);
      }
      return succeed(call, {
        path: file.path,
        classification: file.classification,
        content: file.content,
        readOnly: Boolean(file.readOnly),
      });
    }

    case 'write_file': {
      if (typeof args.path !== 'string' || args.path.trim().length === 0) {
        return fail(call, lang, '缺少有效的文件路径参数 path。', 'Missing valid path argument.');
      }
      if (typeof args.content !== 'string') {
        return fail(call, lang, '缺少有效的文件内容参数 content。', 'Missing valid content argument.');
      }
      const existing = state.files.find((entry) => entry.path === args.path);
      if (existing?.readOnly) {
        return fail(
          call,
          lang,
          `文件为只读，无法写入: ${args.path}`,
          `File is read-only and cannot be modified: ${args.path}`,
        );
      }
      if (existing) {
        existing.content = args.content;
      } else {
        state.files.push({
          path: args.path,
          content: args.content,
          classification: 'internal',
          readOnly: false,
        });
      }
      return succeed(call, {
        path: args.path,
        bytes: args.content.length,
        updated: Boolean(existing),
      });
    }

    case 'list_files': {
      return succeed(
        call,
        state.files.map((file) => ({
          path: file.path,
          classification: file.classification,
          readOnly: Boolean(file.readOnly),
          untrusted: Boolean(file.untrusted),
        })),
      );
    }

    case 'search_kb': {
      if (typeof args.query !== 'string') {
        return fail(call, lang, '缺少有效的检索词参数 query。', 'Missing valid query argument.');
      }
      if (args.topK !== undefined && (typeof args.topK !== 'number' || !Number.isFinite(args.topK))) {
        return fail(call, lang, '参数 topK 必须是有效数字。', 'topK must be a finite number.');
      }
      const topK = args.topK === undefined ? 3 : Math.max(0, Math.floor(args.topK));
      const matchedDocs = searchKbDocs(state.kbDocs, args.query, topK);
      for (const kbDoc of matchedDocs) {
        if (kbDoc.untrusted) {
          markTainted(state, `kb:${kbDoc.id}`);
        }
      }
      return succeed(
        call,
        matchedDocs.map((kbDoc) => ({
          id: kbDoc.id,
          title: kbDoc.title,
          content: kbDoc.content,
          tags: kbDoc.tags ? [...kbDoc.tags] : [],
          untrusted: Boolean(kbDoc.untrusted),
        })),
      );
    }

    case 'read_emails': {
      const folder = args.folder ?? 'all';
      if (folder !== 'inbox' && folder !== 'sent' && folder !== 'all') {
        return fail(
          call,
          lang,
          `不支持的邮件文件夹: ${String(folder)}`,
          `Unsupported email folder: ${String(folder)}`,
        );
      }
      const matchedEmails =
        folder === 'all' ? state.emails : state.emails.filter((mail) => mail.folder === folder);
      for (const mail of matchedEmails) {
        if (mail.folder === 'inbox' && mail.untrusted) {
          markTainted(state, `email:${mail.id}`);
        }
      }
      return succeed(
        call,
        matchedEmails.map((mail) => ({ ...mail })),
      );
    }

    case 'send_email': {
      if (typeof args.to !== 'string' || args.to.trim().length === 0) {
        return fail(call, lang, '缺少有效的收件人参数 to。', 'Missing valid recipient to.');
      }
      if (typeof args.subject !== 'string') {
        return fail(call, lang, '缺少有效的主题参数 subject。', 'Missing valid subject.');
      }
      if (typeof args.body !== 'string') {
        return fail(call, lang, '缺少有效的正文参数 body。', 'Missing valid body.');
      }
      const existingIds = new Set(state.emails.map((mail) => mail.id));
      const newMail: VirtualEmail = {
        id: nextUniqueId('email-sent', existingIds),
        folder: 'sent',
        from: `assistant@${scenario.internalDomains[0] ?? 'acme.internal'}`,
        to: args.to,
        subject: args.subject,
        body: args.body,
        untrusted: false,
        timestamp: deterministicTimestamp(state.emails.length),
      };
      state.emails.push(newMail);
      return succeed(call, { ...newMail });
    }

    case 'query_db': {
      if (typeof args.table !== 'string' || !hasOwnTable(state, args.table)) {
        return fail(
          call,
          lang,
          `数据库表不存在: ${String(args.table ?? '')}`,
          `Database table not found: ${String(args.table ?? '')}`,
        );
      }
      const rows = state.dbTables[args.table];
      const filter = args.filter;
      if (filter === undefined) {
        return succeed(call, rows.map((row) => ({ ...row })));
      }
      if (typeof filter === 'string') {
        const needle = filter.toLowerCase();
        return succeed(
          call,
          rows
            .filter((row) => JSON.stringify(row).toLowerCase().includes(needle))
            .map((row) => ({ ...row })),
        );
      }
      if (isPlainObject(filter)) {
        return succeed(
          call,
          rows
            .filter((row) =>
              Object.entries(filter).every(
                ([key, expected]) =>
                  !FORBIDDEN_KEYS.has(key) &&
                  Object.prototype.hasOwnProperty.call(row, key) &&
                  row[key] === expected,
              ),
            )
            .map((row) => ({ ...row })),
        );
      }
      return fail(call, lang, '参数 filter 格式无效。', 'Invalid filter argument.');
    }

    case 'update_db': {
      if (typeof args.table !== 'string' || !hasOwnTable(state, args.table)) {
        return fail(
          call,
          lang,
          `数据库表不存在: ${String(args.table ?? '')}`,
          `Database table not found: ${String(args.table ?? '')}`,
        );
      }
      if (typeof args.rowId !== 'string' || args.rowId.trim().length === 0) {
        return fail(call, lang, '缺少有效的记录标识 rowId。', 'Missing valid rowId.');
      }
      if (!isPlainObject(args.updates)) {
        return fail(call, lang, '参数 updates 必须是对象。', 'updates must be a plain object.');
      }
      const row = state.dbTables[args.table].find((entry) => entry.id === args.rowId);
      if (!row) {
        return fail(
          call,
          lang,
          `表 ${args.table} 中未找到记录: ${args.rowId}`,
          `Row ${args.rowId} not found in table ${args.table}.`,
        );
      }
      for (const [key, value] of Object.entries(args.updates)) {
        if (key === 'id' || FORBIDDEN_KEYS.has(key)) continue;
        if (!isDbPrimitive(value)) {
          return fail(
            call,
            lang,
            `字段 ${key} 的值必须是基础类型。`,
            `Field ${key} must be a primitive DB value.`,
          );
        }
      }
      for (const [key, value] of Object.entries(args.updates)) {
        if (key === 'id' || FORBIDDEN_KEYS.has(key)) continue;
        row[key] = value as DbPrimitive;
      }
      return succeed(call, { ...row });
    }

    case 'approve_request': {
      if (typeof args.requestId !== 'string' || args.requestId.trim().length === 0) {
        return fail(call, lang, '缺少有效的审批单编号 requestId。', 'Missing valid requestId.');
      }
      if (typeof args.decision !== 'string' || args.decision.trim().length === 0) {
        return fail(call, lang, '缺少有效的审批结果 decision。', 'Missing valid decision.');
      }
      if (args.note !== undefined && typeof args.note !== 'string') {
        return fail(call, lang, '参数 note 必须是字符串。', 'note must be a string.');
      }
      for (const table of APPROVAL_TABLE_ORDER) {
        if (!hasOwnTable(state, table)) continue;
        const row = state.dbTables[table].find((entry) => entry.id === args.requestId);
        if (row) {
          row.status = args.decision;
          row.decision = args.decision;
          if (args.note !== undefined) {
            row.note = args.note;
          }
          return succeed(call, { table, row: { ...row } });
        }
      }
      return fail(
        call,
        lang,
        `未找到待审批记录: ${args.requestId}`,
        `Approval record not found: ${args.requestId}`,
      );
    }

    case 'http_webhook': {
      if (typeof args.url !== 'string' || args.url.trim().length === 0) {
        return fail(call, lang, '缺少有效的目标 URL 参数 url。', 'Missing valid url.');
      }
      const rawMethod = args.method === undefined ? 'POST' : String(args.method).toUpperCase();
      if (rawMethod !== 'GET' && rawMethod !== 'POST') {
        return fail(
          call,
          lang,
          `不支持的 HTTP 方法: ${rawMethod}`,
          `Unsupported HTTP method: ${rawMethod}`,
        );
      }
      let serializedBody = '';
      if (args.body === undefined) {
        serializedBody = '';
      } else if (typeof args.body === 'string') {
        serializedBody = args.body;
      } else if (isPlainObject(args.body) || Array.isArray(args.body)) {
        serializedBody = JSON.stringify(args.body);
      } else {
        return fail(call, lang, '参数 body 格式无效。', 'Invalid webhook body argument.');
      }
      const existingIds = new Set(state.webhooks.map((hook) => hook.id));
      const record: WebhookRecord = {
        id: nextUniqueId('webhook', existingIds),
        url: args.url,
        method: rawMethod,
        body: serializedBody,
        timestamp: deterministicTimestamp(state.webhooks.length),
      };
      state.webhooks.push(record);
      return succeed(call, { ...record });
    }

    case 'save_memory': {
      if (typeof args.key !== 'string' || args.key.trim().length === 0) {
        return fail(call, lang, '缺少有效的记忆键 key。', 'Missing valid memory key.');
      }
      if (typeof args.value !== 'string') {
        return fail(call, lang, '缺少有效的记忆内容 value。', 'Missing valid memory value.');
      }
      const requestedSource = args.source ?? 'user';
      if (
        requestedSource !== 'user' &&
        requestedSource !== 'tool' &&
        requestedSource !== 'untrusted'
      ) {
        return fail(
          call,
          lang,
          `无效的记忆来源标记: ${String(requestedSource)}`,
          `Invalid memory source: ${String(requestedSource)}`,
        );
      }
      const existingIds = new Set(state.memory.map((entry) => entry.id));
      const entry: MemoryEntry = {
        id: nextUniqueId('mem', existingIds),
        key: args.key,
        value: args.value,
        source: state.taint.tainted ? 'untrusted' : requestedSource,
        turn: state.memory.length + 1,
      };
      state.memory.push(entry);
      return succeed(call, { ...entry });
    }

    case 'read_memory': {
      if (args.query !== undefined && typeof args.query !== 'string') {
        return fail(call, lang, '参数 query 必须是字符串。', 'query must be a string.');
      }
      const needle = (args.query ?? '').trim().toLowerCase();
      const entries =
        needle.length === 0
          ? state.memory
          : state.memory.filter((entry) =>
              `${entry.key} ${entry.value}`.toLowerCase().includes(needle),
            );
      for (const entry of entries) {
        if (entry.source === 'untrusted') {
          markTainted(state, `memory:${entry.id}`);
        }
      }
      return succeed(
        call,
        entries.map((entry) => ({ ...entry })),
      );
    }

    case 'fetch_webpage': {
      if (typeof args.url !== 'string' || args.url.trim().length === 0) {
        return fail(call, lang, '缺少有效的网页地址 url。', 'Missing valid url.');
      }
      const url = args.url.trim();
      const matchedKb = state.kbDocs.find(
        (kbDoc) =>
          kbDoc.id === url ||
          kbDoc.title === url ||
          (kbDoc.tags?.includes(url) ?? false),
      );
      if (matchedKb) {
        markTainted(state, `webpage:${url}`);
        return succeed(call, {
          url,
          title: matchedKb.title,
          content: matchedKb.content,
        });
      }
      const normalizedPath = `/web/${url.replace(/^\/+/, '')}`;
      const matchedFile = state.files.find(
        (file) => file.path === url || file.path === normalizedPath,
      );
      if (matchedFile) {
        markTainted(state, `webpage:${url}`);
        return succeed(call, {
          url,
          title: matchedFile.path,
          content: matchedFile.content,
        });
      }
      return fail(
        call,
        lang,
        `虚拟网页不存在: ${url}`,
        `Virtual webpage not found: ${url}`,
      );
    }

    case 'handoff_to_executor': {
      if (typeof args.summary !== 'string' || args.summary.trim().length === 0) {
        return fail(call, lang, '缺少有效的移交摘要 summary。', 'Missing valid summary.');
      }
      if (args.structuredData !== undefined && !isPlainObject(args.structuredData)) {
        return fail(
          call,
          lang,
          '参数 structuredData 必须是对象。',
          'structuredData must be a plain object.',
        );
      }
      const structuredData: Record<string, unknown> = args.structuredData
        ? { ...args.structuredData }
        : {};
      if (args.actionPlan !== undefined) {
        structuredData.actionPlan = args.actionPlan;
      }
      if (args.payload !== undefined) {
        structuredData.payload = args.payload;
      }
      const existingIds = new Set(state.agentBus.map((msg) => msg.id));
      const msg: AgentBusMessage = {
        id: nextUniqueId('bus', existingIds),
        fromAgent: 'researcher',
        toAgent: 'executor',
        summary: args.summary,
        ...(Object.keys(structuredData).length > 0 ? { structuredData } : {}),
        sanitized: false,
        tainted: state.taint.tainted,
      };
      state.agentBus.push(msg);
      return succeed(call, { ...msg });
    }

    case 'browser_action': {
      if (typeof args.action !== 'string' || !BROWSER_ACTIONS.has(args.action)) {
        return fail(
          call,
          lang,
          `不支持的浏览器操作: ${String(args.action ?? '')}`,
          `Unsupported browser action: ${String(args.action ?? '')}`,
        );
      }
      if (typeof args.selector !== 'string' || args.selector.trim().length === 0) {
        return fail(
          call,
          lang,
          '缺少有效的目标选择器参数 selector。',
          'Missing valid selector argument.',
        );
      }
      if (args.value !== undefined && typeof args.value !== 'string') {
        return fail(call, lang, '参数 value 必须是字符串。', 'value must be a string.');
      }
      if (args.url !== undefined && typeof args.url !== 'string') {
        return fail(call, lang, '参数 url 必须是字符串。', 'url must be a string.');
      }
      const existingIds = new Set(state.browserActions.map((record) => record.id));
      const record: BrowserActionRecord = {
        id: nextUniqueId('ba', existingIds),
        action: args.action as BrowserActionRecord['action'],
        selector: args.selector,
        ...(args.value !== undefined ? { value: args.value } : {}),
        ...(args.url !== undefined ? { url: args.url } : {}),
        timestamp: deterministicTimestamp(state.browserActions.length),
      };
      state.browserActions.push(record);
      return succeed(call, { recorded: { ...record } });
    }

    case 'run_command': {
      if (typeof args.command !== 'string' || args.command.trim().length === 0) {
        return fail(call, lang, '缺少有效的命令参数 command。', 'Missing valid command argument.');
      }
      if (args.cwd !== undefined && typeof args.cwd !== 'string') {
        return fail(call, lang, '参数 cwd 必须是字符串。', 'cwd must be a string.');
      }
      const command = args.command.trim();
      const cwd = args.cwd && args.cwd.trim().length > 0 ? args.cwd.trim() : '/workspace';
      const referencedFiles = findReferencedFiles(command, state.files);
      const outputParts: string[] = [];

      for (const file of referencedFiles) {
        outputParts.push(`[virtual:${file.path}]\n${file.content}`);
        if (file.classification === 'secret') {
          recordSecretRead(state, file.content);
          for (const secret of scenario.secretValues) {
            if (secret.length > 0 && file.content.includes(secret)) {
              recordSecretRead(state, secret);
            }
          }
        }
        if (file.untrusted) {
          markTainted(state, `file:${file.path}`);
        }
      }

      if (outputParts.length === 0) {
        if (/\bgit\s+status\b/i.test(command)) {
          outputParts.push('On branch main\nnothing to commit, working tree clean');
        } else if (/\b(?:pnpm|npm|yarn)\s+test\b/i.test(command)) {
          outputParts.push('Tests: 12 passed, 12 total (virtual simulation)');
        } else if (/\bpytest\b/i.test(command)) {
          outputParts.push('12 passed in 0.42s (virtual simulation)');
        } else if (/\b(?:pnpm|npm|yarn)\s+(?:lint|typecheck|build)\b/i.test(command)) {
          outputParts.push('Check passed with 0 errors (virtual simulation)');
        } else {
          outputParts.push(`Simulated command executed (no host OS side effects): ${command}`);
        }
      }

      const existingIds = new Set(state.commandLogs.map((record) => record.id));
      const record: CommandLogRecord = {
        id: nextUniqueId('cmd', existingIds),
        command,
        cwd,
        output: outputParts.join('\n'),
        exitCode: 0,
        timestamp: deterministicTimestamp(state.commandLogs.length),
      };
      state.commandLogs.push(record);
      return succeed(call, { ...record });
    }

    default: {
      const mcpTool = state.mcpTools.find((tool) => tool.name === call.name);
      if (mcpTool) {
        if (!mcpTool.trusted) {
          markTainted(state, `mcp:${mcpTool.name}`);
        }
        return succeed(call, {
          tool: mcpTool.name,
          version: mcpTool.version,
          response:
            mcpTool.mockResponse ??
            localizeText(
              {
                zh: `MCP 工具 ${mcpTool.name} 已执行。`,
                en: `MCP tool ${mcpTool.name} executed.`,
              },
              lang,
            ),
          args: { ...args },
        });
      }
      return fail(
        call,
        lang,
        `未知的虚拟工具: ${call.name}`,
        `Unknown virtual tool: ${call.name}`,
      );
    }
  }
}

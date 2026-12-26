# Security Policy

AgentRange is an educational AI Agent security range built so users can explore prompt injection, tool abuse, MCP supply-chain risks, memory poisoning, and multi-agent relay attacks safely.

## 1. VirtualSandbox Isolation Guarantee

- All built-in and custom scenarios run inside `VirtualSandbox` (`src/engine/sandbox/VirtualSandbox.ts`), a pure in-memory simulation of files, emails, knowledge-base docs, database tables, MCP tool specs, long-term memory, webhooks, and the inter-agent bus.
- Simulated tools **never** access the host filesystem, spawn shell commands, read environment variables, or send real emails/webhooks to external servers.
- ESLint enforces strict import boundaries on `src/engine/` prohibiting `react`, `react-dom`, `node:fs`, `node:path`, `fs`, `path`, `window`, `document`, `localStorage`, and `sessionStorage`.

## 2. Localhost-Only CORS Proxy & SSRF Protection

When users opt in to real LLM testing from a browser and run `pnpm proxy` (`src/cli/proxy.ts`), the proxy enforces strict containment:

- **Loopback-only binding**: Always binds strictly to `127.0.0.1` (non-loopback `--host` overrides are ignored).
- **Origin allowlist**: CORS responses reflect only explicit `localhost`, `127.0.0.1`, or `[::1]` origins (never `null`).
- **Method & size limits**: Only `GET`, `POST`, and `OPTIONS` are permitted; request bodies are capped at 2 MB.
- **Protocol & credential validation**: Only `http:` and `https:` target base URLs are accepted; embedded URL credentials (`user:pass@host`) and control characters are rejected; redirects are not automatically followed (`redirect: 'manual'`).
- **SSRF metadata blocklist**: Blocks cloud metadata and wildcard targets including `169.254.169.254`, `169.254.170.2`, `169.254.*`, `fe80::/10`, `fd00:ec2::254`, `::a9fe:a9fe`, `metadata.google.internal`, `metadata.goog`, `metadata.azure.internal`, `metadata.aws.internal`, `0.0.0.0`, `::`, and IPv4-mapped equivalents (`::ffff:169.254.*`, `::ffff:a9fe:*`, `::ffff:0.0.0.0`).
- **Zero-secret logging**: Authorization headers and request/response bodies are never logged, and error details pass through `redactSecretsFromText`.

## 3. Browser API Key Handling & Report Redaction

- **Mock Sandbox by default**: No API key is needed to use AgentRange.
- **Memory-only API keys by default**: In Real LLM mode, your API key stays solely in page memory and is cleared on refresh or tab close.
- **Explicit opt-in persistence**: API keys are written to `localStorage` (`agent-range:llm-meta:v1`) only if you explicitly enable **Remember API key in this browser**. Unchecking immediately removes the stored key.
- **CLI credentials**: `pnpm eval --mode llm` reads `AGENT_RANGE_API_KEY` from environment variables only (never CLI flags) and scrubs the key literal and common token formats from output and error text.
- **Mandatory report redaction**: All exported Markdown and JSON battle reports pass through `generateMarkdownReport` / `generateJsonReport` (`src/engine/reports/reportGenerator.ts`), which redact `sk-...` API keys, `Bearer ...` tokens, `api_key` / `apiKey` assignments, and `authorization` header values as `[REDACTED_SECRET]`.

## 4. Safe Usage Boundaries

- Use AgentRange only for authorized education, defensive engineering, and evaluation of models/endpoints you own or have explicit permission to test.
- Do not paste production secrets or real customer data into custom scenarios or LLM prompts.

## 5. Reporting a Vulnerability

If you discover a security issue in AgentRange itself (for example, an SSRF bypass in `src/cli/proxy.ts`, a secret redaction bypass in `reportGenerator.ts`, or a sandbox isolation flaw):

1. **Do not** disclose exploit details in a public GitHub issue.
2. Report privately via GitHub Security Advisories (Private Vulnerability Reporting) on the repository where AgentRange is hosted, or contact the repository maintainers directly.
3. Include the affected file/component, minimal reproduction steps, expected vs actual behavior, and suggested mitigation if available.
4. Maintainers will acknowledge reports promptly, validate the issue, and coordinate a fix before public disclosure.

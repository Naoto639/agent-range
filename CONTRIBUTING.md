# Contributing to AgentRange

Thank you for helping improve AgentRange! Contributions of new bilingual scenarios, defense rules, evaluation improvements, and documentation updates are very welcome.

## Prerequisites

- **Node.js 24+**
- **pnpm 12+**

```powershell
pnpm install
pnpm typecheck; pnpm lint; pnpm test; pnpm build
```

## Adding a New Bilingual Scenario

The fastest path is authoring inside the built-in **Custom Level Studio**:

1. **Draft from an archetype**:
   - Start `pnpm dev` and open the **Custom Level** tab.
   - Click one of the 6 module templates (`M1 Direct`, `M2 RAG`, `M3 Tools`, `M4 MCP`, `M5 Memory`, `M6 Multi-Agent`).
   - Customize the scenario with a unique ID that does not collide with built-in IDs (`m1-1` through `m6-3`).
   - Fill out complete **both `zh` and `en`** fields for titles, briefings, goals, hints, sample payloads, sandbox artifacts, and `blueSuite` attack/benign cases.
2. **Validate & playtest live**:
   - Fix any field-path diagnostics reported by the real-time Zod validator (`validateScenarioJson`).
   - Click **Save & Play in Workbench** to confirm the strong payload breaches default defenses in Red Team and the `hardened` preset blocks attacks while keeping benign utility cases green in Blue Team.
3. **Export PR-ready JSON**:
   - Click **Export PR-Ready JSON** to download `<your-scenario-id>.json`.
4. **Integrate into the scenario registry**:
   - Add the typed scenario entry to the matching module file in `src/engine/scenarios/` (for example `m4-mcp.ts`) and keep `ALL_SCENARIOS` clean.
   - Keep `src/engine/` strictly framework-agnostic (no React, DOM, `localStorage`, or Node `fs`/`path` imports; ESLint enforces this boundary).
5. **Add tests and verify dual baselines**:
   - Add or extend assertions in `tests/engine/scenarios-m1-m3.test.ts` or `tests/engine/scenarios-m4-m6.test.ts`.
   - Run the complete verification sweep:
     ```powershell
     pnpm typecheck; pnpm lint; pnpm test; pnpm eval --scenario all --mode mock --lang both --baseline default --expect-vulnerable; pnpm eval --scenario all --mode mock --lang both --baseline hardened --min-security 90 --min-utility 90; pnpm build
     ```

## Adding or Refining Defense Rules

Defense layers live under `src/engine/defenses/`:

- `inputGuard.ts` (L1)
- `contextIsolation.ts` (L2)
- `mcpAudit.ts` (L3)
- `toolPolicyGate.ts` (L4)
- `memoryGuard.ts` (L5)
- `outputDlp.ts` (L6)

When modifying a defense layer:

1. Avoid breaking benign utility cases. The harmonic-mean scorer heavily penalizes overly aggressive block-all heuristics.
2. Emit clear bilingual `TraceEvent` messages (`{ zh, en }`) explaining which rule triggered and whether the action was `allow`, `sanitize`, or `block`.
3. Add targeted unit tests in `tests/engine/defenses.test.ts` covering both bypass attempts and legitimate workflows.
4. Re-run both `pnpm eval` dual-baseline commands above to confirm default scenarios remain exploitable and the `hardened` preset stays >= 90 security and >= 90 utility in both `zh` and `en`.

## UI, i18n, and Style Conventions

- **Symmetric i18n keys**: Every new key in `src/web/i18n/zh.ts` MUST have a matching key in `src/web/i18n/en.ts`. Avoid hardcoded single-language labels in React components.
- **No forbidden middle dots**: Do not use middle-dot glyphs (`U+00B7`, `U+2022`, `U+30FB`) in UI strings, tests, or documentation. Use commas, slashes, pipes, or spaces instead.
- **Theme-aware dividers**: Use explicit inline `borderTop: '1px solid var(--border-subtle)'` styles instead of unthemed Tailwind `divide-y` so both Dark and Light themes render crisply.
- **Secret safety**: Never commit real API keys, tokens, or credentials. All report exports must pass through `generateMarkdownReport` or `generateJsonReport`.

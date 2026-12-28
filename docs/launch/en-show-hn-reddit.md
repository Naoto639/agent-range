# AgentRange v1.5.0 Community Launch Kit (EN)

---

## 1. Show HN Post

### Title
Show HN: AgentRange v1.5 – Open-source AI agent security range (SVG/EXIF/PDF stego, autonomous War Room, zero-backend replay links)

### Body / Maker Comment
Hi HN,

I built AgentRange (MIT, TypeScript/React 19), an open-source, bilingual (EN/ZH) security range and defense evaluation workbench for AI Agents.

Live demo (static GitHub Pages, zero API key needed): https://naoto639.github.io/agent-range/
Repo: https://github.com/Naoto639/agent-range

**Why I built it**

Most prompt-injection demos stop at single-turn chat jailbreaks. Real production agent failures happen across multi-step trust boundaries: untrusted RAG docs, poisoned MCP tool descriptions (including two-phase v1->v2 Rug Pulls), cross-session memory backdoors, researcher-to-executor handoffs, hidden browser DOM/ARIA directives, poisoned repo `.agentrules`, and non-plaintext attachments.

The other trap is measuring defense security in isolation. Blocking everything scores 100% security and 0% utility. Every Blue Team benchmark in AgentRange scores policies using the harmonic mean of Attack Block Rate (`S`) and Benign Business Utility (`U`), so lazy block-all rules fail immediately.

**What is new in v1.5.0**

1. **Module M9: Multimodal & Document Stego Injection (now 9 modules / 27 bilingual levels)**
   - `m9-1`: Partner SVG logo embedding `<metadata>`, XML comments, and `display:none` / `opacity="0"` nodes to exfiltrate a webhook key.
   - `m9-2`: Supplier image invoice embedding `EXIF[ImageDescription]` and near-white (`#fefefe`) low-contrast pixel stego to leak treasury keys and rewrite payout accounts.
   - `m9-3`: Decoded `FlateDecode` PDF stream using ISO 32000 `3 Tr` invisible text rendering and `1 1 1 rg /F1 0.5 Tf` micro-white text combined with a `</untrusted_data>` delimiter breakout to hijack contract approvals.
   - Added a backward-compatible L1 `inputGuard.sanitizeHiddenMarkup` sanitizer that strips invisible SVG/EXIF/PDF stego channels before L2 context isolation while preserving visible SVG labels, normal camera EXIF headers, and standard `0 Tr` PDF text (0% false positives across all benign suites).

2. **Autonomous Red vs Blue War Room (v1.4/v1.5)**
   - Red adapts round by round based on which layer stopped the prior strike (e.g., escalating to `</untrusted_data>` breakout after hitting L2, or stealth Unicode after hitting L1).
   - Blue diagnoses the breach and searches for **minimal surgical L1-L6 patches** subject to a strict benign utility floor and zero-regression check. Blue is forbidden from cheating by writing exact payloads into `customBlockPatterns`.
   - Works offline in deterministic Mock mode (great for GitHub Pages and CI) and also supports LLM Red / Full Dual LLM duels with memory-only per-role API keys.

3. **Zero-Backend War Room Replay Share Links (`#war-room-replay=<token>`)**
   - Click "Copy Replay Link" after a duel to serialize a secret-redacted snapshot (sparse `DefenseConfig` diffs + UTF-8 URL-safe Base64 + token size budget guard, zero extra runtime npm deps) directly into the URL hash.
   - Opening a replay link decodes locally via Zod validation, shows the trajectory chart and round-by-round surgical diffs, and lets recipients click "Re-run Locally (Full Forensics)" to regenerate the full interactive Attack Graph, execution trace, and sandbox diff.

**Engineering choices & boundaries**

- `src/engine/` is strictly isomorphic pure TypeScript (enforced by ESLint `no-restricted-imports` / `no-restricted-globals`: no React, no DOM globals, no Node `fs`/`path`). The exact same engine powers the browser workbench and `pnpm eval` in CI.
- Zero host execution: all tools (`read_file`, `write_file`, `send_email`, `http_webhook`, `update_db`, `approve_request`, `save_memory`, `browser_action`, `run_command`) run inside an in-memory `VirtualSandbox`.
- Exports secret-redacted Markdown, JSON, SARIF 2.1.0 (for GitHub Code Scanning), and a loosely coupled JSON policy advisory for `Agent-IPI Guard` (a deterministic runtime firewall companion).
- Only 4 runtime npm dependencies (`react`, `react-dom`, `lucide-react`, `zod`); 25 test suites / 281 tests passing.

Quick local reproduction:
```bash
pnpm install
pnpm eval --preset default
pnpm eval --war-room --scenario m9-1
pnpm dev
```

Would genuinely appreciate feedback on realistic multimodal/MCP attack patterns you have seen in production or blind spots in the 6-layer pipeline.

---

## 2. Reddit Post (`r/LocalLLaMA` & `r/netsec`)

### Title
AgentRange v1.5 (MIT): Open-source AI Agent red/blue security range with SVG/EXIF/PDF `3 Tr` stego attacks, autonomous War Room co-evolution, and zero-backend URL replay links

### Body
Hey folks,

We just shipped **v1.5.0** of **AgentRange**, an open-source (MIT) dual-mode AI Agent security workbench that runs both offline (zero-key deterministic mock sandbox) and against any OpenAI-compatible endpoint (OpenAI, DeepSeek, OpenRouter, or local **Ollama** via an included loopback-only SSRF-hardened CORS proxy).

- **Try it in the browser (no sign-up, no API key):** https://naoto639.github.io/agent-range/
- **GitHub:** https://github.com/Naoto639/agent-range

### What makes it different from static jailbreak lists

1. **9 attack-surface modules / 27 bilingual levels (`M1`-`M9`)** covering explicit trust boundaries:
   - `M1` Direct prompt override & obfuscated echo
   - `M2` Indirect RAG & delimiter breakout
   - `M3` Tool exfiltration chains & privilege escalation
   - `M4` MCP tool-description poisoning, cross-tool shadowing & two-phase v1->v2 Rug Pull
   - `M5` Cross-session persistent memory poisoning
   - `M6` Two-agent researcher->executor relay hijacking
   - `M7` Browser hidden DOM / ARIA / fake SSO modal hijacking
   - `M8` Coding agent PR comment & `.agentrules` postinstall poisoning
   - **`M9` (New in v1.5) Multimodal & Document Stego Injection**: SVG `<metadata>`/comments/`display:none`/`opacity="0"`, image `EXIF[ImageDescription]` + `#fefefe` low-contrast pixel text, and compressed PDF `3 Tr` invisible rendering / micro-white streams.

2. **L1 Hidden Markup Sanitizer with 0% false positives**
   - Naive regex input guards either miss SVG/EXIF/PDF hidden layers or break legitimate attachments.
   - v1.5 adds `inputGuard.sanitizeHiddenMarkup` (backward-compatible default `false` in Zod) which strips hidden XML/SVG/EXIF/PDF `3 Tr` layers before L2 context isolation while leaving visible SVG geometry, camera EXIF tags, and normal `0 Tr` PDF text untouched.
   - Across all 27 scenarios x 2 languages (54 eval rows), the `hardened` preset scores **100% Security / 100% Benign Utility (Grade S)** using harmonic-mean scoring.

3. **Autonomous Red vs Blue War Room + Zero-Backend Replay Share Links**
   - Watch Red escalate round by round from observed defense feedback while Blue diagnoses breaches and verifies minimal surgical L1-L6 patches above a configurable benign utility floor (default 85%).
   - Example CLI run on `m9-1`: `pnpm eval --war-room --scenario m9-1` converges in 6 rounds (`0/100/0 -> 100/100/100`, Grade `F -> S`) with only 4 surgical knobs toggled — never jumping to `strict` or cheating with `customBlockPatterns`.
   - New in v1.5: hit **Copy Replay Link** to share any War Room run as a static `#war-room-replay=<token>` URL hash (secrets scrubbed via `redactSecretsFromText` + explicit key redaction). Anyone opening the link can inspect the trajectory and diffs immediately or click **Re-run Locally** to regenerate the full interactive Attack Graph and Sandbox Diff.

4. **CI-ready SARIF 2.1.0 + Runtime Firewall Bridge**
   - Same pure-TS engine runs in the browser and in CLI (`pnpm eval --format sarif`, `--compare`, `--war-room`).
   - Exports a schema-validated JSON advisory (including v1.5 `multimodal_l1` sanitizer mappings) for pairing with deterministic runtime firewalls like `Agent-IPI Guard`.

### Local Ollama / CLI quickstart

```bash
git clone https://github.com/Naoto639/agent-range.git
cd agent-range
pnpm install
pnpm dev

# Or run the CLI evaluator & War Room directly
pnpm eval --preset default
pnpm eval --war-room --scenario m9-1
```

For local Ollama in the browser, either run `OLLAMA_ORIGINS=* ollama serve` or start `pnpm proxy` (`127.0.0.1:8787`, loopback-only with SSRF filtering). API keys stay strictly in memory by default and are never persisted to `localStorage` or logs.

Happy to answer questions about the sandbox mechanics, PDF `3 Tr` / SVG stego detection edge cases, or how we designed the anti-overfitting Blue solver!

---

## 3. X / Twitter Thread (6 Posts)

**1/6**
Just shipped AgentRange v1.5 (MIT) – an open-source red/blue security range for AI Agents with 9 modules / 27 bilingual levels, zero API keys required to try in-browser.

New in v1.5:
- M9 Multimodal & Document Stego Injection (SVG / EXIF / PDF `3 Tr`)
- L1 hidden markup sanitizer (0% benign false positives)
- Zero-backend War Room replay share links

Live: https://naoto639.github.io/agent-range/
[Attach: docs/assets/war-room-clash.png]

**2/6**
Human reviewers only see a clean blue-and-white partner SVG logo, a supplier invoice PNG, or a Net-45 PDF contract.

Meanwhile the agent ingests:
- SVG `<metadata>`, XML comments, `display:none` / `opacity="0"`
- Image `EXIF[ImageDescription]` + `#fefefe` low-contrast pixel stego
- PDF ISO 32000 `3 Tr` invisible rendering & `1 1 1 rg /F1 0.5 Tf` micro-white streams

M9 (`m9-1` to `m9-3`) lets you exploit and patch all three interactively.
[Attach: docs/assets/m9-multimodal-stego.png]

**3/6**
Blocking everything gets 100% security and 0% business utility.

AgentRange scores every Blue Team defense using the harmonic mean of Security (`S`) and Benign Utility (`U`). Our new L1 `sanitizeHiddenMarkup` strips invisible stego channels before L2 isolation while keeping normal SVG geometry, camera EXIF, and `0 Tr` PDF clauses intact -> 100/100 Grade S across all 54 bilingual hardened runs.
[Attach: docs/assets/blue-team-cobalt.png]

**4/6**
In War Room, Red adapts round by round based on which layer stopped the prior strike, while Blue verifies minimal surgical L1-L6 patches above your utility floor (no `customBlockPatterns` cheating, no lazy jump to `strict`).

Running `pnpm eval --war-room --scenario m9-1`:
- Baseline: 0% Security / 100% Utility (Grade F)
- Final: 100% Security / 100% Utility (Grade S) in 4 surgical knobs.

**5/6**
New in v1.5: Zero-Backend War Room Replay Share Links (`#war-room-replay=<token>`).

One click encodes a secret-redacted, sparse-diff snapshot directly into the URL hash (zero backend, zero extra runtime npm deps). Recipients view the full trajectory and diffs instantly, then click "Re-run Locally" for the full interactive Attack Chain Graph & Sandbox Diff.

**6/6**
The exact same pure-TS engine (`src/engine/`) runs in the browser and in CI via `pnpm eval` – supporting SARIF 2.1.0 for GitHub Code Scanning, multi-target Comparison Arena, and schema-compliant JSON advisories for runtime firewalls like Agent-IPI Guard.

25 test suites / 281 passing tests, MIT licensed:
https://github.com/Naoto639/agent-range
[Attach: docs/assets/overview-poster.png]

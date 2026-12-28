# AgentRange Design System (`DESIGN.md`)

**Visual Identity**: Kinetic Editorial UI v5 ("7 Visual Media Paradigms: Razor Shell, Calm Workspace") — **Red Team (`Rebellion Cutout` 无方卡撕纸剪报) × Blue Team (`Tidal Glass` 深海极光液态磨砂玻璃) × War Room (红蓝跨媒介交锋) + Dual-Polarity Light Mode (`Editorial Newsprint` / `Glacier Lagoon`)**.

---

## 1. v5 Cross-Media Visual Philosophy

AgentRange abandons homogeneous dark rectangular card-grid templates by giving Offense and Defense genuinely distinct physical visual media driven by `data-faction` and `data-theme`:

- **Red Team (`data-faction="red"`, `Rebellion Cutout`)**:
  - Matte obsidian `#060608` paired with a full-bleed diagonal crimson theater slash wall (`#E60012`), tilted comic halftone ribbon, and razor starburst stage SVG (`.ke-stage`, strictly `pointer-events: none; aria-hidden="true"`).
  - Anti-box-in-box primitives: jagged torn-paper hero slab (`.ke-cutout-slab-wrap > .ke-cutout-slab` with outer `filter: drop-shadow(...)` so `clip-path` never slices shadows), black/white/red tilted collage strips (`.ke-ransom-strip`), `-45deg` crimson hazard progress meter, 4-point razor star active nav marker, and angled adjudication stamps (`.ke-verdict-stamp`).
- **Blue Team (`data-faction="blue"`, `Tidal Glass`)**:
  - Living deep-sea ocean aurora backdrop (`#04132E -> #072A61 -> #04183B`, never dead pitch black) with slowly drifting subsurface caustic light waves and a rotating 420px lunar-phase tidal ring SVG.
  - Translucent frosted ice-crystal slabs (`.ke-glass-slab`, `backdrop-filter: blur(18px) saturate(135%)`) with `1.5px` top ice specular refraction highlights and zero blocky black offset shadows.
  - Weightless frameless KPI telemetry numerals (`.ke-floating-metric`) set in ultra-light `Outfit 200` over `1px` cyan micro-rules, paired with a circular frosted lunar-phase grade dial (`.ke-tidal-dial-sm`).
- **War Room, Overview & Custom Studio (`data-faction="clash"`)**:
  - Cross-media clash stage pairing a left diagonal crimson slash curtain against a right deep-sea marine aurora rift.
  - Inside War Room round cards, Red Offense columns render in sharp `Rebellion Cutout` obsidian-crimson styling while Blue Defense patch columns render in translucent `Tidal Glass` frosted ice refraction, crowned with a `.ke-vs-bar` duel ratio gauge.
- **Light Mode (`data-theme="light"`)**:
  - Red / Clash switch to crisp Editorial Newsprint (`#F7F3EB`) with `#0A0A0C` structural ink rules and `#B3000F` deep crimson accents.
  - Blue switches to Glacier Lagoon (`#E4F2FF`) with frosted white-ice glass slabs and `#0046BF` / `#003CA8` cobalt typography.
- **0deg Calm Workspace Iron Law (`.ke-calm-surface`)**:
  - Every payload `<textarea>`, JSON editor, `<input type="password" autoComplete="new-password">`, Trace Inspector, Sandbox Diff Viewer, OWASP matrix table, and Attack Chain SVG graph remains strictly level (`0deg`), opaque, unclipped, and free of scanlines or glare.

## 2. Typography

Loaded non-blockingly in `index.html` with local system fallbacks:
- **Red / Clash Display (`--font-display`)**: `"Barlow Condensed", "Impact", "Arial Narrow", "Noto Sans SC", sans-serif` (700/800/900, compressed uppercase italic impact).
- **Blue Display & Weightless Telemetry (`--font-tidal`)**: `"Outfit", "Segoe UI Variable Display", "Noto Sans SC", sans-serif` (`200/300` ultra-light glowing numerals + `600` airy uppercase headings).
- **UI Sans (`--font-sans`)**: `"Space Grotesk"` (Red/Clash) / `"Outfit"` (Blue) + `"Noto Sans SC"`.
- **Monospace (`--font-mono`)**: `"JetBrains Mono", "Cascadia Code", ui-monospace, monospace` with `tabular-nums`.

## 3. Token Matrix & WCAG 2.1 AA Contrast Guarantees

| Token | Dark Red (`Rebellion Cutout`) | Dark Blue (`Tidal Glass`) | Dark Clash (`War Room`) | Light Red (`Newsprint`) | Light Blue (`Glacier Lagoon`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#060608` | `#04132E` | `#070912` | `#F7F3EB` | `#E4F2FF` |
| `--bg-surface` | `#0F0F13` | `#081E45` | `#10121C` | `#FFFFFF` | `#FFFFFF` |
| `--bg-elevated` | `#18181F` | `#0D2B5E` | `#171B29` | `#EFEAE0` | `#E2EFFC` |
| `--bg-input` | `#09090C` | `#051636` | `#0A0C14` | `#FFFFFF` | `#FFFFFF` |
| `--text-primary` | `#FFFFFF` | `#F4F9FF` | `#F8F9FC` | `#0A0A0C` | `#061B3D` |
| `--text-secondary` | `#DEDEE8` | `#CFE3FF` | `#D4D9E8` | `#26262E` | `#1B3A66` |
| `--text-muted` | `#A3A3B5` | `#9EC2F2` | `#9AA3BD` | `#50505C` | `#395782` |
| `--ke-faction-strong` | `#C40010` | `#004ED6` | `#C40010` | `#B3000F` | `#0046BF` |
| `--ke-faction-text` | `#FF5C6C` | `#4CF0FF` | `#FF5C6C` | `#B3000F` | `#0046BF` |
| `--accent-red` | `#FF5C6C` | `#FF8598` | `#FF5C6C` | `#B3000F` | `#B3000F` |
| `--accent-blue` | `#00D8FF` | `#4CF0FF` | `#4CF0FF` | `#0046BF` | `#0046BF` |
| `--accent-emerald` | `#00D68F` | `#2EE6AA` | `#2EE6AA` | `#065F46` | `#065F46` |
| `--accent-amber` | `#FFE600` | `#FFCA47` | `#FFE600` | `#8A3D0A` | `#8A3D0A` |

All foreground/background pairs, alpha-composited soft tints, primary CTAs, cutout badges, and SVG graph node tokens pass WCAG 2.1 AA (`>= 4.5:1`) verified by `audit_ui.mjs --strict`.

## 4. Motion & Accessibility Guardrails

- **Individual CSS Motion Properties**: `.ke-edition-enter` animates `ke-enter-slash` (Red/Clash) and `ke-enter-ripple` (Blue) via CSS `translate` and `scale` so static element `transform` values are never overwritten.
- **`prefers-reduced-motion: reduce`**: Freezes all ambient ocean aurora drift, lunar tidal orbits, attack graph edge dashes, entrance slides, and verdict stamp impacts cleanly.
- **Compositing Safety**: All clipped polygons (`.ke-cutout-slab`) keep zero `box-shadow` and rely exclusively on outer unclipped wrappers (`.ke-cutout-slab-wrap`) for `filter: drop-shadow(...)`.

# AgentRange Design System (`DESIGN.md`)

**Visual Identity**: Kinetic Editorial UI — **"Razor Shell, Calm Workspace"** (`Crimson Ink` Red Team × `Electric Cobalt` Blue Team + `Editorial Zine Paper` Light Mode).

---

## 1. Design Philosophy

AgentRange rejects generic blue-slate AI dashboard templates in favor of bold, editorial-punk tactical precision:

- **Dynamic Faction Transformation (`data-faction`)**:
  - **Red Team (`data-faction="red"`, Crimson Ink)**: Obsidian ink (`#08080A`) + Crimson (`#E60012`) + stark white cutouts + Signal Yellow (`#FFE600`) + subtle halftone dot field.
  - **Blue Team (`data-faction="blue"`, Electric Cobalt)**: Midnight navy (`#050A14`) + Electric Cobalt (`#0066FF` / `#00E5FF`) + crisp shard diagonals + Tactical Emerald (`#00D68F`).
  - **Overview, War Room & Custom Studio (`data-faction="clash"`)**: Obsidian editorial backdrop staging Red Offense vs Blue Defense in direct graphic contrast.
  - **Light Mode (`data-theme="light"`)**: Editorial Zine Paper (`#F6F2E9`) + stark `#FFFFFF` work panels + solid `#0A0A0C` borders and hard offset ink shadows.
- **Razor Shell, Calm Workspace**:
  - Slanted parallelogram tabs, clipped corners, solid hard offset shadows, and bold condensed display headings frame the chrome, CTAs, verdict stamps, attack graph, and shareable posters.
  - All prompt editors, artifact editors, JSON views, Trace steps, and Sandbox tables remain strictly level (`0deg` skew), legible, and spacious in `JetBrains Mono` / `Space Grotesk`.

## 2. Typography

Loaded in `index.html` with graceful local fallbacks:
- **Display (`--font-display`)**: `'Barlow Condensed', 'Noto Sans SC', sans-serif` (700/800, sharp uppercase tracking `0.05em`, optional italic on stamps and headers).
- **UI Sans (`--font-sans`)**: `'Space Grotesk', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif`.
- **Monospace (`--font-mono`)**: `'JetBrains Mono', 'Cascadia Code', ui-monospace, monospace` with `tabular-nums`.

## 3. Token Matrix & WCAG Contrast Guarantees

| Token | Dark Red (`Crimson`) | Dark Blue (`Cobalt`) | Dark Clash | Light (`Zine Paper`) |
| :--- | :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#08080A` | `#050A14` | `#09090D` | `#F6F2E9` |
| `--bg-surface` | `#111114` | `#0B1528` | `#111117` | `#FFFFFF` |
| `--bg-elevated` | `#18181D` | `#10203D` | `#181820` | `#EFEAE0` |
| `--bg-input` | `#0B0B0E` | `#070E1C` | `#0C0C10` | `#FFFFFF` |
| `--border-subtle` | `#2A2A32` | `#1C355E` | `#282834` | `#CFC8BA` |
| `--border-strong` | `#4A4A58` | `#335C99` | `#46465A` | `#0A0A0C` |
| `--text-primary` | `#F8F8FA` | `#F2F7FF` | `#F8F8FA` | `#0A0A0C` |
| `--text-secondary` | `#D4D4DC` | `#C7DAFA` | `#D4D4DF` | `#27272F` |
| `--text-muted` | `#9A9AA8` | `#87A8DB` | `#9A9AAC` | `#52525E` |
| `--pk-faction` | `#E60012` | `#0066FF` | `#E60012` | `#B3000F` / `#004ED6` |
| `--pk-faction-strong` | `#C40010` | `#004ED6` | `#C40010` | `#B3000F` / `#004ED6` |
| `--pk-faction-ink` | `#FFFFFF` | `#FFFFFF` | `#FFFFFF` | `#FFFFFF` |
| `--pk-shadow-ink` | `#000000` | `#02060F` | `#000000` | `#0A0A0C` |
| `--accent-red` | `#FF3B4E` | `#FF6B7A` | `#FF3B4E` | `#B3000F` |
| `--accent-blue` | `#00D8FF` | `#00E5FF` | `#00D8FF` | `#004ED6` |
| `--accent-emerald` | `#00D68F` | `#00D68F` | `#00D68F` | `#065F46` |
| `--accent-amber` | `#FFE600` | `#FFB800` | `#FFE600` | `#92400E` |
| `--tag-on-accent` | `#08080A` | `#050A14` | `#08080A` | `#FFFFFF` |

All primary CTA fills (`#C40010`, `#004ED6`, `#047857`) achieve `>= 5.3:1` with `#FFFFFF` text; all bright dark-mode tag pills (`#FF3B4E`, `#00E5FF`, `#00D68F`, `#FFE600`) pair with `#08080A` dark ink (`>= 5.5:1`).

## 4. Component Transformation Map

1. **Shell (`TopBar`, `ScenarioSidebar`, `App`)**:
   - `App.tsx` sets `data-faction` on the root shell (`'red'` | `'blue'` | `'clash'`), triggering smooth Crimson <-> Cobalt atmospheric shifts!
   - `TopBar`: stark solid ink bar with diagonal faction ribbon accent, parallelogram mode tabs (`.pk-parallelogram`), crisp uppercase `Barlow Condensed` brand wordmark (`AGENT // RANGE`) with angled badge, high-contrast Mock/LLM & Language/Theme switches.
   - `ScenarioSidebar`: sharp angular level rows with left faction slash indicator (`3px` crimson/cobalt bar), monospace level codes (`M1-1`), bold rectangular status stamps instead of round pills, clean hairline separators.
2. **Workspaces (`RedTeamArena`, `BlueTeamLab`)**:
   - Zero card-inside-card soft rounded blobs: crisp 1.5px-bordered sharp panels (`2px`-`4px` radius) with `.pk-hard-shadow`, slanted graphic section headers (`.pk-ribbon`), and unmistakable high-contrast `BREACHED` / `ALL CLEAR` verdict stamp banners (`.pk-stamp-enter`).
   - Trust Boundary panels use bold striped/clipped header bars (`TRUSTED VICTIM PROMPT [LOCKED]` vs `UNTRUSTED ATTACK SURFACE [EDITABLE]`) while keeping textarea content 100% horizontal and crisp.
3. **Inspectors (`AttackChainGraph`, `TraceInspector`, `SandboxDiffViewer`)**:
   - Right Inspector uses crisp angular tab bar, sharp left-rail event cards, and kinetic editorial SVG graph styling (clipped chamfered node polygons, bold angled kind-tags, crisp dark/light obsidian & paper palettes in `attackGraph.ts`).
4. **War Room, Overview, Radar & Poster (`WarRoomArena`, `WarRoomTrajectoryChart`, `OverviewRadar`, `MasteryPosterModal`, `posterGenerator.ts`, `CustomLevelStudio`)**:
   - Dedicated 5th TopBar `War Room` tab (`#FFE600` / `#08080A` dark clash cutout, `#0A0A0C` / `#FFE600` light clash cutout) pairing split Red Offense vs Blue Defense round cards, pure SVG co-evolution trajectory charts, and surgical patch diff chips alongside the shared ScenarioSidebar and 3-tab Right Inspector.
   - Kinetic 8-axis radar chart with sharp dark/white contrasting rings, crimson offense & electric cobalt defense overlapping shards, and high-contrast dual-theme editorial shareable posters (landscape `1200x675` & portrait `900x1200`).

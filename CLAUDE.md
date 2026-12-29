# CLAUDE.md — Folio Design Engine

Local-first YAML design engine, LLM-first. LLM writes intent → engine expands + renders →
editor = GUI over the YAML. **The `.design.yaml` file IS the product**; canvas = view only.

Docs index: docs/README.md. Read on demand: ARCHITECTURE (module map) · TOOLS + MCP (tools) ·
DESIGN (payload) · MOTION · EDITOR · DEPLOYMENT · BACKLOG (the ONE list of open work —
delete a row when it ships).

## 0. Rules

(Code comments cite §0.3 and §0.4 — keep those numbers.)

**Output** — dense: no filler, no hedging; tables/bullets > prose. Never compress code, paths, commands.

**Agents** — NEVER spawn sub-agents (no Agent/Task, forks, workflows), any purpose. They burn tokens.

**Git** — work on `main`, commit + push directly. No branches; PRs only when asked.
Never `--no-verify`, never `--force` without approval. Push retry ≤4×.

**Writing code** — ≤150 lines per response: skeleton first, then fill section by section.

### 0.3 TypeScript
```
✓ strict · explicit return types on public functions · errors handled on every async call
✓ src files ≤700 lines (eslint enforces) → split into siblings; the original = facade
✓ edit the real sibling, NOT the facade · tests written alongside code
✗ any (use unknown + narrow) · ✗ non-null `!` · ✗ console.log (src/utils/debug.ts)
✗ TODO/FIXME · ✗ unused code · ✗ style string blobs (block animation)
✗ Math.random() / Date.now() in render path (seed with layer id)
```

**Never at runtime** — React/Vue/jQuery/Lodash/axios/Bootstrap/CDN.

### 0.4 Design principle — model-led, math-backed

The MODEL designs, the engine assists.
```
✗ canned layouts, style recipes, template stamping — they make every output the same
✓ engine owns SPATIAL correctness: geometry, alignment, spacing, fit, overflow, balance
✓ model owns aesthetics: position, hierarchy, color, type, composition
✓ MCP validates, expands, fits, hints — never replaces the model's judgment
```
Litmus: change makes outputs more uniform → wrong. Gives the model better spatial tools → right.
MCP surface stays at **21 tools**: new capability = an `op`, a field or a guide section.

## 1. Stack + map

TypeScript · bun --smol runs servers straight from `src/` (no build) · Vite builds the editor only ·
SVG-in-HTML, vanilla TS · js-yaml · resvg (raster) · ffmpeg (video) · Vitest · Playwright.

```
src/mcp/        http-server.ts (entry) · tier{1,2,3}/registry.ts (schemas) · dispatch.ts (ops)
                engine-finalize-* (rescue passes) · engine/{motion,asset,diagnose}-* · engine/guide.ts
src/schema/     parse · validate · types      src/engine/     tokens · shorthand · components
src/renderer/   YAML → SVG                    src/animation/  easing · keyframes · timeline · clips
src/export/     PNG · PDF · PPTX · video      src/editor/ + src/ui/   editor app · panels
src/report/     interactive reports           src/scripting/  formulas · script layers
```

## 2. Commands

```
npm run lint && npm run typecheck && npx vitest run      before every push
docker cp src/. folio:/app/src/ && docker restart folio  deploy server code
docker commit folio folio:latest                         BEFORE any container recreate
```
Editor change → dist rebuild (check `free -h`; ~3 GB heap). Details: docs/DEPLOYMENT.md.

## 3. Done means

```
✓ zero TS errors · lint clean · unit + E2E passing · CI green
✓ coverage: token-resolver 98 · schema 95 · renderer 90 · MCP 90 · export 85 · overall >80 (%)
✓ bundle <5% / perf <10% regression
```
Perf targets: cold start <1s · first render <100ms (50 layers) · drag <16ms ·
PNG 1080×2 <3s · Monaco <500ms · bundle <500KB gzip · memory <50MB (50L), <150MB (200L).

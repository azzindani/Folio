# TOOLS.md — Folio MCP Tool Reference

> Complete reference for all **21 MCP tools**, grouped by tier. For the protocol,
> workflows, and shorthand see [MCP.md](MCP.md). Source of truth: `src/mcp/tier{1,2,3}/registry.ts`
> (schemas), `src/mcp/dispatch.ts` (op routing) and `src/mcp/handlers.ts` (`ALL_HANDLERS`).

**Consolidated surface.** The tool count was trimmed 50 → 21 so models stop
fixating on a handful and the long tail stays discoverable. The hot core-loop
tools stay 1:1; the long tail is folded into **multiplexed tools** that take an
`op` discriminator. No capability was removed — every former tool maps to one
`op` (engine functions + their tests are unchanged; see `dispatch.ts`).

**Conventions used below**
- **Req** = required arguments. **Opt** = notable optional arguments. Multiplexed
  tools always require `op`; per-op required args are noted inline.
- `project_path` accepts a **bare name** (`"launch"`) — the engine places it under
  `FOLIO_PROJECTS_DIR`. Most tools accept a `project_path` alongside a relative
  `design_path` so you needn't pass absolute paths. **Never** build `/home/...` paths.
- Write tools snapshot to `.mcp_versions/` before touching disk and return a
  `next_action` baton (call it next). Many return a tokenized `open_url`.

| Tier | Tools | Count |
|---|---|---|
| 1 Foundation | get_engine_guide, enrich_brief, create_project, **manage_design**, **themes**, **tasks** | 6 |
| 2 Compose | create_design, add_layers, **edit_layer**, append_page, patch_design, seal_design, extract_reference | 7 |
| 3 Output + Advanced | render_preview, diagnose_design, export_design, open_in_editor, **templates**, **report**, **presentation**, **animation** | 8 |

**Multiplexed tools (bold) — every `op`**

| Tool | ops |
|---|---|
| `manage_design` | list · browse · inspect · rename · duplicate · move · delete · resume · gallery · asset_add · asset_process · asset_list · asset_delete · asset_move · asset_read · asset_write · asset_search · asset_fetch · asset_promote · icon_search · get_spec · resize · reframe · tokens · lineage · restore · style_history · measure · duplicate_page · master |
| `themes` | list · apply · packs |
| `tasks` | create · list · resume · execute · save_recipe · run_recipe · recipes |
| `edit_layer` | add · update · remove · align · move · scale · patch_spec · shape · split_text · detach |
| `templates` | list · slots · inject · export · save_component · components · batch |
| `report` | generate · customize · bind_data · validate · export · formula · debug |
| `presentation` | create · customize · export · remote · collab |
| `animation` | presets · storyboard · sequence · track · motion · motion_path · text · wiggle · camera · morph · precomp · link · parent · null · motion_blur · markers · span · retime · loop · drive · depth · keyframe · frame · preview · timeline · lint · clear · export · export_status · scene · audio · video · beats · captions |

---

## TIER 1 — FOUNDATION (6)

Guidance, project setup, design/library management, theming, multi-page tasks.

### `get_engine_guide`
Load an engine guide section (default `quick_ref`, ~200 tokens). Sections: quick_ref, shorthand, layers, workflow, reference, assets, style, motion, source, craft, anti_slop, color, type, ux_laws, a11y, marks.

### `enrich_brief`
**START HERE for a short/vague prompt.** Turns a one-line idea into a rich content plan (preset + block/field outline; for a carousel, a per-page arc with one shared palette). Returns research queries for factual topics. → then create_design / `tasks {op:create}` + add_layers / append_page.
- **Req:** `prompt`. **Opt:** `type`, `variant` (only for explicit N-options).

### `create_project`
Create a project (dir structure, default theme, project.yaml).
- **Req:** `name`. **Opt:** `path` (bare name), `theme` (default editorial-cream), `canvas`.

### `manage_design`  ·  *op-multiplexed*
Find, inspect and manage designs + the whole library. **Req:** `op`.
- `list` (req project_path) — designs in one project.
- `browse` — the whole library across projects; filter `search`/`type`/`project`, `sort`, `limit`, `include_links`. Read-only.
- `inspect` (req design_path; `page_id`) — layer IDs/types/z-order/positions. Read-only.
- `rename` (req design_path, new_name) — display name only; file path unchanged.
- `duplicate` (req design_path, new_name) — copy with a new UUID.
- `move` (req design_path, target_project) — move the file to another project.
- `delete` (req design_path) — move to the project `.trash/` (recoverable).
- `resume` (req design_path) — read carousel generation state.
- `gallery` — build `library.html` (thumbnails + search); `output_path`, `max_thumbnails`, `search`, `type`.
- `lineage` (req `design_path`; `limit`) — **a design's append-only history**: every change with the tool that made it, an args hash, before/after content hashes, byte sizes and duration. Recorded in `writeYAML` — the single point every design write passes through — so coverage is *structural*: no tool can forget to log, because no tool does the logging. The reply states that scope every time. **Chain breaks** are the real value: a record whose `before` ≠ the previous `after` proves the file was changed outside the tool surface (editor, restored snapshot, sync). Never pruned — a capped audit log is the partial-receipt bug again. Every record is flagged `restorable`.
- `restore` (req `design_path`; `to`, `dry_run`) — **take a change back.** Every mutating tool snapshots before it writes, so ~20 previous states sit in `.mcp_versions/`; this is the only way to read one back, and the reason `heal`/`tokens`/`resize` are safe to attempt unattended. No `to` lists the restore points. Addressing is by **content**: a snapshot is used only when its bytes hash to what that change recorded as its result, so the reply reports `verified:true` — and a pruned state fails loudly, naming the seqs that survive, instead of restoring a neighbour. The rollback is **appended** to the history as its own change and rewrites nothing, so restoring forward again works. Bytes go back verbatim (`writeRaw`) — re-dumping the YAML would change the hash and break the check.
- `style_history` (req `project_path`; `style_seed`, `novelty`, `design_path` to exclude, `limit`) — **what this project already looks like.** Reads every prior design as a STYLE signature — structure (preset + block kinds), composition (columns / vertical band / anchor), palette (ground tone-temperature, accent family, hue count), type scale — with the copy stripped out, because two designs matching on all four ARE the same design with different words. Reports the settled **trait**, not the coarse axis: "6 of 6 are dark-neutral" is actionable where "palette has settled" is also true of a set that changes its accent every time. A trait only counts as evidence when the design could have **chosen** it: for a page that is one full-bleed preset the engine fixes the column measure (always `111`) and the ink centroid (always centre), so both are withheld and named in `not_evidence` rather than silently dropped — otherwise a maximally-varied project reports the same settled list as four designs differing only in their copy, and every seed sends the model to vary something a preset cannot vary. Hand-composed layers get their vote in both back. `novelty` 0 = match the house (a SET is meant to look like a set) · 1 = vary one trait (default) · 2 = vary every settled trait; `style_seed` picks WHICH trait deterministically, so the same seed asks for the same departure twice. `unused` lists readings this project has never produced — coverage of its own catalogue, never a shortlist. `seed_check` compares designs that recorded a `style_seed` (create_design stores it on `meta`): a pair made under different seeds that still signs as one design proves the departure was not taken. It names the trait with room in it and **never the look to put there** (§0.4).
- `tokens` (req `design_path`; `set`, `dry_run`) — **a design's palette by ROLE, not by literal.** Read it for bg/accent/text/muted/card_fill/panel plus how many layers depend on each. `set:{accent:"#0EA5E9"}` and the whole design follows: every preset naming that role is patched at its SPEC and rebuilt, so tints, rules and scrims **derived** from the colour recompute — the thing a hex find-and-replace cannot do. Layers with no spec can only have the old value swapped; the reply counts them. This is what makes recolouring mean something (`themes {op:"apply"}` sets the project default and never touches a design's baked colours).
- `resize` (req `design_path`, `width` and/or `height`; `dry_run`) — **the customize twin for `create_design`'s shape.** A preset carrying a spec is REBUILT for the new canvas (a real re-layout at the new proportions); everything else is uniformly scaled and centred, never stretched. Turns a 1080×1080 poster into 1080×1350 without rebuilding it. Says plainly when nothing carried a spec and scaling was all it could do.
- `get_spec` (req `design_path`; `page_id`, `layer_id`) — read back the SPECS the design was authored from, not its expanded output. A preset stores the intent that built it (`{type:"sections", title, blocks:[…], accent}`) beside the ~30 layers it generated, so a later session evolves the page instead of rebuilding it. The sparse view: read it, then `edit_layer {op:"patch_spec"}`. Hand-placed layers have none and need none.
- `icon_search` (`query`, `limit`) — look a bundled icon name UP instead of guessing. An unknown name renders as a blank fallback circle you cannot see. No query → the total + a starter set by kind; a query → ranked names, whether the name you hold `resolves_to` a real glyph, and concept bridging (`cargo` → package, truck). Never returns an empty list. Icons take the layer `color` (`currentColor` by default) — set it on a dark canvas.

**Assets** (project store + shared library; `lib/…` paths resolve from any project)
- `asset_add` (req project_path, name, `data` or `source_path`) — store a file; `process` runs pixel work on the way in. Returns size, dominant colours and a ready image-layer stub.
- `asset_process` (req project_path, asset_path, process) — run a pixel recipe on a stored asset into a new PNG. Recipe: guide section `assets`, [MOTION.md](MOTION.md).
- `asset_list` (req project_path; `scope`, `search`, `kind`, `folder`) — what this project can use, with size, colours, luminance and alt. Run before `asset_search`.
- `asset_search` (`what` = photo·illustration·diagram·icon·font·logo·sound·music·clip) — openly licensed sources; nothing downloaded.
- `asset_fetch` (req project_path, ref) — download one result into the shared library with its licence recorded.
- `asset_read` / `asset_write` — read a stored text asset (or a clip, as one storyboard image); write a brief, notes or CSV to `assets/docs/`.
- `asset_move` · `asset_promote` (project → shared library, designs repointed) · `asset_delete` (to `.trash/`).

**Pages, frames and text**
- `reframe` (req design_path, `aspect` or width+height) — the same piece in another frame, as a new design with its blocks re-seated.
- `measure` (req text or spans, font, size — or design_path + layer_id) — real line breaks, widths and height before you place text.
- `duplicate_page` (req design_path, page_id; `rename_ids`) — copy a carousel page right after itself.
- `master` (req design_path; `below`, `above`, `skip`) — elements every page shares, stamped as locked groups; `{page}` / `{pages}` in text.

### `themes`  ·  *op-multiplexed*
**Req:** `op` (`project_path` req for list/apply, NOT packs).
- `list` — themes in project.yaml + available builtins.
- `apply` (req theme_id) — set the project default theme (lazily seeds a builtin). Does **not** recolor a design — use `patch_design {path:"recolor"}` for that.
- `packs` — read-only editor catalog packs. `id` ALONE looks the pack up across all three kinds (you rarely know which kind an id belongs to). Omit both → the three kinds + counts. `kind:"palette|type|effects"` (+ `search`) → filtered listing with values inline. `+id` → one pack's full values: palette→hexes, type→heading/body/mono families, effects→effect keys. Needs no project.

### `tasks`  ·  *op-multiplexed*
Multi-page carousel/deck planning, and chains of calls run as one. **Req:** `op`.
- `create` (req project_path, task_name, brief, pages:[{label,hints}]) — plan + scaffold; returns the first append_page baton.
- `list` (req project_path) — task files + progress.
- `resume` (req task_path) — exact next tool call after a context reset.
- `execute` (req steps; opt dry_run) — a chain of Folio calls in ONE call (`src/mcp/engine/task-execute.ts`). Each step `{tool, args, as?}` runs in-process through the same handler map as its own MCP call (JSON-string decoding, required args, path normalisation, a lineage record per write). A later step reads an earlier reply with `${name.field}` (`${name.list.0.id}` indexes; a string that is only a ref keeps its type; every step is also `${stepN}`). `{recipe, params}` runs a saved recipe inline (≤4 deep, loops refused with the path named); `{for_each: list | "${ref}", item, do:[steps]}` runs its body per item with `${item}` and `${index}`. The chain is checked whole first (unknown tool, ref to a later step, duplicate name) and stops at the first failure, naming the step, with every reply so far — earlier changes stand. ≤50 steps / items.
- `save_recipe` (req recipe, steps; opt description, params) — keep a chain under a name in the SHARED library (`<projects>/.library/recipes/<name>.recipe.json`, `task-recipes.ts` + `recipe-store.ts`); `params:{name:"what it is"}` declares what varies, read as `${params.name}`; a step reading an undeclared param, or a recipe running itself, is refused at save. A second save is the next version.
- `run_recipe` (req recipe; opt params, dry_run) — run it in one call; a missing param is asked for by its description.
- `recipes` — the saved recipes with their params.

---

## TIER 2 — COMPOSE (7)

Design lifecycle + layer composition/editing + reference matching.

### `create_design`
Create a design + clickable editor `open_url`. type=poster → next is add_layers; type=carousel → next is append_page.
- **Req:** `project_path`, `name`. **Opt:** `type`, `width`, `height`, `theme_ref`.

### `add_layers`
Compose a poster (or one carousel page) in one call via `layers_shorthand`. **Prefer a preset** (event / feature_grid / sections / editorial / versus / timeline / pricing / flow) over hand-placing. The tool description carries the full design guidance.
- **Req:** `design_path`. **Opt:** `page_id`, `layers`, `layers_shorthand`, `task_path`.

### `edit_layer`  ·  *op-multiplexed*
Single-layer edits (use add_layers for bulk). **Req:** `op`, `design_path`. Pass `page_id` to scope to one carousel page.
- `add` (req layer) — add one layer.
- `update` (req layer_id, props) — merge props.
- `remove` (req layer_id).
- `align` (req layer_ids, operation = left|right|top|bottom|center_h|center_v|distribute_h|distribute_v|snap_grid; `grid`) — the fix for diagnose_design misalignment.
  Moves go through `translateSubtree` (`src/mcp/engine/layer-transform.ts`): a group's children, a path's `d`, a polygon's `points` and a line's endpoints are ABSOLUTE, so moving only the box used to leave the drawing behind while the reply said aligned. A target inside another target moves with it, once.
- `move` (req layer_id|layer_ids + one of `dx`/`dy`, `x`/`y` = the block's new top-left, `to` = center|center_h|center_v on the canvas) — moves the selection **as drawn**, as one block (`src/mcp/engine-transform-tools.ts`). The block is measured by `drawnBox`: a group is where its children draw, not its declared box (a preset group claims the whole canvas). The revise step after `diagnose_design review:true` names the empty area or the off-centre weight. Found live: a revision that moved a group left its children behind.
- `scale` (req layer_id|layer_ids + `factor` | `width` | `height` = the size the block should draw at; `anchor` center|top_left|top|top_right|left|right|bottom_left|bottom|bottom_right) — `scaleSubtree` about the anchor: boxes, endpoints, paths, polygons and the lengths with them (font size, stroke, radius, gap). Both reply `before`/`after` boxes and snapshot first. A layer NAMED inside a LOCKED group is edited like any other and listed under `in_locked_group` (as are update, remove and align) — the lock keeps the engine's heal passes and whole-page ops off the group, not a named edit.
- `patch_spec` (req layer_id, changes; `dry_run`) — **edit a preset's intent and re-render it in place.** A preset group is ~30 generated layers; changing "three blocks not five" or the accent is one call here instead of thirty edits or a rebuild. Objects merge key by key, arrays replace wholesale, `null` deletes. Read the current spec with `manage_design {op:"get_spec"}` first. Regenerating discards direct edits to the generated children — it warns before it does, and `dry_run` shows the diff.
- `shape` (`shape_op` = offset|outline_stroke|blend) — path operations. `split_text` (req layer_id, `by`) — one text layer into chars, words or lines.
- `detach` (layer_id|layer_ids, page_id) — bake a rule (formula, gallery, motion rule) into what it draws, for hand editing.

### `append_page`
Add ONE page to a carousel (raw `layers_shorthand` or `template_ref`+`slots`). Repeat until `next_action.remaining==0`, then seal_design. Keep ONE palette + heading font across pages. An existing `page_id` + `replace:true` overwrites that page IN PLACE (order + other pages untouched) — the way to fix one deck page; without `replace` it renames to `<id>-2`.
- **Req:** `design_path`. **Opt:** `page_id`, `label`, `template_ref`, `slots`, `layers`, `layers_shorthand`, `task_path`, `replace`.

### `patch_design`
Edit a sealed design via dot-path selectors (e.g. `layers[3].style.color`); `dry_run` first. Recolor in one selector with `{path:"recolor", value:{"#OLD":"#NEW"}}`.
- **Req:** `design_path`, `selectors`. **Opt:** `dry_run`.

### `seal_design`
Finalize a design (poster: after add_layers; carousel: after the last append_page). → next is export_design. Edit a sealed design via patch_design / edit_layer.
- **Req:** `design_path`.

### `extract_reference`
Turn a reference (Canva export/screenshot/SVG) into a role-mapped palette + recommended canvas + composition brief. Pass observed `colors:[…]` and/or a `data:`/local `image`.
- **Opt:** `colors`, `image`, `project_path`, `name`.

---

## TIER 3 — OUTPUT + ADVANCED (8)

Inspect/preview, export, editor link, and the four advanced subsystems folded one-each into a multiplexed tool.

### `render_preview`
Render to a PNG returned INLINE so you can SEE the design (no file). Pair with diagnose_design.
- **Req:** `design_path`. **Opt:** `page_id`, `scale`, `max_edge`, `full`, `changed_only`.
- **Cost:** downscaled to a **960px longest edge by default** (~¼ the image tokens of a full render) — enough to judge layout, overlap, hierarchy and colour. The response quotes `pixels` + `est_image_tokens` so a verification loop can be budgeted. `full:true` (or an explicit `scale`) opts into full resolution; use it to read fine copy.

### `diagnose_design`
Troubleshooter — off-canvas, collisions, misalignment, tiny/low-contrast text, missing background, weak hierarchy. Run before seal_design.
- **Req:** `design_path`. **Opt:** `page_id`, `heal`, `max_rounds`, `dry_run`, `review`, `gate`.
- **`review:true` MEASURES how each page spends its canvas** (`src/mcp/engine/layout-review.ts` + pure `layout-measure.ts`). Each page renders twice at 480 px — the ground alone (full-bleed fills at the bottom, a preset's own backdrop included) and the whole page — and the difference is what a viewer sees on top of the ground, whatever the layer types. Per page: `ink` (share painted), `occupied` (share the content spans, gaps under a 40 px cell included), `content_box` + margins, `empty` (up to three largest empty rectangles, px + share), `balance` (centre of visual weight, offset from centre, left/right + top/bottom split), `thirds` (3×3 occupancy), `components` (largest parts on the canvas and their share — containers opened), `type_scale`, and `notes` for the facts a viewer notices (one empty area ≥20%, weight ≥8% off centre, a content-bearing part ≥40% of the canvas, content spanning <60% of the width). Numbers and places only — no fixes, no taste (§0.4). Off-canvas clips are culled first (the resvg abort). A page that MOVES also gets `motion` (`layout-review-motion.ts`): each shot (its markers, or the whole piece) posed at its rest — the moment the lint judges it (`shotRests` in motion-lint.ts) — and measured like a still (`ink`, `occupied`, `empty`, `balance`, notes), with `rest_ms` (lint's rest: a slow drift does not break it), `still_ms` (nothing moving at all) and `framing_px` (world px across the camera's frame). Time notes: shots never still for 1 s, and ≥60% of shots framed at one size (the slide-deck-scrolled smell). A camera world's authored frame is its top-left, so its `motion.shots` are what the viewer sees; up to 16 shots, one rasteriser batch per page. Each review is kept in `.mcp_versions/<name>.review.json` (`layout-review-compare.ts`): the next `review:true` answers `since_last` per page — deltas of `ink`, `occupied`, `empty_max`, `weight_off` (distance of the weight from centre) and the note KINDS `resolved` / `new` (a note's numbers change with every edit, its kind — empty_area, weight_across, oversized:<id>, `<shot>/never_still` … — does not). Pages not reviewed keep their baseline. The loop: review → `edit_layer move/scale` → review. Found live: a 1920×1080 video's dead space and an off-centre closing card were caught by the user, never by a check.
- **`heal:true` makes it a LOOP** — diagnose → fix → re-diagnose, until clean or until a pass fixes nothing (progress is the stop condition, not a round count). Repairs **spatial correctness and legibility only**: a preset whose content left the canvas is re-laid out *from its stored spec* at the size it actually has, stranded layers come back on-canvas, sub-14px text is raised, a missing ground is filled, invisible text re-lit, positionless layers flowed.
- It **never** touches palette, hierarchy, composition or copy — those return as `for_you_to_judge`, because a loop that re-made aesthetic calls would converge every design on one look (CLAUDE.md §0.4). The reply keeps three lists apart: `fixed`, `could_not_fix` (allowed but impossible — usually too much content), and `for_you_to_judge`.
- The **visual half is the model's**: heal fixes what geometry can prove, then `render_preview` and look. Full loop: compose → heal → preview → look → `patch_spec` → repeat.
- **`design_echo` / `design_duplicate`** — the new design is a design this project already holds, under another name. Always a *suggestion*, never an error: the engine can see that two designs match but not whether that was the brief, and a lint that calls a deliberate set a defect is the diagnose-that-lies bug in a new costume. Suppressed when lineage proves the copy was deliberate (`duplicate`/`batch`). Not in heal's repairable set — the fix is a different design, and choosing one is yours. `manage_design {op:"style_history"}` shows the whole project's pattern.

### `export_design`
Export to SVG, PNG, PDF (true vector, selectable text), HTML or PPTX. A carousel exports one file per page. For an interactive report use `report {op:export}`; for a presentation/video use `presentation {op:export}` / `animation {op:export}`.
- **Req:** `design_path`, `format`. **Opt:** `output_path`, `scale`.
- **PDF is per-page:** one slide that fails to render becomes a blank sheet and the response returns `status:"partial"` + `failed_pages` — a deck no longer loses seven good pages to one bad one. Only an all-page failure errors.

### `open_in_editor`
Tokenized editor URL (live-refreshes). create_design/append_page/seal_design/export_design already return this as `open_url`.
- **Opt:** `design_path`, `editor_url`, `page`.

### `templates`  ·  *op-multiplexed*
Built-in template catalog (432 templates) + reusable components. **Req:** `op`.
- `list` — browse the catalog; `search`/`tag`/`limit`. Feed a returned id to `slots`/`inject`.
- `slots` (req template_path = path OR built-in id) — list injectable slots.
- `inject` (req template_path, slots) — fill slots → a new .design.yaml.
- `export` (req design_path) — turn a design into a `.template.yaml` skeleton.
- `save_component` (req design_path, layer_ids, component_name, project_path; `auto_slots`) — extract a **reusable** `.component.yaml` + replace with an instance. Every text layer becomes a named `{{slot}}` with its current copy as the default, so one saved part gives N instances with different content — that is what makes it a component rather than a copy-paste. `auto_slots:false` freezes the copy.
- `components` (req project_path) — **what the project can compose from**: each saved component with its id, slots, variants and layer count. Without it the store was write-only, which is why 0 of 267 designs ever used one.
- `batch` (req project_path, template_id, slots_array) — N designs from one template. `template_id` accepts a **built-in catalog id** (same as `inject`), a project `.template.yaml` id, or a design name to clone.

### `report`  ·  *op-multiplexed*
Interactive data-report subsystem (type:report). **Req:** `op`.
- `generate` (req project_path, name, pages) — scaffold; `layout:"flow"` = responsive 12-col dashboard (`accent`, `font_heading`, `font_body`).
- `customize` (req `design_path`, `changes`; `dry_run`) — **restyle in place instead of regenerating.** Merges into the report settings (layout, navigation, accent, max_width, fonts); `{width,height}` re-shapes the canvas and re-lays out every preset from its spec. Regenerating would discard everything composed since.
- `bind_data` (req design_path, datasets:[{id,rows[]}]) — attach datasets for `$data.*`/`$agg.*`.
- `validate` (req design_path) — lint chart/table/filter cross-refs before export.
- `export` (req design_path) — self-contained interactive HTML; returns `view_url` (the deliverable) + `edit_url`.
- `formula` (req design_path) — store state/data context for `=expr` bindings.
- `debug` (req formula) — evaluate one `=formula` against a context.

### `presentation`  ·  *op-multiplexed*
Slide presentations + live presenting/collab. **Req:** `op`.
- `create` (req project_path, name, pages) — scaffold a 1920×1080 deck; `transition`, `auto_advance`, `theme`.
- `customize` (req `design_path`, `changes`; `dry_run`) — **restyle or RE-SHAPE in place.** Merges presenter settings (theme, transition, auto_advance, controls, aspect_ratio); `{width,height}` re-shapes every slide — presets re-EXPAND into the new page box from their stored spec (a real re-layout, not a stretch), hand-placed layers scale and centre. How a 1920×1080 deck becomes a 1080×1350 carousel without rebuilding it.
- `export` (req design_path) — self-contained HTML presenter (transitions, keyboard nav).
- `remote` (`port`, `design_path`) — remote-clicker client JS + curl commands.
- `collab` (req design_path; `port`) — SSE file-watch server for multi-user sync.

### `animation`  ·  *op-multiplexed*
Animation timeline + motion export. **Req:** `op`, `design_path`.
- `timeline` — keyframe tracks as an ASCII timeline (`page_id` to filter).
- `keyframe` (req layer_id, keyframe:{t,x?,y?,opacity?,scale?,rotation?}) — add/replace a keyframe.
- `export` (req type = svg|html|gif|mp4|webm; `fps`, `duration` ≤2 min gif / ≤10 min mp4·webm, `page_id`, `all_pages`) — SVG/HTML written in-process; GIF streamed in-process; MP4 (H.264) / WebM (VP9) piped into ffmpeg.
- Continuous composition (one scene, many sub-sequences — [COMPOSITION.md](COMPOSITION.md)):
  - `storyboard` (req shots:[{id?, at, states:{<id>: state | "hidden" | "still" | "<preset>"}}]) — where each object is per shot → one track per layer, in/out points, a marker per shot, a time-aware lint. A state's `loop` (+ `loop_ms`) is how the layer rests: whole passes until its next change.
  - `markers` (markers:{name: time}) · `span` (layer_id|layer_ids, in, out) — named times; a layer's in/out points.
  - `precomp` (req layer_id; layer_ids, start, speed, loop_ms, duplicate) — a group on its own clock.
  - `link` (layer_id|layer_ids, to, channels, lag, factor, stagger_ms) — follow another layer's track.
  - `motion_blur` (layer_id|layer_ids, shutter, clear) — After Effects motion blur in every raster frame; replies with each layer's longest streak.
  - `parent` (layer_id|layer_ids, to, clear) — After Effects parenting: move, turn and scale with `to` about its anchor. `null` (req layer_id; x, y, width, height, layer_ids) — an invisible controller to parent to.
  - `lint` — the time-aware checks, read-only. `camera` takes `world` + region targets; every time takes `"marker±ms"` or `"layer.in|out|start|end"`.
- `motion_path` (layer_ids, path, duration, `delay`, loop, easing, auto_rotate) — travel along a curve; inside a precomp it runs on the precomp's clock.
- `retime` (at, shift_ms) — ripple edit on the scene clock. `loop` (layer_id; mode cycle|pingpong|offset) · `drive` (layer_id, channel, driver) · `depth` (depths) — loopOut, linked channels, 2.5D parallax.
- `video` (layer_id; in, out, offset_ms, duration_ms, speed, split_at, freeze, ramp, color, key, clip_transition…) — edit a clip.
- `export_status` (job_id) — progress of a background export, then its receipt.
- The rest (`sequence`, `track`, `text`, `wiggle`, `camera`, `morph`, `frame`, `scene`, `audio`, `beats`, `captions`, …) — see [MOTION.md](MOTION.md) §3.

---

See [MCP.md](MCP.md) for transport/auth/workflows and [REPORT_ENGINE.md](REPORT_ENGINE.md) for interactive reports.

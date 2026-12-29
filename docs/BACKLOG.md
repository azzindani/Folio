# BACKLOG.md — What is still open

> The one list of open work. Checked against `src/` on 2026-12-29: an item is here
> because the code does not do it. When one ships, delete its row — git and
> [CHANGELOG.md](../CHANGELOG.md) keep the history. Standing rule: the MCP surface
> stays at **21 tools**; new capability lands as an `op`, a field or a guide section.

## MCP — where an author still needs a shell

| Wanted | Would close it |
|---|---|
| The verbose schema per layer type (`corner_radius`, `stroke:{color,width}`, `circle` = `cx/cy/rx/ry`) without reading `src/schema/types/` | `get_engine_guide {section:"layers"}` covering the verbose form |
| End a camera piece framed where it began, so it loops | `animation {op:"camera", loop:true}` |
| Which segments are moving at one moment | `animation {op:"timeline", at:<ms>}` |
| Nested regions (each frame inside the last) without hand math | a geometry helper: box + ratio → nested boxes |
| A theme derived from a palette or a reference | `themes {op:"derive"}` |
| `$project.assets.*` references in a design | token-resolver support (today: a path, `lib/…`, data URI or https URL) |

## Editor

| Area | Missing |
|---|---|
| Selection | Tab / Shift-Tab to cycle layers · select same fill/stroke/type · isolation mode inside a group |
| Text | vertical text |
| Workflow | history panel · saved workspace layouts |
| Reports | view state in the URL, so a shared link reopens the same filtered view |

## Validation

- Small-model floor (Gemma 3n E4B class): never proven by a full harness run.
- Release: `package.json` is 0.1.2; everything since sits under `[Unreleased]` in the changelog.

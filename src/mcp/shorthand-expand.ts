// Folio shorthand parser — shorthand expansion, coercion & normalization. Split from shorthand-parser.ts; verbatim bodies.
import type { Layer, TextStyle } from '../schema/types';

import { shapePath, type ShapeName, type ShapeBox } from '../engine/shape-paths';

import { shStr, ShorthandLayer, expandPosition, expandFill, expandStroke, mapAlignItems, mapJustify, textTypography, chartColorFields, connectorFields } from './shorthand-helpers';
import { buildChartSpec, buildFeatureGrid, buildDecor, buildEditorial, buildSplit } from './shorthand-presets-a';
import { buildList, buildStat, buildEvent, buildSections } from './shorthand-presets-b';
import { buildPricing, buildVersus } from './shorthand-presets-c';
import { buildTimeline } from './shorthand-presets-seq';
import { buildMindmap } from './shorthand-presets-map';
import { buildDoodles } from './shorthand-doodles';
import { buildRibbonCards, buildValueList } from './shorthand-presets-cards';
import { buildNewsletter } from './shorthand-presets-news';
import { buildColumns } from './shorthand-presets-columns';
import { motifLayers } from './shorthand-background';
import { passThroughUnknown, applyFlowGrid } from './shorthand-passthrough';
import { expandEffects, shorthandTextContent } from './shorthand-fields';
import { fitPresetToBox, isFittablePreset } from './preset-fit';
import { attachAuthoredSpec } from './design-spec';
import { coerceShorthandLayers } from './shorthand-coerce';
import { keepsRule, repeatAsGallery, galleryOf } from './shorthand-repeat-rule';
import { expandTable } from './shorthand-table';

// Two things happen to every expanded layer here, and only to presets:
//
// 1. FIT — a preset sizes itself from the box WIDTH and grows down to whatever
//    height its content needs: correct for a poster, a silent clipping bug on a
//    fixed slide. When the model declared an explicit height, hold it to that.
// 2. REMEMBER — keep the spec that produced the group ON the group, so a later
//    session can patch the INTENT instead of hand-editing thirty generated
//    layers or rebuilding the page (see ./design-spec).
export function expandShorthand(sh: ShorthandLayer): Layer {
  const type = String(sh.type ?? '');
  const built = fitPresetToBox(sh, expandShorthandLayer(sh), type);
  return attachAuthoredSpec(sh, built, isFittablePreset(type));
}

function expandShorthandLayer(sh: ShorthandLayer): Layer {
  const pos = expandPosition(sh);
  const base: Record<string, unknown> = {
    id: sh.id,
    z: sh.z,
    ...pos,
  };
  if (sh.opacity   !== undefined) base['opacity']   = sh.opacity;
  const rot = sh.rotation ?? sh.rotate ?? sh.angle; // accept the CSS-style aliases models reach for
  if (rot          !== undefined) base['rotation']  = rot;
  if (sh.flip_h    !== undefined) base['flip_h']    = sh.flip_h;
  if (sh.flip_v    !== undefined) base['flip_v']    = sh.flip_v;
  if (sh.visible   !== undefined) base['visible']   = sh.visible;
  if (sh.locked    !== undefined) base['locked']    = sh.locked;
  if (sh.link      !== undefined) base['href']       = sh.link;
  const effects = expandEffects(sh as Record<string, unknown>);
  if (effects) base['effects'] = effects;
  applyFlowGrid(sh, base);

  switch (sh.type) {
    case 'rect':
      return {
        ...base,
        type: 'rect',
        fill: sh.fill ? expandFill(sh.fill) : sh.color ? { type: 'solid', color: sh.color } : undefined,
        stroke: sh.stroke ? expandStroke(sh.stroke) : undefined,
        radius: sh.radius,
      } as Layer;

    case 'circle':
    case 'ellipse':
      // 'ellipse' shares the circle path (renderer draws both as <ellipse>).
      // Without this case it fell through to default:, which drops fill/stroke
      // → every ellipse rendered fill="none" (invisible). Keep the authored
      // type so an ellipse with width≠height stays an ellipse, not a circle.
      return {
        ...base,
        type: sh.type === 'ellipse' ? 'ellipse' : 'circle',
        fill: sh.fill ? expandFill(sh.fill) : sh.color ? { type: 'solid', color: sh.color } : undefined,
        stroke: sh.stroke ? expandStroke(sh.stroke) : undefined,
      } as Layer;

    case 'text':
      return {
        ...base,
        type: 'text',
        content: shorthandTextContent(sh),
        style: {
          ...(sh.font ? { font_family: sh.font } : {}),
          ...(sh.size ? { font_size: sh.size } : {}),
          ...(sh.weight ? { font_weight: sh.weight } : {}),
          ...(sh.color ? { color: sh.color } : {}),
          ...(sh.align ? { align: sh.align } : {}),
          ...(typeof sh.line_height === 'number' ? { line_height: sh.line_height } : {}),
          ...(typeof sh.letter_spacing === 'number' ? { letter_spacing: sh.letter_spacing } : {}),
          ...textTypography(sh),
        } as TextStyle,
      } as Layer;

    case 'connector':  // renderer-side type (outside LayerType) → endpoints/arrow + bbox, cast via unknown
      return { ...base, type: 'connector', ...connectorFields(sh) } as unknown as Layer;

    case 'line': {
      // Read the EXPANDED position, not the raw shorthand fields. `pos:[x,y,w,h]`
      // never sets sh.x/sh.width, so a line authored the documented way fell all
      // the way through to the defaults and rendered at the ORIGIN, 100px long —
      // while base still carried the correct box. Everything that reasons about
      // geometry (inspect, diagnose, heal, align) reads that box, so nothing
      // could see the disagreement: the tools reported (100,800,750,0) and the
      // SVG drew (0,0)→(100,0). Found by comparing a rendered export against
      // what inspect claimed, which nine earlier sweeps had taken on trust.
      const lx = typeof pos.x === 'number' ? pos.x : 0;
      const ly = typeof pos.y === 'number' ? pos.y : 0;
      const lw = typeof pos.width === 'number' ? pos.width : 100;
      return {
        ...base,
        type: 'line',
        x1: sh.x1 ?? lx,
        y1: sh.y1 ?? ly,
        x2: sh.x2 ?? lx + lw,
        // Horizontal unless the caller names an explicit y2. A rule's box height
        // is its thickness, not a slope — sloping it would silently tilt every
        // existing rule authored as pos:[x, y, w, 2].
        y2: sh.y2 ?? ly,
        stroke: sh.stroke ? expandStroke(sh.stroke) : { color: sh.color ?? '#000', width: 2 },
      } as Layer;
    }

    case 'icon': {
      // Size to the box when the model gave one but no explicit size — a 24px
      // icon dropped in a 200×200 box reads as a stray dot. Fall back to 24.
      const boxW = typeof pos.width === 'number' ? pos.width : undefined;
      const boxH = typeof pos.height === 'number' ? pos.height : undefined;
      const boxSize = boxW && boxH ? Math.min(boxW, boxH) : undefined;
      return {
        ...base,
        type: 'icon',
        name: sh.icon ?? sh.text ?? 'circle',
        size: sh.icon_size ?? sh.size ?? boxSize ?? 24,
        color: sh.color,
      } as Layer;
    }

    case 'path':
      return {
        ...base,
        type: 'path',
        d: sh.d ?? '',
        fill: sh.fill ? expandFill(sh.fill) : undefined,
        stroke: sh.stroke ? expandStroke(sh.stroke) : undefined,
      } as Layer;

    case 'polygon':
      return {
        ...base,
        type: 'polygon',
        sides: sh.sides,
        fill: sh.fill ? expandFill(sh.fill) : undefined,
        stroke: sh.stroke ? expandStroke(sh.stroke) : undefined,
      } as Layer;

    case 'star': case 'burst': case 'seal': case 'blob': case 'wave':
    case 'arc': case 'ring': case 'donut': case 'bubble': case 'speech_bubble':
    case 'heart': case 'lightning': case 'bolt': case 'shield': case 'gear':
    case 'cog': case 'arrow': case 'cross_shape': case 'plus_shape': {
      const box: ShapeBox = {
        x: typeof pos.x === 'number' ? pos.x : 0,
        y: typeof pos.y === 'number' ? pos.y : 0,
        w: typeof pos.width === 'number' ? pos.width : 100,
        h: typeof pos.height === 'number' ? pos.height : 100,
      };
      const result = shapePath(sh.type as ShapeName, box, sh as unknown as Record<string, unknown>);
      // arc is an open stroke shape; everything else fills. Default arc/ring
      // strokes sensibly so they're visible even if the model omits a stroke.
      const isStrokeShape = sh.type === 'arc';
      const fill = sh.fill ? expandFill(sh.fill)
        : sh.color && !isStrokeShape ? { type: 'solid' as const, color: sh.color }
        : isStrokeShape ? undefined
        : { type: 'solid' as const, color: sh.color ?? '$text' };
      const stroke = sh.stroke ? expandStroke(sh.stroke)
        : isStrokeShape ? { color: sh.color ?? '$text', width: typeof sh.weight === 'number' ? sh.weight : 8 }
        : undefined;
      return {
        ...base,
        type: 'path',
        d: result.d,
        ...(result.fillRule ? { fill_rule: result.fillRule } : {}),
        ...(fill ? { fill } : {}),
        ...(stroke ? { stroke } : {}),
      } as Layer;
    }

    case 'motif':
    case 'illustration':
    case 'decoration': {
      const box: ShapeBox = {
        x: typeof pos.x === 'number' ? pos.x : 0,
        y: typeof pos.y === 'number' ? pos.y : 0,
        w: typeof pos.width === 'number' ? pos.width : 240,
        h: typeof pos.height === 'number' ? pos.height : 240,
      };
      const shr = sh as unknown as Record<string, unknown>;
      const name = shStr(shr['motif'] ?? shr['shape'] ?? shr['name'] ?? shr['variant'], 'arcs');
      const accent = (typeof sh.color === 'string' && sh.color)
        || (typeof shr['accent'] === 'string' && (shr['accent'] as string))
        || '$accent';
      const idp = sh.id ?? `motif${Math.round(box.x)}_${Math.round(box.y)}`;
      return {
        ...base,
        type: 'group',
        width: box.w, height: box.h,
        // Tag as a space-filling decoration so the ingest pipeline can drop it if
        // it lands on content (a full-width layout leaves no open side space).
        meta: { ...(base['meta'] as Record<string, unknown> | undefined), role: 'motif' },
        layers: motifLayers(name, box, accent, idp, typeof sh.z === 'number' ? sh.z : 0),
      } as unknown as Layer;
    }

    case 'image':
    case 'video': {
      const shr = sh as unknown as Record<string, unknown>;
      const out: Record<string, unknown> = { ...base, type: sh.type, src: sh.src ?? '' };
      // pass fit (was silently dropped) + the WP-1.5 photo treatments through;
      // a video's frames take the same treatments, plus its timing (`video`).
      for (const k of ['fit', 'alt', 'role', 'crop', 'mask', 'focal', 'overlay', 'frame', 'video'] as const) if (shr[k] !== undefined) out[k] = shr[k];
      return out as unknown as Layer;
    }

    case 'mermaid':
      return {
        ...base,
        type: 'mermaid',
        definition: sh.definition ?? '',
      } as Layer;

    case 'code':
      return {
        ...base,
        type: 'code',
        code: sh.code ?? '',
        language: sh.language ?? 'typescript',
      } as Layer;

    case 'math':
      return {
        ...base,
        type: 'math',
        expression: sh.expression ?? '',
      } as Layer;

    case 'group':
      return {
        ...base,
        type: 'group',
        // Found live: dropped here, so a scrolling window's rows ran out past
        // its frame — the renderer has clipped a `clip: true` group all along.
        ...(sh.clip === true ? { clip: true } : {}),
        // Route children through the full pipeline (coerce → normalize aliases →
        // infer type → ids → visible defaults), so nested layers get the same
        // small-model robustness as top-level ones.
        layers: expandShorthandLayers(coerceShorthandLayers(sh.layers)),
        // A gallery (written here, or by repeat keep:"rule") keeps its rule; its template takes the same pipeline.
        ...galleryOf(sh, t => expandShorthandLayers(coerceShorthandLayers(t))),
      } as Layer;

    // Landscape container — see shorthand-presets-columns.ts. Children go
    // through the SAME pipeline as any other nested layer, so a column can hold
    // a preset, a group or a bare shape without special-casing any of them.
    // NOT aliased to `row`/`column` — those already normalise to auto_layout
    // (see the container rewrite below), and stealing them would change what
    // existing designs mean.
    case 'columns':
      return buildColumns(sh, String(sh.id ?? 'columns'), typeof sh.z === 'number' ? sh.z : 0,
        (kids) => expandShorthandLayers(coerceShorthandLayers(kids)));

    case 'feature_grid':
      return buildFeatureGrid(sh, String(sh.id ?? 'feature_grid'), typeof sh.z === 'number' ? sh.z : 0);

    case 'editorial':
    case 'poster':
      return buildEditorial(sh, String(sh.id ?? 'editorial'), typeof sh.z === 'number' ? sh.z : 0);

    case 'split':
      return buildSplit(sh, String(sh.id ?? 'split'), typeof sh.z === 'number' ? sh.z : 0);

    case 'list':
    case 'steps':
    case 'checklist':
    case 'numbered_list':
      return buildList(sh, String(sh.id ?? 'list'), typeof sh.z === 'number' ? sh.z : 0);

    case 'stat':
    case 'metric':
    case 'big_number':
      return buildStat(sh, String(sh.id ?? 'stat'), typeof sh.z === 'number' ? sh.z : 0);

    case 'event':
    case 'flyer':
    case 'hero':
      return buildEvent(sh, String(sh.id ?? 'event'), typeof sh.z === 'number' ? sh.z : 0);

    case 'sections':
    case 'infographic':
    case 'document':
    case 'report_poster':
      return buildSections(sh, String(sh.id ?? 'sections'), typeof sh.z === 'number' ? sh.z : 0);

    case 'timeline':
    case 'roadmap':
    case 'history':
    case 'milestones':
      return buildTimeline(sh, String(sh.id ?? 'timeline'), typeof sh.z === 'number' ? sh.z : 0);

    case 'mindmap': case 'mind_map': case 'brainstorm': case 'concept_map': case 'process_cards':
      return buildMindmap(sh, String(sh.id ?? 'mindmap'), typeof sh.z === 'number' ? sh.z : 0);

    case 'pricing':
    case 'plans':
    case 'tiers':
    case 'price_table':
      return buildPricing(sh, String(sh.id ?? 'pricing'), typeof sh.z === 'number' ? sh.z : 0);

    case 'versus':
    case 'compare':
    case 'comparison':
    case 'vs':
      return buildVersus(sh, String(sh.id ?? 'versus'), typeof sh.z === 'number' ? sh.z : 0);

    case 'decor':
    case 'marble_bg':
    case 'backdrop':
      return buildDecor(sh, String(sh.id ?? 'decor'), typeof sh.z === 'number' ? sh.z : 0);

    case 'doodles': case 'scatter': case 'confetti':
      return buildDoodles(sh, String(sh.id ?? 'doodles'), typeof sh.z === 'number' ? sh.z : 0);

    case 'ribbon_cards': case 'tip_cards': case 'ribbon':
      return buildRibbonCards(sh, String(sh.id ?? 'ribbon_cards'), typeof sh.z === 'number' ? sh.z : 0);

    case 'value_list': case 'values': case 'tips_list':
      return buildValueList(sh, String(sh.id ?? 'value_list'), typeof sh.z === 'number' ? sh.z : 0);

    case 'newsletter': case 'bulletin': case 'digest':
      return buildNewsletter(sh, String(sh.id ?? 'newsletter'), typeof sh.z === 'number' ? sh.z : 0);

    case 'component':
      return {
        ...base,
        type: 'component',
        ref: typeof sh.ref === 'string' ? sh.ref : '',
        ...(sh.slots && typeof sh.slots === 'object' ? { slots: sh.slots } : {}),
        ...(typeof sh.variant === 'string' ? { variant: sh.variant } : {}),
        ...(sh.overrides && typeof sh.overrides === 'object' ? { overrides: sh.overrides } : {}),
      } as Layer;

    case 'table':
      return expandTable(sh, base);

    case 'chart':
      return {
        ...base,
        type: 'chart',
        spec: buildChartSpec(sh),
        ...chartColorFields(sh), // optional bar/track/label/value colors for hand-placed (rasterized) charts
      } as Layer;

    case 'kpi_card':
      return {
        ...base,
        type: 'kpi_card',
        label: typeof sh.label === 'string' ? sh.label : (sh.text ?? ''),
        value: (sh.value as string | number) ?? '',
        ...(sh.format ? { format: sh.format } : {}),
        ...(sh.delta !== undefined ? { delta: sh.delta as string | number } : {}),
        ...(sh.icon ? { icon: sh.icon } : {}),
        ...(sh.fill ? { background: typeof sh.fill === 'string' ? sh.fill : undefined } : {}),
        ...(sh.color ? { text_color: sh.color } : {}),
        ...(typeof sh.radius === 'number' ? { border_radius: sh.radius } : {}),
      } as Layer;

    case 'auto_layout':
      return {
        ...base,
        type: 'auto_layout',
        direction: sh.direction === 'row' ? 'row' : 'column',
        ...(typeof sh.gap === 'number' ? { gap: sh.gap } : {}),
        ...(sh.padding !== undefined ? { padding: sh.padding } : {}),
        ...(typeof sh.align === 'string' ? { align_items: mapAlignItems(sh.align) } : {}),
        ...(typeof sh.justify === 'string' ? { justify_content: mapJustify(sh.justify) } : {}),
        ...(typeof sh.wrap === 'boolean' ? { wrap: sh.wrap } : {}),
        ...(sh.fill ? { fill: expandFill(sh.fill) } : {}),
        ...(sh.stroke ? { stroke: expandStroke(sh.stroke) } : {}),
        ...(sh.radius !== undefined ? { radius: sh.radius } : {}),
        layers: expandShorthandLayers(coerceShorthandLayers(sh.layers)),
      } as Layer;

    default:
      return passThroughUnknown(sh, base);
  }
}

// The coercion half lives in ./shorthand-coerce — the shapes a model sends when
// it does not follow the documented one. Re-exported here so every existing
// import keeps working; edit the sibling, not this line.
export {
  KNOWN_SHORTHAND_TYPES, parseCompactLayer, closeJsonString, lenientParseLayers,
  CONTAINER_TYPES, FILENAME_RE, isStrayContainerLayer, pruneStrayMeta, coerceShorthandLayers,
} from './shorthand-coerce';

// Every preset `type` (plus its aliases) the expander dispatches on. Used to
// recognise a preset payload a model stuffed into a text layer (see below).

export function normalizeShorthandAliases(sh: ShorthandLayer): ShorthandLayer {
  const out: ShorthandLayer = { ...sh };
  const r = out as Record<string, unknown>;
  // Terse single-/short-char keys small models emit to save tokens
  // (p/t/f/w/h/col). Canonical key wins when already present.
  const alias = (canonical: string, ...keys: string[]): void => {
    if (r[canonical] !== undefined) return;
    for (const k of keys) if (r[k] !== undefined) { r[canonical] = r[k]; return; }
  };
  // Verbose/canonical layers nest styling under `style:{}` — the schema shape a
  // model learns from inspect_design output or the docs, then reasonably sends
  // through `layers_shorthand`. The shorthand expander reads FLAT fields, so an
  // un-lifted `style` silently DROPS every color/font/weight/align: the text
  // then defaults to a flat `$text` with one size and no accent, and the whole
  // poster reads as blank/undesigned (live blind-model failure). Lift the
  // recognized style props to the top level (an explicit flat field still wins).
  const st = r['style'];
  if (st && typeof st === 'object' && !Array.isArray(st)) {
    const s = st as Record<string, unknown>;
    const lift = (canonical: string, ...keys: string[]): void => {
      if (r[canonical] !== undefined) return;
      for (const k of keys) if (s[k] !== undefined) { r[canonical] = s[k]; return; }
    };
    lift('color', 'color');
    lift('font', 'font', 'font_family', 'fontFamily');
    lift('size', 'size', 'font_size', 'fontSize');
    lift('weight', 'weight', 'font_weight', 'fontWeight');
    lift('align', 'align', 'text_align', 'textAlign');
    lift('line_height', 'line_height', 'lineHeight', 'lh', 'leading');
    lift('letter_spacing', 'letter_spacing', 'letterSpacing', 'track', 'tracking');
    // Craft fields the text expander's typography reader also checks flat.
    for (const k of ['text_transform', 'uppercase', 'italic', 'font_style', 'text_decoration', 'underline', 'highlight', 'outline', 'outline_color', 'outline_width', 'word_spacing']) {
      if (r[k] === undefined && s[k] !== undefined) r[k] = s[k];
    }
  }
  alias('type', 't', 'preset');
  alias('pos', 'p');
  alias('fill', 'f');
  alias('width', 'w');
  alias('height', 'h');
  alias('color', 'col');
  alias('radius', 'corner_radius', 'cornerRadius', 'borderRadius');
  // `stroke_width` — the CSS spelling every model reaches for, and the one the
  // schema does NOT use: a Stroke is {color, width}. Unfolded it was dropped and
  // `stroke:"#FF3D00"` quietly took the 2px default, so an authored 14px rule
  // rendered as a hairline with no error anywhere (found on a live call). A
  // width with no colour is left alone — that is not a stroke, and inventing a
  // black line would be worse than the note saying the field went nowhere.
  const sw = r['stroke_width'] ?? r['strokeWidth'];
  if (typeof sw === 'number' && Number.isFinite(sw) && sw > 0) {
    const s = r['stroke'];
    if (typeof s === 'string') r['stroke'] = { color: s, width: sw };
    else if (s && typeof s === 'object' && !Array.isArray(s)) {
      const o = s as Record<string, unknown>;
      if (o['width'] === undefined) r['stroke'] = { ...o, width: sw };
    }
  }
  // `children` → `layers` — the UI-tree word strong models reach for. Without
  // this, nested container content is silently dropped and the model concludes
  // "nesting isn't supported". Runs at every level (expansion recurses).
  if (out.layers === undefined && Array.isArray(r['children'])) out.layers = r['children'] as ShorthandLayer[];
  // Container type aliases → auto_layout (flexbox). The model declares a
  // row/column/grid and the engine flows child positions, so it doesn't have
  // to compute coordinates for every element in a complex layout.
  const ct = typeof out.type === 'string' ? out.type.toLowerCase() : '';
  if (ct === 'row' || ct === 'hstack') { out.type = 'auto_layout'; if (out.direction === undefined) out.direction = 'row'; }
  else if (ct === 'column' || ct === 'col' || ct === 'stack' || ct === 'vstack') { out.type = 'auto_layout'; if (out.direction === undefined) out.direction = 'column'; }
  else if (ct === 'grid') { out.type = 'auto_layout'; if (out.direction === undefined) out.direction = 'row'; if (out.wrap === undefined) out.wrap = true; }
  else if (ct === 'shape' || ct === 'box' || ct === 'container') { out.type = 'rect'; }
  else if (ct === 'cards' || ct === 'card_grid' || ct === 'card-grid' || ct === 'features' || ct === 'feature-grid' || ct === 'featuregrid') { out.type = 'feature_grid'; }
  // `c` → text content
  if (out.text === undefined && typeof r['c'] === 'string') out.text = r['c'] as string;
  // `s` is ambiguous: a number is a font size, a string is an image src.
  if (r['s'] !== undefined) {
    if (typeof r['s'] === 'number' && out.size === undefined) out.size = r['s'] as number;
    else if (typeof r['s'] === 'string' && out.src === undefined) out.src = r['s'] as string;
  }
  // content (plain string or {value}) → text
  if (out.text === undefined && out.content !== undefined) {
    const c = out.content;
    if (typeof c === 'string') out.text = c;
    else if (c && typeof c === 'object' && typeof c.value === 'string') out.text = c.value;
  }
  // font_size / fontSize → size
  if (out.size === undefined) {
    const fs = out.font_size ?? out.fontSize;
    if (typeof fs === 'number') out.size = fs;
  }
  // symbol / glyph → icon name
  if (out.icon === undefined) {
    const sym = out.symbol ?? out.glyph;
    if (typeof sym === 'string') out.icon = sym;
  }
  // `name` → icon name, but only for explicit icon layers — the expanded
  // schema uses `name` for the icon, so a model reasonably puts it there.
  // Gated on type to avoid turning a stray-named rect into an icon.
  if (out.icon === undefined && out.type === 'icon' && typeof r['name'] === 'string') out.icon = r['name'] as string;
  // url / href → src
  if (out.src === undefined) {
    const u = out.url ?? out.href;
    if (typeof u === 'string') out.src = u;
  }
  // typography: lh/leading → line_height; track/tracking → letter_spacing.
  // These give real type craft (tight display leading 0.9–1.1, tracked +1.5
  // uppercase mono labels, negative tracking on big headlines).
  if (out.line_height === undefined) {
    const lh = r['lh'] ?? r['leading'];
    if (typeof lh === 'number') out.line_height = lh;
  }
  if (out.letter_spacing === undefined) {
    const ls = r['track'] ?? r['tracking'];
    if (typeof ls === 'number') out.letter_spacing = ls;
  }
  return out;
}

// Infer a layer type from the fields a small model actually provided, for when
// it omits `type` (a common failure: it emits {pos, text} and expects "text").

export function inferLayerType(sh: ShorthandLayer): string {
  // An items array is the feature_grid preset (model sent content, no type).
  if (Array.isArray((sh as Record<string, unknown>)['items'])) return 'feature_grid';
  // A layer with children is a container: auto_layout if it has layout hints
  // (direction/gap/justify/wrap), otherwise a plain group.
  if (Array.isArray(sh.layers)) {
    return (sh.direction !== undefined || sh.gap !== undefined || sh.justify !== undefined || sh.wrap !== undefined)
      ? 'auto_layout' : 'group';
  }
  if (sh.text !== undefined) return 'text';
  if (sh.src !== undefined) return /\.(mp4|m4v|mov|webm)(\?|#|$)/i.test(String(sh.src)) ? 'video' : 'image';
  if (sh.icon !== undefined) return 'icon';
  if (sh.d !== undefined) return 'path';
  if ((sh as Record<string, unknown>)['x1'] !== undefined) return 'line';
  return 'rect'; // a positioned box is the safe default
}

export const FILLABLE_SHAPES = new Set(['rect', 'circle', 'ellipse', 'polygon']);

// Give an under-specified layer visible, theme-aware styling so a small model's
// bare {pos,text} layers don't render blank (invisible black 16px text on the
// dark default theme, or an unfilled — transparent — background rect). Uses
// theme color tokens ($text/$surface) so it adapts to whatever theme is active,
// and sizes text relative to its box. Never overrides values the model gave.

export function applyVisibleDefaults(sh: ShorthandLayer, type: string): ShorthandLayer {
  const out = { ...sh };
  if (type === 'text') {
    if (out.color === undefined) out.color = '$text';
    if (out.size === undefined) {
      const h = typeof out.pos?.[3] === 'number' ? out.pos[3]
        : typeof out.height === 'number' ? out.height : undefined;
      out.size = h ? Math.max(28, Math.min(120, Math.round(h * 0.5))) : 48;
    }
  } else if (FILLABLE_SHAPES.has(type) && out.fill === undefined && out.color === undefined) {
    out.fill = '$surface';
  }
  return out;
}

export const REPEAT_CAP = 200; // backstop against a runaway repeat count

// Deep-substitute {{key}} tokens in every string field (recursing into nested
// layers) with values from a data row. Used by repeat with a data array.

export function substituteTokens(sh: ShorthandLayer, data: Record<string, unknown>): ShorthandLayer {
  const sub = (v: unknown): unknown => {
    if (typeof v === 'string') return v.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, k) => {
      const val = data[k];
      return val === undefined || val === null ? '' : String(val);
    });
    if (Array.isArray(v)) return v.map(sub);
    if (v && typeof v === 'object') {
      const o: Record<string, unknown> = {};
      for (const [k, vv] of Object.entries(v as Record<string, unknown>)) o[k] = sub(vv);
      return o;
    }
    return v;
  };
  return sub(sh) as ShorthandLayer;
}

// Expand any layer carrying `repeat` into multiple layers BEFORE normalization:
// a number → N identical copies; a data array → one copy per row with {{key}}
// tokens filled in. Copies get unique ids (<id>_1..N). Nested children repeat
// naturally because container children also flow through expandShorthandLayers.

export function expandRepeats(layers: ShorthandLayer[]): ShorthandLayer[] {
  const out: ShorthandLayer[] = [];
  for (const sh of layers) {
    if (!sh || typeof sh !== 'object' || sh.repeat === undefined) { out.push(sh); continue; }
    // keep:"rule" stores the layer once as a gallery instead of writing the copies.
    if (keepsRule(sh)) { out.push(repeatAsGallery(sh, REPEAT_CAP)); continue; }
    const { repeat, ...rest } = sh;
    const rows: (Record<string, unknown> | null)[] = Array.isArray(repeat)
      ? repeat.slice(0, REPEAT_CAP)
      : Array.from({ length: Math.max(0, Math.min(REPEAT_CAP, Math.floor(Number(repeat) || 0))) }, () => null);
    rows.forEach((row, i) => {
      // Both numeric and data repeats expose {{i}}/{{n}} (1-based index);
      // data repeats add the row's own keys, which win over the count.
      const base = substituteTokens(rest as ShorthandLayer, { i: i + 1, n: i + 1, ...(row ?? {}) });
      if (typeof rest.id === 'string') base.id = `${rest.id}_${i + 1}`;
      out.push(base);
    });
  }
  return out;
}

export function expandShorthandLayers(layers: ShorthandLayer[]): Layer[] {
  layers = expandRepeats(layers);
  // Small models frequently omit the required id/type/z on shorthand layers.
  // Rather than reject the whole call, infer type from the fields, auto-assign
  // a unique id, default z to stacking order, and apply visible theme-aware
  // styling — so the design still renders with content instead of blank.
  const seen = new Set<string>();
  for (const l of layers) if (l.id) seen.add(l.id);
  return layers.map((raw, i) => {
    // Map verbose-schema aliases (content/font_size/symbol/url) onto the
    // canonical shorthand fields before inferring type or applying defaults,
    // so inference sees `text`/`icon`/`src` and the model's content survives.
    const sh = normalizeShorthandAliases(raw);
    const type = sh.type ?? inferLayerType(sh);
    let id = sh.id;
    if (!id) {
      let n = i + 1;
      id = `${type}_${n}`;
      while (seen.has(id)) { n++; id = `${type}_${n}`; }
      seen.add(id);
    }
    return expandShorthand(applyVisibleDefaults({ ...sh, id, type, z: sh.z ?? i }, type));
  });
}

// Every shorthand key the expander understands — canonical fields plus the
// aliases normalizeShorthandAliases maps. A key outside this set is silently
// ignored on expansion, so diagnoseShorthandKeys flags it for the model.

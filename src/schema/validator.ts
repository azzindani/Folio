import type { Layer, DesignSpec, Fill, BaseLayer } from './types';

export interface ValidationError {
  severity: 'error' | 'warning';
  path: string;
  message: string;
}

// Keep in sync with LayerType in src/schema/types.ts. The renderer accepts
// `ellipse`/`polyline` as aliases for circle/path; `particle` is a real
// layer type added in Phase 4. Validator drift here = silent rejection of
// otherwise-valid designs in export_design.
const VALID_LAYER_TYPES = new Set([
  'rect', 'circle', 'ellipse', 'path', 'polygon', 'polyline', 'line',
  'connector', 'background', 'backdrop',
  'text', 'image', 'video', 'icon', 'component', 'component_list',
  'mermaid', 'chart', 'code', 'math', 'group',
  'qrcode', 'auto_layout',
  'interactive_chart', 'interactive_table', 'rich_text',
  'kpi_card', 'map', 'embed_code', 'popup', 'particle',
  'button', 'tabs', 'accordion', 'filter_bar', 'toggle',
  'tooltip', 'callout', 'progress', 'script', 'table',
]);

const VALID_FILL_TYPES = new Set([
  'solid', 'linear', 'radial', 'conic', 'noise', 'pattern', 'image', 'multi', 'none',
]);

const VALID_PATTERN_NAMES = new Set([
  'dots', 'dot_grid', 'grid', 'graph_paper', 'isometric', 'stripes',
  'diagonal_stripes', 'crosshatch', 'checkerboard', 'chevron', 'zigzag',
  'triangles', 'waves', 'scallop', 'plus', 'cross', 'scatter', 'confetti',
  'halftone', 'blueprint', 'carbon', 'houndstooth', 'brick',
]);

/**
 * Text style keys that do NOTHING when written at layer level.
 *
 * renderText reads typography from `layer.style`, and normalizeTextLayer lifts
 * only the SHORT aliases from the layer itself — font, size, weight, color, lh,
 * track. So `size: 64` on the layer works while `font_size: 64` on the layer is
 * dropped, and the design renders at the 16px default with no error anywhere.
 * The canonical name in the wrong place is the easiest version of this mistake
 * to make, because it is the name the docs and the type both use.
 *
 * `color` and the short aliases are deliberately absent from this list: they
 * ARE honoured at layer level, so flagging them would be a false alarm.
 */
export const FLAT_TEXT_STYLE_KEYS = [
  'font_family', 'font_size', 'font_weight', 'line_height', 'letter_spacing',
  'word_spacing', 'align', 'text_align', 'vertical_align', 'text_decoration',
  'text_transform', 'font_style', 'font_variation_settings', 'font_feature_settings',
  'highlight', 'text_path',
] as const;

/** Short alias accepted at layer level for the same property, when one exists. */
const SHORT_ALIAS: Record<string, string> = {
  font_family: 'font', font_size: 'size', font_weight: 'weight',
  line_height: 'lh', letter_spacing: 'track',
};

/**
 * Warn when a text layer carries styling that will be silently ignored.
 * Exported so diagnose_design can surface it alongside its own findings.
 */
export function findFlatTextStyle(layer: Partial<BaseLayer>, path: string): ValidationError[] {
  if (layer.type !== 'text') return [];
  const o = layer as unknown as Record<string, unknown>;
  const out: ValidationError[] = [];
  for (const key of FLAT_TEXT_STYLE_KEYS) {
    if (o[key] === undefined) continue;
    const alias = SHORT_ALIAS[key];
    out.push({
      severity: 'warning',
      path: `${path}.${key}`,
      message: `"${key}" sits on the layer, where it is ignored — text styling is read from "style". `
        + `Move it to style.${key}${alias ? ` (or use the layer-level alias "${alias}")` : ''}, `
        + `or this text renders with default typography.`,
    });
  }
  return out;
}

export function validateLayer(layer: Partial<BaseLayer>, path: string): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!layer.id) {
    errors.push({ severity: 'error', path: `${path}.id`, message: 'Layer id is required' });
  }

  if (!layer.type) {
    errors.push({ severity: 'error', path: `${path}.type`, message: 'Layer type is required' });
  } else if (!VALID_LAYER_TYPES.has(layer.type)) {
    errors.push({ severity: 'error', path: `${path}.type`, message: `Unknown layer type: "${layer.type}"` });
  }

  if (layer.z === undefined || layer.z === null) {
    errors.push({ severity: 'error', path: `${path}.z`, message: 'Layer z-index is required' });
  }

  // Validate pos shorthand array length
  if (layer.pos && Array.isArray(layer.pos) && layer.pos.length !== 4) {
    errors.push({ severity: 'error', path: `${path}.pos`, message: `pos array must have exactly 4 values [x, y, w, h], got ${layer.pos.length}` });
  }

  // Check text layer has content
  if (layer.type === 'text') {
    const textLayer = layer as unknown as { content?: { type: string; value?: string } };
    if (!textLayer.content) {
      errors.push({ severity: 'error', path: `${path}.content`, message: 'Text layer requires content' });
    }
    errors.push(...findFlatTextStyle(layer, path));
  }

  // Check component layer has ref
  if (layer.type === 'component') {
    const compLayer = layer as unknown as { ref?: string };
    if (!compLayer.ref) {
      errors.push({ severity: 'error', path: `${path}.ref`, message: 'Component layer requires ref' });
    }
  }

  // Check line layer has coordinates
  if (layer.type === 'line') {
    const lineLayer = layer as unknown as { x1?: number; y1?: number; x2?: number; y2?: number };
    if (lineLayer.x1 === undefined || lineLayer.y1 === undefined || lineLayer.x2 === undefined || lineLayer.y2 === undefined) {
      errors.push({ severity: 'warning', path: `${path}`, message: 'Line layer should have x1, y1, x2, y2' });
    }
  }

  return errors;
}

export function validateFill(fill: Partial<Fill>, path: string): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!fill.type) {
    errors.push({ severity: 'error', path: `${path}.type`, message: 'Fill type is required' });
    return errors;
  }

  if (!VALID_FILL_TYPES.has(fill.type)) {
    errors.push({ severity: 'error', path: `${path}.type`, message: `Unknown fill type: "${fill.type}"` });
    return errors;
  }

  if (fill.type === 'solid') {
    if (!('color' in fill) || !fill.color) {
      errors.push({ severity: 'error', path: `${path}.color`, message: 'Solid fill requires a color' });
    }
  }

  if (fill.type === 'linear' || fill.type === 'radial' || fill.type === 'conic') {
    const gradFill = fill as { stops?: unknown[] };
    if (!gradFill.stops || !Array.isArray(gradFill.stops) || gradFill.stops.length < 2) {
      errors.push({ severity: 'error', path: `${path}.stops`, message: 'Gradient requires at least 2 stops' });
    }
  }

  if (fill.type === 'pattern') {
    const pf = fill as { pattern?: string; fg?: string };
    if (!pf.pattern || !VALID_PATTERN_NAMES.has(pf.pattern)) {
      errors.push({ severity: 'error', path: `${path}.pattern`, message: `Pattern fill needs a known pattern name (got "${pf.pattern ?? ''}")` });
    }
    if (!pf.fg) {
      errors.push({ severity: 'error', path: `${path}.fg`, message: 'Pattern fill requires a foreground color (fg)' });
    }
  }

  if (fill.type === 'image') {
    const imf = fill as { src?: string };
    if (!imf.src) {
      errors.push({ severity: 'error', path: `${path}.src`, message: 'Image fill requires a src' });
    }
  }

  return errors;
}

export function validateDesignLayers(layers: Layer[], basePath: string): ValidationError[] {
  const errors: ValidationError[] = [];
  const ids = new Set<string>();
  const zValues = new Set<number>();

  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    const layerPath = `${basePath}[${i}]`;

    errors.push(...validateLayer(layer, layerPath));

    // Check duplicate IDs
    if (layer.id) {
      if (ids.has(layer.id)) {
        errors.push({ severity: 'error', path: `${layerPath}.id`, message: `Duplicate layer id: "${layer.id}"` });
      }
      ids.add(layer.id);
    }

    // Check duplicate z-index
    if (layer.z !== undefined) {
      if (zValues.has(layer.z)) {
        errors.push({ severity: 'warning', path: `${layerPath}.z`, message: `Duplicate z-index: ${layer.z}` });
      }
      zValues.add(layer.z);
    }

    // Validate fill if present
    const fillLayer = layer as { fill?: Fill };
    if (fillLayer.fill && fillLayer.fill.type) {
      errors.push(...validateFill(fillLayer.fill, `${layerPath}.fill`));
    }

    // Validate group children recursively
    if (layer.type === 'group' && 'layers' in layer) {
      errors.push(...validateDesignLayers(layer.layers, `${layerPath}.layers`));
    }
  }

  return errors;
}

export function validateDesignSpec(spec: Partial<DesignSpec>): ValidationError[] {
  const errors: ValidationError[] = [];

  if (spec._protocol !== 'design/v1') {
    errors.push({ severity: 'error', path: '_protocol', message: `Expected "design/v1", got "${spec._protocol}"` });
  }

  if (!spec.meta) {
    errors.push({ severity: 'error', path: 'meta', message: 'Design meta is required' });
  } else {
    if (!spec.meta.id) errors.push({ severity: 'error', path: 'meta.id', message: 'Meta id is required' });
    if (!spec.meta.name) errors.push({ severity: 'error', path: 'meta.name', message: 'Meta name is required' });
    if (!spec.meta.type) errors.push({ severity: 'error', path: 'meta.type', message: 'Meta type is required' });
  }

  if (!spec.document) {
    errors.push({ severity: 'error', path: 'document', message: 'Document dimensions are required' });
  } else {
    if (!spec.document.width || spec.document.width <= 0) {
      errors.push({ severity: 'error', path: 'document.width', message: 'Document width must be positive' });
    }
    if (!spec.document.height || spec.document.height <= 0) {
      errors.push({ severity: 'error', path: 'document.height', message: 'Document height must be positive' });
    }
  }

  if (spec.layers) {
    errors.push(...validateDesignLayers(spec.layers, 'layers'));
  }

  if (spec.pages) {
    for (let i = 0; i < spec.pages.length; i++) {
      const page = spec.pages[i];
      if (!page.id) {
        errors.push({ severity: 'error', path: `pages[${i}].id`, message: 'Page id is required' });
      }
      if (page.layers) {
        errors.push(...validateDesignLayers(page.layers, `pages[${i}].layers`));
      }
    }
  }

  return errors;
}

export function expandPositionShorthand(layer: BaseLayer): BaseLayer {
  if (layer.pos) {
    if (Array.isArray(layer.pos)) {
      const [x, y, width, height] = layer.pos;
      return { ...layer, x, y, width, height, pos: undefined };
    }
    // Grid mode would be expanded by grid calculator
  }
  return layer;
}

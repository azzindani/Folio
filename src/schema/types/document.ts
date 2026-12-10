// Folio schema — document-level types: theme, palette, type/effects packs, page,
// presentation, report, design, component, template, project. Split out of types.ts.
import type { DataSpec, Layer } from './layers';
import type { TimeMarkers, WorldBox } from '../../animation/types';

// ── Theme ───────────────────────────────────────────────────
export interface TypographyScale {
  size: number;
  weight: number;
  line_height: number;
}

/**
 * One rung of a brand TYPE LADDER — a richer, role-named type scale than the
 * flat `typography.scale`. Mirrors the per-role row of an Open Design `DESIGN.md`
 * (role · size · weight · line-height · tracking) so the model inherits an
 * authored hierarchy instead of guessing sizes. Pure guidance — non-rendering.
 */
export interface TypeLadderRole {
  /** Display name, e.g. "Hero Display", "Section Heading", "Body", "Caption". */
  role: string;
  /** px. */
  size: number;
  weight?: number;
  line_height?: number;
  /** letter-spacing in px (negative tightens display; ALL-CAPS wants ≥0.06em). */
  tracking?: number;
  /** When to reach for this rung. */
  notes?: string;
}

export interface ThemeSpec {
  _protocol: 'theme/v1';
  name: string;
  version: string;
  colors: Record<string, string | Record<string, string>>;
  typography: {
    scale: Record<string, TypographyScale>;
    families: Record<string, string>;
  };
  spacing: {
    unit: number;
    scale: number[];
  };
  effects: Record<string, string | number>;
  radii: Record<string, number>;
  // ── Optional brand-character fields (theme/v1.1, non-breaking, non-rendering) ──
  // Surfaced to the model by apply_theme/list_themes so a theme carries the BRAND
  // VOICE — atmosphere, an authored type ladder, section rhythm — not just tokens.
  // The prose half of an Open Design `DESIGN.md`. Ignored by the renderer.
  /** 1–3 sentences on the brand's visual tone (the "feel" the design should hit). */
  atmosphere?: string;
  /** Role-named type ladder; richer than `typography.scale` for hierarchy choices. */
  type_ladder?: TypeLadderRole[];
  /** How sections pace across a multi-page/long design (density, alternation). */
  section_rhythm?: string;
}

// ── Palette ─────────────────────────────────────────────────
/**
 * A PaletteSpec is the colors-only slice of a theme, packaged so it can
 * be swapped independently. composeTheme(theme, { palette }) overlays
 * palette.colors on top of theme.colors — the rest of the theme
 * (typography, spacing, radii, effects) is untouched.
 *
 * Authored as `*.palette.yaml` under public/styles/palettes/ and indexed
 * by scripts/gen-palette-index.mjs.
 */
export interface PaletteSpec {
  _protocol: 'palette/v1';
  /** Stable slug used by `palette: { ref: <id> }` references. */
  id: string;
  /** Display name shown in the picker. */
  name: string;
  /** Author-managed semver for cache busting. */
  version: string;
  /** Mood/domain tags surfaced in the picker (e.g. "formal", "healthcare"). */
  tags?: string[];
  /** One-line description shown on hover. */
  description?: string;
  /**
   * Same shape as ThemeSpec.colors — keys overlay the theme's color
   * map. Any keys not declared here fall through to the theme.
   */
  colors: Record<string, string | Record<string, string>>;
}

// ── Type pack ───────────────────────────────────────────────
/**
 * A TypePackSpec is the typography slice of a theme — font families
 * plus the type scale. Swappable independently so the same template +
 * palette pair can read as "editorial serif" or "geometric sans" by
 * flipping a single ref.
 *
 * composeTheme(theme, { typePack }) overlays typePack.families on top
 * of theme.typography.families, and (if provided) typePack.scale on
 * top of theme.typography.scale. Unspecified slots fall through.
 *
 * Authored as `*.type-pack.yaml` under public/styles/type-packs/.
 */
export interface TypePackSpec {
  _protocol: 'type-pack/v1';
  id: string;
  name: string;
  version: string;
  tags?: string[];
  description?: string;
  /** Font family slots: heading / body / mono / display / accent / ... */
  families: Record<string, string>;
  /** Optional size+weight+line-height scale (overlays theme.typography.scale). */
  scale?: Record<string, TypographyScale>;
}

// ── Effects pack ────────────────────────────────────────────
/**
 * An EffectsPackSpec is the effects slice of a theme — shadows, blur,
 * glow, and any other "surface treatment" tokens. Swapping packs flips
 * the visual register (flat / neon / brutalist / soft-elevation)
 * without touching colors or typography.
 *
 * composeTheme(theme, { effectsPack }) overlays effectsPack.effects on
 * top of theme.effects. Unspecified keys fall through.
 *
 * Authored as `*.effects-pack.yaml` under public/styles/effects-packs/.
 */
export interface EffectsPackSpec {
  _protocol: 'effects-pack/v1';
  id: string;
  name: string;
  version: string;
  tags?: string[];
  description?: string;
  /** Same shape as ThemeSpec.effects — overlays the theme's effects map. */
  effects: Record<string, string | number>;
}

// ── Easing ───────────────────────────────────────────────────
export type EasingFunction =
  | 'linear' | 'ease' | 'ease-in' | 'ease-out' | 'ease-in-out'
  | `cubic-bezier(${string})` | `steps(${string})`;

// ── Page Transition ─────────────────────────────────────────
export type PageTransitionType =
  | 'none' | 'fade' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down'
  | 'zoom-in' | 'zoom-out' | 'flip-h' | 'flip-v' | 'cube-left' | 'cube-right'
  | 'reveal' | 'wipe-left' | 'wipe-right' | 'dissolve' | 'morph';

export interface PageTransition {
  type: PageTransitionType;
  duration?: number;   // ms, default 400
  easing?: EasingFunction;
}

// ── Audio Track ──────────────────────────────────────────────
export interface AudioTrack {
  id: string;
  src: string;        // project asset path (assets/audio/…), lib/… or URL
  start_time?: number; // ms on the piece's timeline where it starts
  offset?: number;    // ms into the file where playback begins
  duration?: number;  // ms it sounds (default: the rest of the file, or the piece when looping)
  volume?: number;    // 0–1
  loop?: boolean;
  fade_in?: number;   // ms
  fade_out?: number;  // ms
}

// ── Captions ─────────────────────────────────────────────────
/** On-screen text timed to the piece — a caption or subtitle line. */
export interface CaptionCue {
  text: string;
  from_ms: number;
  to_ms: number;
}

/** A caption that belongs to a scene: `at` ms after its first frame, for `duration` ms. Unset times share the scene by word count. */
export interface SceneCaption {
  text: string;
  at?: number;
  duration?: number;
}

export interface CaptionStyle {
  position?: 'bottom' | 'top';
  font_family?: string;
  /** px; default 4.5% of the canvas height. */
  font_size?: number;
  font_weight?: number;
  color?: string;
  /** The box behind the text; 'none' draws no box. */
  background?: string;
  background_opacity?: number;
  /** Widest a line may run, as a fraction of the canvas width (default 0.8). */
  max_width?: number;
  /** Distance from the canvas edge, px (default 6% of the canvas height). */
  margin?: number;
}

export interface CaptionTrack {
  style?: CaptionStyle;
  cues?: CaptionCue[];
}

/** A sound that starts with its scene, `at` ms after the scene's first frame. */
export interface AudioCue extends Omit<AudioTrack, 'id' | 'start_time'> {
  id?: string;
  at?: number;
}

// ── Presentation Settings ────────────────────────────────────
export interface PresentationSettings {
  auto_advance?: number;   // ms per slide; 0 = manual
  loop?: boolean;
  show_progress?: boolean;
  show_slide_numbers?: boolean;
  show_controls?: boolean;
  keyboard?: boolean;
  touch?: boolean;
  fullscreen_on_start?: boolean;
  aspect_ratio?: '16:9' | '4:3' | '1:1' | string;
}

// ── Page ────────────────────────────────────────────────────
export interface Page {
  id: string;
  label?: string;
  template_ref?: string;
  slots?: Record<string, unknown>;
  layers?: Layer[];
  /** Incoming transition (plays when this slide enters) */
  transition?: PageTransition;
  /** Speaker notes (markdown) */
  notes?: string;
  /** Per-slide auto-advance override in ms (0 = manual) */
  auto_advance?: number;
  /** Audio cues that start when this slide becomes active */
  audio_cues?: AudioCue[];
  /** Captions timed from this scene's first frame (see CaptionTrack for the design-wide ones). */
  captions?: SceneCaption[];
  /** Named points on this scene's clock, ms (animation op:markers). */
  markers?: TimeMarkers;
  /** Layout area larger than the canvas that the camera travels over (animation op:camera world). */
  world?: WorldBox;
  /** This page's own names, over the design's. */
  names?: Record<string, unknown>;
}

// ── Design Document ─────────────────────────────────────────
export interface DesignDocument {
  width: number;
  height: number;
  unit: string;
  dpi: number;
  aspect_ratio?: string;
}

export interface GenerationMeta {
  status: 'in_progress' | 'complete';
  total_pages: number;
  completed_pages: number;
  last_operation?: string;
}

export interface DesignMeta {
  id: string;
  name: string;
  type: 'poster' | 'carousel' | 'motion' | 'report' | 'presentation';
  created: string;
  modified: string;
  generator?: string;
  generation?: GenerationMeta;
  /** The style seed this design was authored under, when it was given one.
   *  Carried so the project's precedent ledger can report whether designs made
   *  under different seeds actually diverged — see src/mcp/design-precedent.ts. */
  style_seed?: string;
}

// ── Report Layout ───────────────────────────────────────────
export type ReportLayoutType = 'paged' | 'scroll' | 'tabs' | 'sidebar' | 'flow';

export interface NavigationSpec {
  type: 'sidebar' | 'topbar' | 'tabs' | 'dots';
  width?: number;
  position?: 'left' | 'right';
  labels?: boolean;
  collapsible?: boolean;
  show_icons?: boolean;
  active_color?: string;
  background?: string;
}

export interface ReportSpec {
  layout: ReportLayoutType;
  navigation?: NavigationSpec;
  data?: DataSpec;
  /** Force responsive flow rendering (12-col grid, no fixed canvas) regardless of layout. */
  flow?: boolean;
  /** Centered container max width in px for scroll/flow reports (default 1200). */
  max_width?: number;
  /** Accent color for links, active states, chart defaults (CSS color or token). */
  accent?: string;
  /** Heading font family (Google font name) for flow reports. */
  font_heading?: string;
  /** Body font family (Google font name) for flow reports. */
  font_body?: string;
}

/** Layers every page carries: `below` under the page's own layers, `above` over them; {page}/{pages} filled per page; `skip` hides ids on named pages. */
export interface PageMaster {
  below?: Layer[];
  above?: Layer[];
  skip?: Record<string, string[]>;
}

export interface DesignSpec {
  _protocol: 'design/v1';
  _mode?: 'complete' | 'in_progress';
  meta: DesignMeta;
  document: DesignDocument;
  theme?: {
    ref: string;
    overrides?: Record<string, string>;
  };
  /**
   * Optional style overlays. Each axis is orthogonal — a design can
   * mix any palette × type pack × effects pack on top of its theme.
   * composeTheme() applies them in order before render.
   */
  palette?: {
    ref: string;
  };
  type_pack?: {
    ref: string;
  };
  effects_pack?: {
    ref: string;
  };
  layers?: Layer[];
  pages?: Page[];
  /** Shared page furniture, stamped into every page as locked groups master_below / master_above (manage_design op:"master"). */
  master?: PageMaster;
  /** Named values and formulas ("=…") layer formulas read — phase-3 source rules (scripting/formula-source.ts). */
  names?: Record<string, unknown>;
  report?: ReportSpec;
  // Presentation / motion settings
  presentation?: PresentationSettings;
  audio?: AudioTrack[];
  /** Captions over the piece: style, and cues timed on the piece's timeline. */
  captions?: CaptionTrack;
  /** A poster's named time points (a deck keeps them per page). */
  markers?: TimeMarkers;
  /** A poster's camera world (a deck keeps it per page). */
  world?: WorldBox;
  /** How long a poster that moves lasts, ms (animation op:scene length_ms): loops keep cycling, one-shot motion holds (a deck keeps it per page, auto_advance). */
  length_ms?: number;
  // Mode B interactive output
  _output_mode?: 'static' | 'interactive';
  state?: Record<string, StateDef>;
  scripts?: ScriptDef[];
  /**
   * Per-layer animations keyed by layer id. Loaded into editor state
   * on loadDesign and applied to the SVG by injecting CSS keyframes
   * + animation rules so static templates can ship with motion
   * (enter, loop, exit). Used by both canvas preview and exporters.
   */
  animations?: Record<string, import('../../animation/types').AnimationSpec>;
}

// ── Mode B — Interactive Output ─────────────────────────────
export interface StateDef {
  type: 'string' | 'number' | 'boolean';
  default: unknown;
}

export interface ScriptDef {
  id: string;
  language: 'typescript' | 'javascript';
  trigger?: string;
  code: string;
}

// ── Component Definition ────────────────────────────────────
export interface ComponentProp {
  type: 'string' | 'number' | 'color' | 'boolean' | 'enum';
  default?: unknown;
  options?: string[];
  description?: string;
}

/**
 * A named variant overrides a subset of a component's props.
 * e.g. { name: 'primary', props: { color: '#6c5ce7' } }
 */
export interface ComponentVariant {
  name: string;
  description?: string;
  /** Prop values to merge over the component defaults when this variant is active */
  props: Record<string, unknown>;
  /** Optional layer-level overrides (keyed by layer id) */
  overrides?: Record<string, Partial<Layer>>;
}

export interface ComponentSpec {
  _protocol: 'component/v1';
  name: string;
  version: string;
  description?: string;
  props: Record<string, ComponentProp>;
  locked_props?: string[];
  layers: Layer[];
  /** Named variants — select one via ComponentLayer.variant */
  variants?: ComponentVariant[];
}

// ── Template Definition ─────────────────────────────────────
export interface SlotDefinition {
  type: 'string' | 'number' | 'color' | 'boolean' | 'image' | 'icon';
  default?: unknown;
  description?: string;
  required?: boolean;
}

export interface TemplateSpec {
  _protocol: 'template/v1';
  name: string;
  version: string;
  description?: string;
  slots: Record<string, SlotDefinition>;
  document: DesignDocument;
  layers: Layer[];
}

// ── Project Manifest ────────────────────────────────────────
export interface ProjectConfig {
  default_theme: string;
  default_canvas: string;
  default_export_format: string;
  grid?: {
    columns: number;
    gutter: number;
    margin: number;
    baseline: number;
  };
}

export interface ProjectDesignEntry {
  id: string;
  path: string;
  type: string;
  pages?: number;
  status?: string;
  thumbnail?: string | null;
}

export interface ProjectSpec {
  _protocol: 'project/v1';
  meta: {
    id: string;
    name: string;
    version: string;
    created: string;
    modified: string;
    author?: string;
    tags?: string[];
  };
  config: ProjectConfig;
  themes: { id: string; path: string; active?: boolean }[];
  components: { registry: string };
  templates: { registry: string };
  designs: ProjectDesignEntry[];
  assets: {
    fonts: { id: string; path: string; family: string; variable?: boolean }[];
    images: { id: string; path: string }[];
  };
  exports: unknown[];
}

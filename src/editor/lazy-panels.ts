// The panels a first view does not show, as ONE chunk (app-panels.ts loads it).
// On a phone none of them is on screen when a design opens — they live in
// closed sheets — yet they were ~150 KB of the entry the phone compiled first.
export { LayerPanelManager } from '../ui/panels/layer-panel';
export { PropertiesPanelManager } from '../ui/panels/properties-panel';
export { DataPanelManager } from '../ui/panels/data-panel';
export { ScriptPanelManager } from '../ui/panels/script-panel';
export { ProblemsPanelManager } from '../ui/panels/problems-panel';
export { IconBrowserManager } from '../ui/panels/icon-browser';
export { FindReplaceManager } from '../ui/panels/find-replace';
export { AccessibilityChecker } from '../ui/panels/accessibility-checker';
export { ColorPaletteManager } from '../ui/panels/color-palette';
export { ColorSchemePanelManager } from '../ui/panels/color-scheme-panel';
export { ComponentLibraryManager } from '../ui/panels/component-library';
export { AnimationPanel } from '../ui/panels/animation-panel';
export { CommandPalette } from '../ui/palette/command-palette';

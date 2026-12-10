// The hand-off between the Assets rail and the canvas.
//
// Tiles dragged out of the asset explorer carry their asset paths under
// ASSET_DRAG_TYPE. The canvas (image-import-handler.ts) does not know what an
// asset row is — the explorer is lazy-loaded — so it raises PLACE_EVENT with
// the paths and the drop point, and the explorer places them.

/** The drag payload the explorer's tiles carry (asset-explorer-cells.ts). */
export const ASSET_DRAG_TYPE = 'application/x-folio-assets';

/** Raised on `document` when asset tiles are dropped on the canvas. */
export const PLACE_EVENT = 'folio:place-assets';

export interface PlaceDetail { paths: string[]; clientX: number; clientY: number }

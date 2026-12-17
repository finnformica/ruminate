import "./excalidraw-fonts.css"
import { exportToSvg, restoreElements } from "@excalidraw/excalidraw"
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types"
import { elementsOf, metaOf } from "../../blocks/diagram"
import type { BlockProps } from "../../blocks/types"

/**
 * **A drawing read and drawn** (docs/diagrams.md), from a block's props:
 * the editor's canvas reads its elements here, and a row in a note draws
 * its preview here, as an SVG. Loaded lazily, once a page needs either: it
 * is Excalidraw (`diagram-canvas.tsx`, `diagram-figure.tsx`).
 */

/** A stored drawing as Excalidraw's own elements: in their order (each
 * one's fractional index), with invalid indices made good and bindings
 * repaired (`restoreElements`), which a merge of two devices can leave
 * out of step. */
export function restored(props: BlockProps | null | undefined): readonly ExcalidrawElement[] {
  const stored = elementsOf({ props }) as unknown as ExcalidrawElement[]
  return restoreElements(stored, null, { repairBindings: true })
}

/** The stored app state parts as Excalidraw takes them: a grid size of
 * null (an older Excalidraw's "no grid") is its default. */
export function drawingAppState(props: BlockProps | null | undefined) {
  const { viewBackgroundColor, gridSize } = metaOf({ props }).appState
  return {
    ...(viewBackgroundColor !== undefined ? { viewBackgroundColor } : {}),
    ...(typeof gridSize === "number" ? { gridSize } : {}),
  }
}

/**
 * The drawing as an SVG, for a row in a note: drawn by Excalidraw's own
 * export, in the theme's colours (its dark mode is a filter on the SVG, the
 * one its dark canvas has), on no ground of its own, so it sits on the
 * page's. Its text names Excalidraw's fonts, which the page knows from
 * `excalidraw-fonts.css`, so none are inlined (no subsetting, nothing
 * fetched but the font files). Null for an empty drawing.
 */
export async function renderDiagramSvg(
  props: BlockProps | null | undefined,
  dark: boolean,
): Promise<SVGSVGElement | null> {
  const elements = restored(props).filter((element) => !element.isDeleted)
  if (elements.length === 0) return null
  return exportToSvg({
    elements,
    appState: { ...drawingAppState(props), exportBackground: false, exportWithDarkMode: dark },
    files: null,
    exportPadding: 16,
    skipInliningFonts: true,
  })
}

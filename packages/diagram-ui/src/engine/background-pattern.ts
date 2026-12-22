// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { backgroundTileOf, fadeInOpacityAt } from "../background/background-grid"
import type { GridStep, Viewport } from "../types"

// Background tile geometry for a viewport: tile from gap, the pattern content transform, the lines path and the fade-in opacity. With `hasChildren` (an SVG tile of the app's own) the tile sits on the grid points and the content scales with the zoom
export function backgroundPatternOf(
  step: Pick<GridStep, "gap" | "fadeIn">,
  viewport: Viewport,
  variant: string,
  hasChildren: boolean,
): {
  tile: ReturnType<typeof backgroundTileOf>
  content: string
  d: string | undefined
  opacity: number
} {
  const tile = backgroundTileOf(step.gap, viewport, hasChildren ? "origin" : "centre")
  const half = tile.size / 2
  return {
    tile,
    content: hasChildren ? `scale(${viewport.zoom})` : `translate(${half} ${half})`,
    d: hasChildren || variant !== "lines" ? undefined : `M0 ${-half}V${half}M${-half} 0H${half}`,
    opacity: fadeInOpacityAt(step.fadeIn, viewport.zoom),
  }
}

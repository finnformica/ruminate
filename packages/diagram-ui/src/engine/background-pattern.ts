// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { backgroundTileOf, fadeInOpacityAt } from "../background/background-grid"
import { EdgesLayerContext, EditorContext, EngineContext, GridSizeContext, InsideNodesContext, InsideViewportContext, KEYBOARD_MOVE_INTERACTION, ParentNodeContext, ParentOffsetContext, offsetWithinGroup, useEngine } from "./contexts"
import { createEngine } from "./engine"

// Background tile geometry for a viewport: tile from gap, the pattern content transform, the lines path and the fade-in opacity
export function backgroundPatternOf(a, b, c, d) {
  let e = backgroundTileOf(a.gap, b, d ? "origin" : "centre"),
    f = e.size / 2;
  return {
    tile: e,
    content: d ? `scale(${b.zoom})` : `translate(${f} ${f})`,
    d: d || "lines" !== c ? undefined : `M0 ${-f}V${f}M${-f} 0H${f}`,
    opacity: fadeInOpacityAt(a.fadeIn, b.zoom)
  };
}

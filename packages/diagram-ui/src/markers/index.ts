// Ported from diagram-ui's docs-site bundle (module 29686, `diagram-ui/markers`). See README.md.
import { numberOrDefault } from "../util/number-guards"
import type { MarkerSpec } from "../types"

export interface MarkerOptions {
  /** The marker's size in diagram units. */
  size?: number
}

export interface DefineMarkerOptions {
  size?: number
  /** Length the path is shortened by, so the tip lands on the border. */
  length?: number
  render: () => React.ReactNode
}

function sizeOf(options: MarkerOptions | undefined, fallback: number, name: string): number {
  // The fourth argument was a prop label for a dev warning the production build stripped.
  return numberOrDefault(options?.size, "positive", fallback, name)
}

/** The arrowhead: a filled triangle whose tip lands on the border. */
function arrow(options?: MarkerOptions): MarkerSpec {
  const size = sizeOf(options, 8, "arrow")
  return { kind: "arrow", size, length: size }
}

/** An open arrowhead: two strokes, shortening the path by nothing. */
function arrowOpen(options?: MarkerOptions): MarkerSpec {
  return { kind: "arrowOpen", size: sizeOf(options, 8, "arrowOpen"), length: 0 }
}

function circle(options?: MarkerOptions): MarkerSpec {
  const size = sizeOf(options, 6, "circle")
  return { kind: "circle", size, length: size }
}

function diamond(options?: MarkerOptions): MarkerSpec {
  const size = sizeOf(options, 8, "diamond")
  return { kind: "diamond", size, length: size }
}

/** A marker of your own: `render` draws the contents of the `<marker>`. */
function defineMarker(options: DefineMarkerOptions): MarkerSpec {
  return {
    kind: "custom",
    size: numberOrDefault(options.size, "positive", 8, ""),
    length: numberOrDefault(options.length, "nonNegative", 0, ""),
    render: options.render,
  }
}

export const markers = { arrow, arrowOpen, circle, diamond, defineMarker }

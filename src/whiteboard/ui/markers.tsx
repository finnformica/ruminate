// Ported from the docs site's whiteboard example (module 19619): the marker
// specs per line weight (d0) and the marker table with its menu icons (d1).
import { markers } from "diagram-ui/markers"
import type { MarkerSpec } from "diagram-ui"
import type { ReactNode } from "react"
import { WEIGHTS } from "../model/connectors"
import type { LineWeight, MarkerKind } from "../model/types"

/** What a marker draws at one weight: how far it shortens the path, and its mark. */
interface MarkerDrawing {
  length: number
  mark: ReactNode
}

/** A marker's spec at each line weight, from a drawing of its mark for a size and a stroke width (d0). */
function markerSet(
  draw: (size: number, width: number) => MarkerDrawing,
): Record<LineWeight, MarkerSpec> {
  const at = (weight: LineWeight): MarkerSpec => {
    const { marker: size, width } = WEIGHTS[weight]
    const { length, mark } = draw(size, width)
    return markers.defineMarker({
      size,
      length,
      render: () => (
        <g
          fill="currentColor"
          stroke="currentColor"
          strokeWidth={width}
          strokeDasharray="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {mark}
        </g>
      ),
    })
  }
  return { thin: at("thin"), medium: at("medium"), thick: at("thick") }
}

export interface MarkerEntry {
  name: string
  /** The entry's icon in the marker menu, drawn inside a `MenuIcon`. */
  icon: ReactNode
  /** The marker at each weight; none for `none`. */
  spec?: Record<LineWeight, MarkerSpec>
}

/** Every connector end marker (d1). */
export const MARKERS: Record<MarkerKind, MarkerEntry> = {
  none: { name: "None", icon: <path d="M2 12H22" /> },
  open: {
    name: "Open arrow",
    spec: markerSet((size, width) => ({
      length: width / 2,
      mark: (
        <path
          fill="none"
          d={`M${-(0.6 * size)} ${-(0.45 * size)}L0 0L${-(0.6 * size)} ${0.45 * size}`}
        />
      ),
    })),
    icon: <path d="M2 12H21M14 5L21 12L14 19" />,
  },
  arrow: {
    name: "Arrow",
    spec: markerSet((size) => ({
      length: size,
      mark: <path strokeWidth={2} d={`M1 ${1 - size / 2}L${size - 1} 0L1 ${size / 2 - 1}Z`} />,
    })),
    icon: (
      <>
        <path d="M2 12H12" />
        <path d="M12 6L22 12L12 18Z" fill="currentColor" />
      </>
    ),
  },
  circle: {
    name: "Circle",
    spec: markerSet((size) => ({
      length: 0.8 * size,
      mark: <circle stroke="none" cx={0.4 * size} r={0.4 * size} />,
    })),
    icon: (
      <>
        <path d="M2 12H12" />
        <circle cx="17" cy="12" r="4.5" fill="currentColor" />
      </>
    ),
  },
  diamond: {
    name: "Diamond",
    spec: markerSet((size) => ({
      length: size,
      mark: (
        <path
          strokeWidth={2}
          d={`M1 0L${size / 2} ${1 - 0.4 * size}L${size - 1} 0L${size / 2} ${0.4 * size - 1}Z`}
        />
      ),
    })),
    icon: (
      <>
        <path d="M2 12H10" />
        <path d="M10 12L16 6.5L22 12L16 17.5Z" fill="currentColor" />
      </>
    ),
  },
  bar: {
    name: "Bar",
    spec: markerSet((size, width) => ({
      length: width / 2 + 4,
      mark: <path d={`M0 ${-size / 2}V${size / 2}`} />,
    })),
    icon: <path d="M2 12H20M20 5V19" />,
  },
}

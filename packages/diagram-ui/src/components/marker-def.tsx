// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import type { CSSProperties, ReactNode } from "react"
import type { MarkerSpec } from "../types"

// style { fill: context-stroke } for filled marker shapes
const CONTEXT_STROKE_FILL: CSSProperties = { fill: "context-stroke" }
// style { stroke: context-stroke } for the open arrow marker
const CONTEXT_STROKE_STROKE: CSSProperties = { stroke: "context-stroke" }

export interface MarkerDefProps {
  /** The `<marker>` element's id, referenced as `url(#id)` from the path. */
  id: string
  spec: MarkerSpec
}

// The shape inside the marker: a filled arrow, an open arrow, a circle, a diamond, or the custom render
function markerShapeOf(spec: MarkerSpec): ReactNode {
  const size = spec.size
  switch (spec.kind) {
    case "arrow":
      return (
        <path
          d={`M0 ${-size / 2}L${size} 0L0 ${size / 2}Z`}
          fill="currentColor"
          style={CONTEXT_STROKE_FILL}
        />
      )
    case "arrowOpen":
      return (
        <path
          d={`M${-size} ${-size / 2}L0 0L${-size} ${size / 2}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={CONTEXT_STROKE_STROKE}
        />
      )
    case "circle":
      return (
        <circle cx={size / 2} cy={0} r={size / 2} fill="currentColor" style={CONTEXT_STROKE_FILL} />
      )
    case "diamond":
      return (
        <path
          d={`M0 0L${size / 2} ${-(0.3 * size)}L${size} 0L${size / 2} ${0.3 * size}Z`}
          fill="currentColor"
          style={CONTEXT_STROKE_FILL}
        />
      )
    case "custom":
      return spec.render?.() ?? null
  }
}

// Renders a <marker> for a MarkerSpec (arrow, arrowOpen, circle, diamond, custom)
export function MarkerDef({ id, spec }: MarkerDefProps) {
  return (
    <marker
      id={id}
      markerUnits="userSpaceOnUse"
      markerWidth={spec.size}
      markerHeight={spec.size}
      refX={0}
      refY={0}
      orient="auto-start-reverse"
      overflow="visible"
    >
      {markerShapeOf(spec)}
    </marker>
  )
}

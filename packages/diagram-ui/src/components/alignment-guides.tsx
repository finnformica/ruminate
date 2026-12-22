// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useLayoutEffect, useRef } from "react"
import { withRef } from "../compat/with-ref"
import {
  EditorContext,
  InsideViewportContext,
  ParentNodeContext,
  useEngine,
} from "../engine/contexts"
import { useMergedRefs } from "../engine/react-utils"
import type { Point } from "../types"

/**
 * The lines drag and resize modifiers draw with `context.guide` (`alignmentGuides()` draws where
 * the dragged or resized nodes line up with others), as one `<path>` in diagram coordinates, with
 * `vector-effect: non-scaling-stroke` so a stroke keeps its width at every zoom. It has
 * `data-state="open"` while it has lines, `"closed"` otherwise, uses `currentColor` and no fill,
 * and is `aria-hidden`. Render it inside `Diagram.Viewport`.
 */
export type AlignmentGuidesProps = React.ComponentPropsWithoutRef<"path">

/** A guide line: its two ends in diagram coordinates. */
type GuideLine = [Point, Point]

// 'Diagram.AlignmentGuides'
const ALIGNMENT_GUIDES_NAME = "Diagram.AlignmentGuides"

// Diagram.AlignmentGuides: SVG path of the guide lines the editor emits while dragging
export const AlignmentGuides = withRef<SVGPathElement, AlignmentGuidesProps>(
  ALIGNMENT_GUIDES_NAME,
  function AlignmentGuides({ ref, style, ...props }) {
    useEngine(ALIGNMENT_GUIDES_NAME)
    if (!useContext(InsideViewportContext)) {
      throw Error(`[diagram-ui] ${ALIGNMENT_GUIDES_NAME} must be rendered inside Diagram.Viewport.`)
    }
    const editor = useContext(EditorContext)
    useContext(ParentNodeContext) // read for its subscription only; the value is unused
    const pathRef = useRef<SVGPathElement>(null)
    const mergedRef = useMergedRefs(ref, pathRef)
    const svgRef = useRef<SVGSVGElement>(null)
    const guides = editor?.guides
    useLayoutEffect(() => {
      if (!guides) return
      const show = (lines: GuideLine[]) => {
        const path = pathRef.current
        if (!path) return
        const open = lines.length > 0
        if (svgRef.current) svgRef.current.style.display = open ? "" : "none"
        path.setAttribute("data-state", open ? "open" : "closed")
        path.setAttribute(
          "d",
          lines.map(([start, end]) => `M${start.x} ${start.y}L${end.x} ${end.y}`).join(""),
        )
      }
      guides.add(show)
      return () => {
        guides.delete(show)
      }
    }, [guides, pathRef, svgRef])
    return (
      <svg
        ref={svgRef}
        aria-hidden
        data-diagram-alignment-guides-layer=""
        stroke="currentColor"
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 1,
          height: 1,
          overflow: "visible",
          pointerEvents: "none",
          display: "none",
        }}
      >
        <path
          ref={mergedRef}
          fill="none"
          data-diagram-alignment-guides=""
          data-state="closed"
          style={{ vectorEffect: "non-scaling-stroke", ...style }}
          {...props}
        />
      </svg>
    )
  },
)

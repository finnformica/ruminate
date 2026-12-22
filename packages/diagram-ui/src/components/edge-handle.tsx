// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useRef, type CSSProperties, type ElementType } from "react"
import { createPortal } from "react-dom"
import { useEdgeGeometrySubscription, useMirroredEdgeState } from "./edge-dom-hooks"
import { centeredTranslate, useEdgeContext } from "./edge"
import { Slot, type AsChild } from "./slot"
import { withRef } from "../compat/with-ref"
import { edgeEndRef, type ConnectEndRef } from "../editor/connect-targets"
import { EditorContext, useEngine } from "../engine/contexts"
import type { EdgeGeometry, EdgeGeometryStore } from "../engine/edge-geometry-store"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import type { Engine } from "../engine/types"
import { liveAbsoluteBoundsOf } from "../geometry/live-geometry"
import type { InsidePart } from "../paths/edge-ends"
import { isPointEnd } from "../paths/path-data"
import type { EdgeId, Point, Rect } from "../types"

/**
 * Where a pointer grabs an edge's end to move it, inside a `Diagram.Edge`. The library places it
 * at that end's point: its port, its anchor, its node's centre when it has neither, or a free
 * end's point. It follows its end while that end moves. It sets `data-state` to `"exact"` when
 * the edge reaches that point, or `"center"` when the edge is cut at the node's outline short of
 * it (`Diagram.EdgeExtension` draws the rest). It mirrors the edge's state attributes and is
 * `aria-hidden`.
 */
export interface EdgeHandleProps extends React.ComponentPropsWithoutRef<"div">, AsChild {
  end: "from" | "to"
}

/** Where an EdgeHandle sits: at the end's point exactly, or at its node's centre. */
interface EdgeHandlePlacement {
  point: Point
  exact: boolean
}

// 'Diagram.EdgeHandle'
const EDGE_HANDLE_NAME = "Diagram.EdgeHandle"

// The placement of one end once its edge is shown: its port or free point, the inside segment's start for an anchor, else the node's centre
function endPlacementOf(
  store: Engine["store"],
  motion: Engine["motion"],
  edge: Parameters<typeof edgeEndRef>[0],
  end: "from" | "to",
  endPoint: Point,
  inside: InsidePart | undefined,
): EdgeHandlePlacement | null {
  const ref: ConnectEndRef = edgeEndRef(edge, end)
  if (isPointEnd(ref.id) || store.getPort(ref.id)) return { point: endPoint, exact: true }
  if (ref.anchor) {
    const start = inside?.[0]
    return start
      ? { point: { x: start.x, y: start.y }, exact: false }
      : { point: endPoint, exact: true }
  }
  const bounds: Rect | undefined = liveAbsoluteBoundsOf(store, motion, ref.id)
  if (!bounds) return null
  return {
    point: { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
    exact: false,
  }
}

// { point, exact } for an EdgeHandle: its port, free point, anchor (via the inside segment) or node centre
function edgeHandlePlacement(
  store: Engine["store"],
  edges: EdgeGeometryStore,
  motion: Engine["motion"],
  id: EdgeId,
  geometry: EdgeGeometry | undefined,
  end: "from" | "to",
): EdgeHandlePlacement | null {
  const edge = edges.shown(id)
  if (!edge || !geometry) return null
  return endPlacementOf(store, motion, edge, end, geometry[end].point, geometry.inside?.[end])
}

// Diagram.EdgeHandle: div at one end of an edge for moving it, data-state exact/center
export const EdgeHandle = withRef<HTMLDivElement, EdgeHandleProps>(
  EDGE_HANDLE_NAME,
  function EdgeHandle({ end, asChild = false, style, ref, ...props }) {
    const edge = useEdgeContext(EDGE_HANDLE_NAME)
    const { edges, edgeHandles, selection, focus, ends, store, motion }: Engine =
      useEngine(EDGE_HANDLE_NAME)
    useContext(EditorContext) // read for its subscription only; the value is unused
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    const handlesLayer: HTMLElement | null = useSubscription(edgeHandles.subscribe, edgeHandles.get)
    useEdgeGeometrySubscription(
      edges,
      edge.id,
      !!handlesLayer,
      (geometry) => {
        const placement = edgeHandlePlacement(store, edges, motion, edge.id, geometry, end)
        if (placement && elementRef.current) {
          elementRef.current.style.translate = centeredTranslate(placement.point)
          elementRef.current.setAttribute("data-state", placement.exact ? "exact" : "center")
        }
      },
      end,
    )
    useMirroredEdgeState(selection, focus, ends, edge.id, elementRef, handlesLayer)
    if (!handlesLayer) return null
    const placement = edgeHandlePlacement(store, edges, motion, edge.id, edges.get(edge.id), end)
    const handleStyle: CSSProperties = {
      position: "absolute",
      left: 0,
      top: 0,
      translate: placement ? centeredTranslate(placement.point) : undefined,
      ...style,
    }
    const Component: ElementType = asChild ? Slot : "div"
    return createPortal(
      <Component
        ref={mergedRef}
        data-diagram-edge-handle={edge.id}
        data-end={end}
        data-state={placement?.exact === false ? "center" : "exact"}
        data-selected={selection.isSelected(edge.id) ? "" : undefined}
        data-focused={focus.getState(edge.id).focused ? "" : undefined}
        aria-hidden
        {...props}
        style={handleStyle}
      />,
      handlesLayer,
    )
  },
)

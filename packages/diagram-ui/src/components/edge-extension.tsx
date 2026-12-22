// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useRef, type CSSProperties, type ElementType } from "react"
import { createPortal } from "react-dom"
import { insidePathD } from "./connection-preview"
import { useEdgeGeometrySubscription, useMirroredEdgeState } from "./edge-dom-hooks"
import { useEdgeContext } from "./edge"
import { Slot, type AsChild } from "./slot"
import { withRef } from "../compat/with-ref"
import { EditorContext, useEngine } from "../engine/contexts"
import type { EdgeGeometry } from "../engine/edge-geometry-store"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import type { Engine } from "../engine/types"

/**
 * The edge's route inside its nodes, inside a `Diagram.Edge`: from each end's point that lies
 * inside its node (the centre, for an end without an anchor) to the outline, where the edge is
 * cut. A path, empty when no end is cut, drawn over every node, to style as a dashed line, say.
 * It mirrors the edge's state attributes and is `aria-hidden`.
 */
export interface EdgeExtensionProps extends React.ComponentPropsWithoutRef<"path">, AsChild {}

// 'Diagram.EdgeExtension'
const EDGE_EXTENSION_NAME = "Diagram.EdgeExtension"

// Style of the 1x1 overflow-visible SVG the EdgeExtension renders into
const EDGE_EXTENSION_LAYER_STYLE: CSSProperties = {
  position: "absolute",
  left: 0,
  top: 0,
  width: 1,
  height: 1,
  overflow: "visible",
  pointerEvents: "none",
  zIndex: -1,
}

// Diagram.EdgeExtension: the edge's route inside its nodes, portalled into the edge handles layer
export const EdgeExtension = withRef<SVGPathElement, EdgeExtensionProps>(
  EDGE_EXTENSION_NAME,
  function EdgeExtension({ asChild = false, ref, ...props }) {
    const edge = useEdgeContext(EDGE_EXTENSION_NAME)
    const { edges, edgeHandles, selection, focus, ends }: Engine = useEngine(EDGE_EXTENSION_NAME)
    useContext(EditorContext) // read for its subscription only; the value is unused
    const pathRef = useRef<SVGPathElement>(null)
    const mergedRef = useMergedRefs(ref, pathRef)
    const handlesLayer: HTMLElement | null = useSubscription(edgeHandles.subscribe, edgeHandles.get)
    useEdgeGeometrySubscription(edges, edge.id, !!handlesLayer, (geometry) => {
      pathRef.current?.setAttribute("d", insidePathD(geometry.inside))
    })
    useMirroredEdgeState(selection, focus, ends, edge.id, pathRef, handlesLayer)
    if (!handlesLayer) return null
    const geometry: EdgeGeometry | undefined = edges.get(edge.id)
    const pathProps = {
      ref: mergedRef,
      d: insidePathD(geometry?.inside),
      fill: "none",
      "data-diagram-edge-extension": edge.id,
      "data-selected": selection.isSelected(edge.id) ? "" : undefined,
      "data-focused": focus.getState(edge.id).focused ? "" : undefined,
      ...props,
    }
    const Component: ElementType = asChild ? Slot : "path"
    return createPortal(
      <svg
        aria-hidden
        stroke="currentColor"
        data-diagram-edge-extension-layer=""
        style={EDGE_EXTENSION_LAYER_STYLE}
      >
        <Component {...pathProps} />
      </svg>,
      handlesLayer,
    )
  },
)

// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
import { Fragment, useContext, useRef, type CSSProperties } from "react"
import {
  EdgesLayerContext,
  InsideNodesContext,
  InsideViewportContext,
  ParentNodeContext,
  useEngine,
} from "../engine/contexts"
import { useSubscription } from "../engine/react-utils"
import type { NodeId } from "../types"

// Base style of the per-z-index <svg> an Edges container renders (1x1, overflow visible, no pointer events).
const EDGE_LAYER_SVG_STYLE: CSSProperties = {
  position: "absolute",
  left: 0,
  top: 0,
  width: 1,
  height: 1,
  overflow: "visible",
  pointerEvents: "none",
}
// Base style of the per-z-index edge-contents <div> (0x0 at the origin).
const EDGE_LAYER_LABELS_STYLE: CSSProperties = {
  position: "absolute",
  left: 0,
  top: 0,
  width: 0,
  height: 0,
}

// The refs and styles kept per z value, so React sees stable callback refs across renders.
interface EdgeZLayerSlots {
  group: (element: SVGGElement | null) => void
  labels: (element: HTMLDivElement | null) => void
  svgStyle: CSSProperties
  labelsStyle: CSSProperties
}

// Renders, for one Edges container (layer id), an <svg><g> plus an edge-contents div per z-value the layers store reports, handing their refs to layers.setGroup/setLabels.
export function EdgeZLayers({ layer }: { layer: string }) {
  const { layers } = useEngine("Diagram.Edges")
  const zValues: number[] = useSubscription(layers.subscribe, () => layers.zValues(layer))
  const slotsByZ = useRef(new Map<number, EdgeZLayerSlots>())
  return (
    <Fragment>
      {zValues.map((z) => {
        let slots = slotsByZ.current.get(z)
        if (!slots) {
          slots = {
            group: (element) => layers.setGroup(layer, z, element),
            labels: (element) => layers.setLabels(layer, z, element),
            svgStyle: {
              ...EDGE_LAYER_SVG_STYLE,
              zIndex: z,
            },
            labelsStyle: {
              ...EDGE_LAYER_LABELS_STYLE,
              zIndex: z,
            },
          }
          slotsByZ.current.set(z, slots)
        }
        return (
          <Fragment key={z}>
            <svg style={slots.svgStyle}>
              <g ref={slots.group} tabIndex={-1} />
            </svg>
            <div data-diagram-edge-contents="" ref={slots.labels} style={slots.labelsStyle} />
          </Fragment>
        )
      })}
    </Fragment>
  )
}
// Throws unless the Edges/Nodes container is inside Diagram.Viewport, not inside a node (for Nodes) and not nested in another container; returns the enclosing node id.
export function useItemsContainerGuard(name: string): NodeId | undefined {
  const insideViewport: boolean = useContext(InsideViewportContext)
  const parentId: NodeId | undefined = useContext(ParentNodeContext)
  const insideNodes: boolean = useContext(InsideNodesContext)
  const insideEdges = null !== useContext(EdgesLayerContext)
  if (!insideViewport) throw Error(`[diagram-ui] ${name} must be rendered inside Diagram.Viewport.`)
  if (undefined !== parentId && "Diagram.Nodes" === name)
    throw Error(
      "[diagram-ui] Diagram.Nodes can't be rendered inside a Diagram.Node: nested nodes go directly inside their parent.",
    )
  if (insideEdges || (insideNodes && undefined === parentId))
    throw Error(`[diagram-ui] ${name} can't be rendered inside another Edges or Nodes container.`)
  return parentId
}
// position absolute at 0,0: the style of the Edges and Nodes container divs.
export const ITEMS_CONTAINER_STYLE: CSSProperties = {
  position: "absolute",
  left: 0,
  top: 0,
}

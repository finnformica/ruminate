// Ported from diagram-ui's docs-site bundle (module 12344). See README.md.
import { useId, useLayoutEffect, useRef, type ReactNode } from "react"
import { EdgeZLayers, ITEMS_CONTAINER_STYLE, useItemsContainerGuard } from "./items-containers"
import {
  EdgesLayerContext,
  InsideNodesContext,
  ParentNodeContext,
  useEngine,
} from "../engine/contexts"
import {
  isSelfOrDescendantOf,
  liveAbsoluteBoundsOf,
  liveAbsolutePositionOf,
} from "../geometry/live-geometry"
import type { NodeId } from "../types"

export interface EdgesProps {
  children?: ReactNode
}

// Diagram.Edges, L15606-15647: the edge layer container (`data-diagram-edges`, absolute at 0,0). The guard checks it is inside a Viewport and returns the enclosing node id when it sits inside a node/group; then a layout effect keeps `style.translate` at minus that parent's absolute position (live bounds for a group, live position for a node; re-run on store geometryChanged, motion and group subscriptions) so nested edges are drawn in board coordinates, and it resets the parent node context and the 'inside Nodes' flag for its children. Provides a `useId` layer id through EdgesLayerContext and renders EdgeZLayers (the per-zIndex SVG + content layer host) before its children.
export function Edges({ children }: EdgesProps) {
  const parentId = useItemsContainerGuard("Diagram.Edges")
  const { store, motion, groups } = useEngine("Diagram.Edges")
  const containerRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (undefined === parentId) return
    const reposition = () => {
      const origin = store.getNode(parentId)?.group
        ? liveAbsoluteBoundsOf(store, motion, parentId)
        : liveAbsolutePositionOf(store, motion, parentId)
      if (origin && containerRef.current)
        containerRef.current.style.translate = `${-origin.x}px ${-origin.y}px`
    }
    reposition()
    const unsubscribeStore = store.subscribe((change: { geometryChanged: NodeId[] }) => {
      if (change.geometryChanged.includes(parentId)) reposition()
    })
    const unsubscribeMotion = motion.subscribeAll((id: NodeId) => {
      if (isSelfOrDescendantOf(store, id, parentId)) reposition()
    })
    const unsubscribeGroup = groups.subscribe(parentId, reposition)
    return () => {
      unsubscribeStore()
      unsubscribeMotion()
      unsubscribeGroup()
    }
  }, [store, motion, groups, parentId])
  const layerId = useId()
  const content = (
    <EdgesLayerContext.Provider value={layerId}>{children}</EdgesLayerContext.Provider>
  )
  return (
    <div data-diagram-edges="" ref={containerRef} style={ITEMS_CONTAINER_STYLE}>
      <EdgeZLayers layer={layerId} />
      {undefined === parentId ? (
        content
      ) : (
        <ParentNodeContext.Provider value={undefined}>
          <InsideNodesContext.Provider value={false}>{content}</InsideNodesContext.Provider>
        </ParentNodeContext.Provider>
      )}
    </div>
  )
}

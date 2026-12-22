// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import type { Engine } from "../engine/types"
import {
  groupMembersOf,
  nonGroupParentOf,
  unionBoundsWithPadding,
} from "../geometry/node-tree-geometry"
import { ZERO_INSETS } from "../motion/geometry"
import type { DragQuery, NodeId, Rect } from "../types"

type Store = Engine["store"]

// A node's in-flight change: where it is and, when a resize set it, its size
interface HeldChange {
  x: number
  y: number
  width?: number
  height?: number
}

// Reads a node's held change; undefined when it has none
export type HeldChangeOf = (id: NodeId) => HeldChange | undefined

// A group's bounds computed from its children with held (in-flight) changes applied, padded
export function heldGroupBounds(
  store: Store,
  id: NodeId,
  held: HeldChangeOf | undefined,
  depth = 0,
): Rect | undefined {
  const node = store.getNode(id)
  if (!node?.group || !held || depth > 64) return store.getAbsoluteBounds(id)
  const memberBounds: Rect[] = []
  for (const childId of store.childrenOf(id)) {
    const bounds = heldGroupBounds(store, childId, held, depth + 1)
    const child = store.getNode(childId)
    const change = held(childId)
    if (bounds) {
      memberBounds.push(
        child && change
          ? {
              x: bounds.x + change.x - child.x,
              y: bounds.y + change.y - child.y,
              width: change.width ?? bounds.width,
              height: change.height ?? bounds.height,
            }
          : bounds,
      )
    }
  }
  return unionBoundsWithPadding(memberBounds, node.padding ?? ZERO_INSETS)
}

// Reader over the store with held changes: nodesIn, bounds, parent, shape, children, insets (for drop and group logic)
export function nodeGeometryReader(store: Store, held?: HeldChangeOf): DragQuery {
  return {
    nodesIn: (rect) => store.queryNodes(rect),
    bounds(id) {
      const base = store.getNode(id)?.group
        ? heldGroupBounds(store, id, held)
        : store.getAbsoluteBounds(id)
      if (!base || !held) return base
      let { x, y } = base
      let ancestorId: NodeId | undefined = id
      for (let depth = 0; ancestorId !== undefined && depth <= 64; depth++) {
        const ancestor = store.getNode(ancestorId)
        const change = held(ancestorId)
        if (ancestor && change) {
          x += change.x - ancestor.x
          y += change.y - ancestor.y
        }
        ancestorId = ancestor?.parentId
      }
      const own = held(id)
      return {
        x,
        y,
        width: own?.width ?? base.width,
        height: own?.height ?? base.height,
      }
    },
    parent: (id) => nonGroupParentOf(store, id),
    shape: (id) => store.getNode(id)?.shape ?? { kind: "rect" },
    // TODO(port): DragQuery.children takes NodeId | undefined (undefined: the top-level nodes, as childrenOf(undefined) reads them); groupMembersOf's signature is narrower
    children: (id) => groupMembersOf(store, id as NodeId),
    insets: (id) => ({
      ...(store.getNode(id)?.insets ?? ZERO_INSETS),
    }),
  }
}

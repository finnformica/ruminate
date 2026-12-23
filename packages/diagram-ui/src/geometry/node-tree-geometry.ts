// Ported from diagram-ui's docs-site bundle (module 43809). See README.md.
import type { GraphChange, GraphNodeRecord } from "./graph-diff-equality"
import type { Insets, NodeId, Point, Rect } from "../types"

/**
 * The read side of the engine's graph store, as far as the geometry walks use it.
 * TODO(port): the store is built inside engine/engine.ts; this is the subset this folder reads.
 */
export interface GraphReader {
  getNode(id: NodeId): GraphNodeRecord | undefined
  childrenOf(id: NodeId): ReadonlySet<NodeId>
  getAbsolutePosition(id: NodeId): Point | undefined
  getAbsoluteBounds(id: NodeId): Rect | undefined
  subscribe(listener: (change: GraphChange) => void): () => void
}

// unionBoundsWithPadding(rects, padding: Insets): the box around every rect grown by the padding; undefined for an empty list (a group's bounds from its members)
export function unionBoundsWithPadding(rects: readonly Rect[], padding: Insets): Rect | undefined {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const rect of rects) {
    minX = Math.min(minX, rect.x)
    minY = Math.min(minY, rect.y)
    maxX = Math.max(maxX, rect.x + rect.width)
    maxY = Math.max(maxY, rect.y + rect.height)
  }
  if (!(minX > maxX)) {
    return {
      x: minX - padding.left,
      y: minY - padding.top,
      width: maxX - minX + padding.left + padding.right,
      height: maxY - minY + padding.top + padding.bottom,
    }
  }
}

// nonGroupParentOf(graph, id): the nearest ancestor that is not a group (groups are transparent containers); undefined at the top level
export function nonGroupParentOf(graph: GraphReader, id: NodeId): NodeId | undefined {
  let parentId = graph.getNode(id)?.parentId
  for (let depth = 0; parentId !== undefined && depth < 1e3; depth++) {
    const parent = graph.getNode(parentId)
    if (!parent?.group) break
    parentId = parent.parentId
  }
  return parentId
}

// groupMembersOf(graph, groupId): the group's non-group descendants, nested groups flattened (depth-limited to 1000)
export function groupMembersOf(graph: GraphReader, groupId: NodeId): NodeId[] {
  const members: NodeId[] = []
  const collect = (id: NodeId, depth: number) => {
    for (const childId of graph.childrenOf(id)) {
      if (graph.getNode(childId)?.group) {
        if (depth < 1e3) collect(childId, depth + 1)
      } else {
        members.push(childId)
      }
    }
  }
  collect(groupId, 0)
  return members
}

// isGroupId(graph, id): id is defined and its node has group === true
export function isGroupId(graph: GraphReader, id: NodeId | undefined): boolean {
  return id !== undefined && graph.getNode(id)?.group === true
}

// { x: 0, y: 0 } shared constant
const ZERO_POINT: Point = {
  x: 0,
  y: 0,
}

// insetsOriginOf(node): the node's content origin offset { x: insets.left, y: insets.top }, ZERO_POINT without insets
export function insetsOriginOf(node: GraphNodeRecord | undefined): Point {
  const insets = node?.insets
  return insets ? { x: insets.left, y: insets.top } : ZERO_POINT
}

// absoluteContentOriginOf(graph, id): the node's absolute position plus its insets, i.e. where its children's coordinates start
export function absoluteContentOriginOf(graph: GraphReader, id: NodeId): Point | undefined {
  const position = graph.getAbsolutePosition(id)
  const origin = insetsOriginOf(graph.getNode(id))
  return (
    position && {
      x: position.x + origin.x,
      y: position.y + origin.y,
    }
  )
}

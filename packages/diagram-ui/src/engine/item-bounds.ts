// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { unionOfRects } from "../motion/geometry"
import { flattenSegments } from "../motion/path-geometry"
import type { ItemId, NodeId, Point, Rect, ResolvedAnchor } from "../types"
import type { Engine } from "./types"

type Store = Engine["store"]
type EdgeGeometryStore = Engine["edges"]

// The fields of the store's records that the bounds read. TODO(port): use the engine's record types once engine.ts declares them.
interface PortRecord {
  node: NodeId
  anchor: ResolvedAnchor
}
interface EdgeRecord {
  from: NodeId | null
  to: NodeId | null
}

// A port's absolute point from the edge store's live node geometry, or from the settled store bounds when `settled`
export function portPointOf(
  id: ItemId,
  edges: EdgeGeometryStore,
  store: Store,
  settled: boolean,
): Point | undefined {
  const port: PortRecord | undefined = store.getPort(id)
  if (!port) return undefined
  const bounds: Rect | undefined = settled
    ? store.getAbsoluteBounds(port.node)
    : edges.nodeGeometry(port.node)?.bounds
  if (!bounds) return undefined
  const { x, y, offsetX = 0, offsetY = 0 } = port.anchor
  return {
    x: bounds.x + x * bounds.width + offsetX,
    y: bounds.y + y * bounds.height + offsetY,
  }
}

// Union bounds of item ids (node geometry, edge segment points or draft points, port points); `settled` reads the store's settled positions instead of animating ones
export function boundsOfItems(
  ids: Iterable<ItemId>,
  edges: EdgeGeometryStore,
  store: Store,
  options: { settled?: boolean } = {},
): Rect | null {
  const settled = options.settled ?? false
  const nodeBoundsOf = (id: ItemId): Rect | undefined =>
    settled ? store.getAbsoluteBounds(id) : edges.nodeGeometry(id)?.bounds
  const rects: Rect[] = []

  // Zero-size rects at the points, united
  function pointsBounds(points: readonly Point[]): Rect | null {
    return unionOfRects(points.map((point) => ({ ...point, width: 0, height: 0 })))
  }

  // True for a free end, or a node whose settled bounds equal its live geometry
  function isSettledAt(end: NodeId | null): boolean {
    if (end === null) return true
    const settledBounds: Rect | undefined = store.getAbsoluteBounds(end)
    const liveBounds: Rect | undefined = edges.nodeGeometry(end)?.bounds
    return (
      !!settledBounds &&
      !!liveBounds &&
      settledBounds.x === liveBounds.x &&
      settledBounds.y === liveBounds.y &&
      settledBounds.width === liveBounds.width &&
      settledBounds.height === liveBounds.height
    )
  }

  // An edge's bounds from its segments; when `settled` and an end still animates, from its settled points instead
  function edgeBoundsOf(id: ItemId): Rect | null | undefined {
    const segments = edges.get(id)?.segments
    const segmentBounds = segments
      ? (pointsBounds(flattenSegments(segments)) ?? undefined)
      : undefined
    const edge: EdgeRecord | undefined = store.getEdge(id)
    if (!settled || !segmentBounds || !edge || (isSettledAt(edge.from) && isSettledAt(edge.to))) {
      return segmentBounds
    }
    const settledPoints = edges.points(id, true)
    return settledPoints ? (pointsBounds(settledPoints) ?? segmentBounds) : segmentBounds
  }

  // A zero-size rect at a port's point
  function portBoundsOf(id: ItemId): Rect | undefined {
    const point = portPointOf(id, edges, store, settled)
    return point && { ...point, width: 0, height: 0 }
  }

  for (const id of ids) {
    const rect = nodeBoundsOf(id) ?? edgeBoundsOf(id) ?? portBoundsOf(id)
    if (rect) rects.push(rect)
  }
  return unionOfRects(rects)
}

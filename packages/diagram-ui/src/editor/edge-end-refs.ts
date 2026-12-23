// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import type { Engine } from "../engine/types"
import { anchorPoint } from "../motion/path-builder"
import { INSIDE_TOLERANCE_SHARE, insideAnchorNormal, pointInsideNode } from "../paths/edge-ends"
import { isFinitePoint, isPointEnd } from "../paths/path-data"
import { shapeGeometryOf } from "../shapes/shape-geometry"
import type { EdgeEnd, NodeGeometry, NodeId, Point, PortId, ResolvedAnchor } from "../types"

type Store = Engine["store"]
type EdgeRecord = NonNullable<ReturnType<Store["getEdge"]>>
type EdgePath = EdgeRecord["path"]

// Both ends of an edge as end ids: a port id, a node id or a free point
export interface EdgeEndPair {
  from: EdgeEnd
  to: EdgeEnd
}

// An edge rebuilt for new ends: what edgeWithEnds returns, the shape of a registered edge's ends and path
export interface RebuiltEdge {
  from: NodeId | null
  to: NodeId | null
  fromPort?: PortId
  toPort?: PortId
  path: EdgePath
}

// Value is an object with finite x and y
export const isFinitePointEnd = (end: EdgeEnd | null | undefined): end is Point =>
  isPointEnd(end) && isFinitePoint(end)

// { from, to } of an edge: port id, node id or free point
export function edgeEndIds(edge: EdgeRecord): EdgeEndPair {
  return {
    from: edge.fromPort ?? edge.from ?? pointOrOrigin(edge.path.fromPoint),
    to: edge.toPort ?? edge.to ?? pointOrOrigin(edge.path.toPoint),
  }
}

// A point's x/y, defaulting to 0
const pointOrOrigin = (point: Point | null | undefined): Point => ({
  x: point?.x ?? 0,
  y: point?.y ?? 0,
})

// Either end of a pair is a free point
export const hasPointEnd = (ends: EdgeEndPair): boolean =>
  isPointEnd(ends.from) || isPointEnd(ends.to)

// End ids equal: same item or identical point
function endIdEquals(left: EdgeEnd, right: EdgeEnd): boolean {
  if (isPointEnd(left) || isPointEnd(right)) {
    return isPointEnd(left) && isPointEnd(right) && left.x === right.x && left.y === right.y
  }
  return left === right
}

// Both ends of two { from, to } pairs equal
export const endPairsEqual = (left: EdgeEndPair, right: EdgeEndPair): boolean =>
  endIdEquals(left.from, right.from) && endIdEquals(left.to, right.to)

// A point end moved by a delta; any other end as is
export const shiftPointEnd = (end: EdgeEnd, delta: Point): EdgeEnd =>
  isPointEnd(end)
    ? {
        x: end.x + delta.x,
        y: end.y + delta.y,
      }
    : end

// What one end of a rebuilt edge is made of: its node (null for a free point), port, free point and anchor
interface EndParts {
  node: NodeId | null
  port: PortId | undefined
  point: Point | undefined
  anchor: ResolvedAnchor | undefined
}

// Rebuilds an edge's from/to/ports/path (points, anchors) for a new { from, to } pair
export function edgeWithEnds(
  store: Store,
  edge: EdgeRecord,
  ends: EdgeEndPair,
): RebuiltEdge | null {
  const current = edgeEndIds(edge)
  const partsOf = (side: "from" | "to"): EndParts | null => {
    const end = ends[side]
    if (endIdEquals(end, current[side])) {
      return {
        node: edge[side],
        port: side === "from" ? edge.fromPort : edge.toPort,
        point: side === "from" ? edge.path.fromPoint : edge.path.toPoint,
        anchor: side === "from" ? edge.path.fromAnchor : edge.path.toAnchor,
      }
    }
    if (isPointEnd(end)) {
      return {
        node: null,
        port: undefined,
        point: {
          x: end.x,
          y: end.y,
        },
        anchor: undefined,
      }
    }
    const port = store.getPort(end)
    if (port) {
      return {
        node: port.node,
        port: port.id,
        point: undefined,
        anchor: port.anchor,
      }
    }
    return store.getNode(end)
      ? {
          node: end,
          port: undefined,
          point: undefined,
          anchor: undefined,
        }
      : null
  }
  const from = partsOf("from")
  const to = partsOf("to")
  if (!from || !to) return null
  // The four end fields are stripped from the path and set again from the new ends.
  const { fromPoint, toPoint, fromAnchor, toAnchor, ...rest } = edge.path
  const path: EdgePath = {
    ...rest,
    ...(from.point ? { fromPoint: from.point } : {}),
    ...(to.point ? { toPoint: to.point } : {}),
    ...(from.anchor ? { fromAnchor: from.anchor } : {}),
    ...(to.anchor ? { toAnchor: to.anchor } : {}),
  }
  return {
    from: from.node,
    to: to.node,
    ...(from.port !== undefined ? { fromPort: from.port } : {}),
    ...(to.port !== undefined ? { toPort: to.port } : {}),
    path,
  }
}

// Edge with one end moved to a target id and anchor; drops smoothStep points when the attach axis flips
export function edgeWithMovedEnd(
  store: Store,
  edge: EdgeRecord,
  side: "from" | "to",
  target: EdgeEnd,
  anchor: ResolvedAnchor | undefined,
): RebuiltEdge | null {
  const moved = edgeWithEnds(store, edge, {
    ...edgeEndIds(edge),
    [side]: target,
  })
  if (!moved) return moved
  const path = moved.path
  const anchorKey = side === "from" ? "fromAnchor" : "toAnchor"
  if (!isPointEnd(target) && !store.getPort(target)) {
    if (anchor) path[anchorKey] = anchor
    else delete path[anchorKey]
  }
  const portKey = side === "from" ? "fromPort" : "toPort"
  const axisBefore = endAttachAxis(store, edge[side], edge[portKey], edge.path[anchorKey])
  const axisAfter = endAttachAxis(store, moved[side], moved[portKey], path[anchorKey])
  if (path.type === "smoothStep" && axisBefore && axisAfter && axisBefore !== axisAfter) {
    delete path.points
  }
  return moved
}

// 'x' or 'y': the axis of the outline normal where an anchor attaches to a node, null when aimed at the centre
function attachAxisOf(
  node: NodeGeometry,
  anchor: ResolvedAnchor,
  isPort: boolean,
): "x" | "y" | null {
  const point = anchorPoint(node, anchor)
  const { bounds } = node
  if (
    !isPort &&
    pointInsideNode(node, point, INSIDE_TOLERANCE_SHARE * (bounds.width + bounds.height))
  ) {
    return null
  }
  const normal = isPort
    ? shapeGeometryOf(node.shape).normal(bounds, point)
    : insideAnchorNormal(node, point)
  return Math.abs(normal.x) >= Math.abs(normal.y) ? "x" : "y"
}

// 'x' or 'y': the axis of the outline normal where an end attaches, null when aimed at the centre
function endAttachAxis(
  store: Store,
  nodeId: NodeId | null,
  portId: PortId | undefined,
  pathAnchor: ResolvedAnchor | undefined,
): "x" | "y" | null {
  const anchor = portId === undefined ? pathAnchor : store.getPort(portId)?.anchor
  const node = nodeId === null ? undefined : store.getNode(nodeId)
  const bounds = node && store.getAbsoluteBounds(node.id)
  return anchor && node && bounds
    ? attachAxisOf(
        {
          id: node.id,
          bounds,
          shape: node.shape,
        },
        anchor,
        portId !== undefined,
      )
    : null
}

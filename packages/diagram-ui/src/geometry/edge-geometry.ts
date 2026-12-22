// Ported from diagram-ui's docs-site bundle (module 43809). See README.md.
import { segmentsBounds } from "../motion/path-geometry"
import { segmentsToPathData } from "../paths/path-data"
import type { Anchor, Point, Rect, ResolvedEnd, Segment } from "../types"

/**
 * The parts of a route that run inside the nodes (origin to border) at a cut end: segments, or
 * the two points of a straight line. TODO(port): paths/edge-ends.ts (`insideLinesOf`) owns this shape.
 */
export interface EdgeInsideParts {
  from?: readonly Segment[] | readonly [Point, Point]
  to?: readonly Segment[] | readonly [Point, Point]
}

/** What the engine computes for one edge each frame: its ends, the visible and hit paths and their bounds. */
export interface EdgeGeometry {
  from: ResolvedEnd
  to: ResolvedEnd
  segments: Segment[]
  /** The visible path's `d`. */
  d: string
  hitSegments: Segment[]
  /** The hit path's `d`, the same string when the paths are one. */
  hitD: string
  bounds: Rect
  inside?: EdgeInsideParts
}

/** The edge end keys an edge merges into its path: anchors and free points. */
export interface EdgePathEnds {
  fromAnchor?: Anchor
  toAnchor?: Anchor
  fromPoint?: Point
  toPoint?: Point
}

// boundsUnion(a, b): the box around two rects
export function boundsUnion(left: Rect, right: Rect): Rect {
  const x = Math.min(left.x, right.x)
  const y = Math.min(left.y, right.y)
  return {
    x,
    y,
    width: Math.max(left.x + left.width, right.x + right.width) - x,
    height: Math.max(left.y + left.height, right.y + right.height) - y,
  }
}

// edgeGeometryFromSegments({ from, to, visible, hit, inside }): the edge geometry record { from, to, segments, d, hitSegments, hitD, bounds, inside? } with path d strings and the bounds of the visible and hit paths
export function edgeGeometryFromSegments({
  from,
  to,
  visible,
  hit,
  inside,
}: {
  from: ResolvedEnd
  to: ResolvedEnd
  visible: Segment[]
  hit: Segment[]
  inside?: EdgeInsideParts
}): EdgeGeometry {
  const visibleBounds = segmentsBounds(visible)
  const hitBounds = segmentsBounds(hit)
  const bounds: Rect =
    visibleBounds && hitBounds
      ? boundsUnion(visibleBounds, hitBounds)
      : (visibleBounds ?? hitBounds ?? { ...from.point, width: 0, height: 0 })
  const d = segmentsToPathData(visible)
  return {
    from,
    to,
    segments: visible,
    d,
    hitSegments: hit,
    hitD: visible === hit ? d : segmentsToPathData(hit),
    bounds,
    ...(inside ? { inside } : {}),
  }
}

// pathEndpointsOf(routed): { from: fromAnchor, to: toAnchor, fromPoint, toPoint } from a routed path
export function pathEndpointsOf(path: EdgePathEnds): {
  from: Anchor | undefined
  to: Anchor | undefined
  fromPoint: Point | undefined
  toPoint: Point | undefined
} {
  return {
    from: path.fromAnchor,
    to: path.toAnchor,
    fromPoint: path.fromPoint,
    toPoint: path.toPoint,
  }
}

// pathHandlePointsOf(points): the interior points of a path's point list, or the midpoint of its two ends when it has none; null without points (where edge path handles sit)
export function pathHandlePointsOf(points: readonly Point[] | null | undefined): Point[] | null {
  const first = points?.[0]
  const last = points?.[points.length - 1]
  if (!(points && first && last)) return null
  if (points.length > 2) return points.slice(1, -1)
  return [{ x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 }]
}

// sameDirection(u, v): two unit vectors point the same way (dot product > 1 - 1e-6)
export function pointsSameDirection(left: Point, right: Point): boolean {
  return left.x * right.x + left.y * right.y > 1 - 1e-6
}

// 64: the deepest parent chain the geometry walks follow
export const MAX_NESTING_DEPTH = 64

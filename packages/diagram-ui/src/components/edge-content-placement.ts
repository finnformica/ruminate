// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { flattenSegments, pathDirectionAt, pointDistance } from "../motion/path-geometry"
import type { EdgeContentSide, Point, Segment } from "../types"

/** A point on the path and the unit shift (per axis, -1..1) that puts content beside it. */
export interface PathPlacement {
  point: Point
  shift: Point
}

/** Where a path crosses a point in diagram space: its parameter, the point and the distance to it. */
export interface PathNearestPoint {
  at: number
  point: Point
  distance: number
}

// The point at a fraction of a path's length, walking its flattened polyline
function pointAtPathFraction(segments: readonly Segment[], at: number): Point | undefined {
  const points: Point[] = flattenSegments(segments)
  const first = points[0]
  if (!first) return
  const lengths = [0]
  for (let index = 1; index < points.length; index++) {
    lengths.push(lengths[index - 1] + pointDistance(points[index - 1], points[index]))
  }
  const total = lengths[lengths.length - 1]
  if (total === 0) return { ...first }
  const target = Math.min(1, Math.max(0, at)) * total
  for (let index = 1; index < points.length; index++) {
    const length = lengths[index]
    if (target <= length) {
      const previousLength = lengths[index - 1]
      const start = points[index - 1]
      const end = points[index]
      const fraction =
        length > previousLength ? (target - previousLength) / (length - previousLength) : 0
      return {
        x: start.x + (end.x - start.x) * fraction,
        y: start.y + (end.y - start.y) * fraction,
      }
    }
  }
  return { ...points[points.length - 1] }
}

// Point at a fraction of a path's length plus a unit perpendicular shift for side left/right/on
export function pointAlongPathWithSide(
  segments: readonly Segment[],
  at: number,
  side: EdgeContentSide,
): PathPlacement | undefined {
  const point = pointAtPathFraction(segments, at)
  if (!point) return
  const direction: Point | undefined = side === "on" ? undefined : pathDirectionAt(segments, at)
  if (!direction) return { point, shift: { x: 0, y: 0 } }
  const sign = side === "left" ? 1 : -1
  const normal = { x: sign * direction.y, y: -sign * direction.x }
  const scale = Math.max(Math.abs(normal.x), Math.abs(normal.y))
  return { point, shift: { x: normal.x / scale, y: normal.y / scale } }
}

// Distance of a point from the path at `at`, signed by which side of the tangent it is on
export function signedSideDistance(
  segments: readonly Segment[],
  point: Point,
  nearest: PathNearestPoint,
): number {
  const direction: Point | undefined = pathDirectionAt(segments, nearest.at)
  if (!direction) return 0
  const cross =
    direction.x * (point.y - nearest.point.y) - direction.y * (point.x - nearest.point.x)
  return cross < 0 ? nearest.distance : -nearest.distance
}

// EdgeContent side to sign: left 1, on 0, right -1
export const CONTENT_SIDE_SIGN: Record<EdgeContentSide, 1 | 0 | -1> = {
  left: 1,
  on: 0,
  right: -1,
}

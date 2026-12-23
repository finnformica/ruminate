// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { pointAdd } from "../motion/path-geometry"
import type { PathConfig, Point, ResolvedAnchor, ResolvedEnd } from "../types"

// True when two points are within 1e-6 (Manhattan distance)
export const samePoint = (a: Point, b: Point): boolean =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 1e-6

// Returns the path config with every `points` entry shifted by a delta (a config without `points` gets an empty array, as the bundle does)
export function translatePathPoints(path: PathConfig, delta: Point): PathConfig {
  return {
    ...path,
    points: pathPointsOf(path).map((point) => pointAdd(point, delta)),
  } as PathConfig
}

// The `points` array of a path config, or [] when it has none
export function pathPointsOf(path: PathConfig): readonly Point[] {
  return ("points" in path ? path.points : undefined) ?? []
}

/** An edge's ends as the edge geometry store interpolates them: the resolved anchors and the free points. */
export interface PathEnds {
  from?: ResolvedAnchor
  to?: ResolvedAnchor
  fromPoint?: Point
  toPoint?: Point
}

// Interpolates an anchor (x, y, offsetX, offsetY) between two anchors at t (returns `to` when either is missing)
function lerpAnchor(
  from: ResolvedAnchor | undefined,
  to: ResolvedAnchor | undefined,
  t: number,
): ResolvedAnchor | undefined {
  if (!from || !to) return to
  const anchor: ResolvedAnchor = {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
  }
  const fromOffsetX = from.offsetX ?? 0
  const toOffsetX = to.offsetX ?? 0
  const offsetX = fromOffsetX + (toOffsetX - fromOffsetX) * t
  const fromOffsetY = from.offsetY ?? 0
  const toOffsetY = to.offsetY ?? 0
  const offsetY = fromOffsetY + (toOffsetY - fromOffsetY) * t
  if (offsetX) anchor.offsetX = offsetX
  if (offsetY) anchor.offsetY = offsetY
  return anchor
}

// Interpolates a point between two points at t (returns `to` when either is missing)
function lerpPoint(from: Point | undefined, to: Point | undefined, t: number): Point | undefined {
  if (!from || !to) return to
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
  }
}

// Interpolates an edge's end record (from/to anchors, fromPoint/toPoint) at t
export function lerpPathEnds(from: PathEnds, to: PathEnds, t: number): PathEnds {
  return {
    from: lerpAnchor(from.from, to.from, t),
    to: lerpAnchor(from.to, to.to, t),
    fromPoint: lerpPoint(from.fromPoint, to.fromPoint, t),
    toPoint: lerpPoint(from.toPoint, to.toPoint, t),
  }
}

// Interpolates an edge end {point, normal} at t keeping the start normal (the glide of a reconnected end)
export function lerpEndKeepNormal(from: ResolvedEnd, to: ResolvedEnd, t: number): ResolvedEnd {
  return {
    point: {
      x: from.point.x + (to.point.x - from.point.x) * t,
      y: from.point.y + (to.point.y - from.point.y) * t,
    },
    normal: from.normal,
  }
}

// Interpolates an edge end {point, normal} at t, renormalising the blended normal (falls back to the end normal when it vanishes)
export function lerpEndWithNormal(from: ResolvedEnd, to: ResolvedEnd, t: number): ResolvedEnd {
  const point: Point = {
    x: from.point.x + (to.point.x - from.point.x) * t,
    y: from.point.y + (to.point.y - from.point.y) * t,
  }
  const normalX = from.normal.x + (to.normal.x - from.normal.x) * t
  const normalY = from.normal.y + (to.normal.y - from.normal.y) * t
  const length = Math.hypot(normalX, normalY)
  return {
    point,
    normal: length > 1e-9 ? { x: normalX / length, y: normalY / length } : to.normal,
  }
}

// Ported from diagram-ui's docs-site bundle (module 40663). See README.md.
import { pointNormalize } from "../motion/path-geometry"
import type { CustomShape, Point, Rect, ShapeSpec } from "../types"
import { outlineSegmentsOf, type OutlineShapeKind } from "./shape-outlines"
import {
  diamondGeometry,
  ellipseGeometry,
  pillGeometry,
  rectGeometry,
  roundedRectGeometry,
} from "./shape-primitives"

/** The geometry of a shape, as the library follows it: the three functions of a CustomShape. */
export type ShapeGeometry = CustomShape

/** A rect's centre and half axes: `a` is half the width, `h` half the height. */
export interface HalfExtents {
  cx: number
  cy: number
  a: number
  h: number
}

/** A side's distance from a point and its outward unit normal, for nearestSidesNormal. */
export interface SideDistance {
  d: number
  n: Point
}

// { x: 1, y: 0 }: the outward normal returned when none can be computed
export const DEFAULT_NORMAL: Point = { x: 1, y: 0 }

// shapeGeometryOf(spec: ShapeSpec): the CustomShape-like geometry for the spec's kind; an unknown kind (triangle, star, cylinder, heart) builds one from its outline polygon (export j)
export function shapeGeometryOf(spec: ShapeSpec): ShapeGeometry {
  switch (spec.kind) {
    case "rect":
      return rectGeometry
    case "roundedRect":
      return roundedRectGeometry(spec.radius)
    case "ellipse":
      return ellipseGeometry
    case "diamond":
      return diamondGeometry
    case "pill":
      return pillGeometry
    case "custom":
      return spec.shape
    default: {
      // TODO(port): built anew on every call, unlike the cached geometries above; whether callers rely on identity is unknown.
      const kind: OutlineShapeKind = spec.kind
      return {
        intersect(bounds, from, toward) {
          const ray = { x: toward.x - from.x, y: toward.y - from.y }
          if (!pointNormalize(ray)) return null
          if (bounds.width <= 0 || bounds.height <= 0) {
            return rectGeometry.intersect(bounds, from, toward)
          }
          // The ray in the outline's unit coordinates.
          const originX = (from.x - bounds.x) / bounds.width
          const originY = (from.y - bounds.y) / bounds.height
          const dirX = ray.x / bounds.width
          const dirY = ray.y / bounds.height
          let nearest = Infinity
          let farthest = 0
          let fromInside = false
          for (const { a: start, b: end } of outlineSegmentsOf(kind)) {
            const edgeX = end.x - start.x
            const edgeY = end.y - start.y
            const denominator = dirX * edgeY - dirY * edgeX
            if (denominator === 0) continue
            const t = ((start.x - originX) * edgeY - (start.y - originY) * edgeX) / denominator
            const u = ((start.x - originX) * dirY - (start.y - originY) * dirX) / denominator
            if (t < 0 || u < -1e-9 || u > 1 + 1e-9) continue
            if (t < nearest) {
              nearest = t
              fromInside = denominator > 0
            }
            farthest = Math.max(farthest, t)
          }
          if (nearest === Infinity) return null
          const hit = fromInside ? farthest : nearest
          return { x: from.x + ray.x * hit, y: from.y + ray.y * hit }
        },
        normal: (bounds, point) =>
          bounds.width > 0 && bounds.height > 0
            ? outlineNormalAt(kind, bounds, point)
            : rectNormalAt(bounds, point),
        pointAt(bounds, t) {
          const pieces = outlineSegmentsOf(kind).map(({ a: start, b: end }) => ({
            a: start,
            end,
            length: Math.hypot((end.x - start.x) * bounds.width, (end.y - start.y) * bounds.height),
          }))
          let remaining = wrapUnit(t) * pieces.reduce((sum, piece) => sum + piece.length, 0)
          const {
            a: start,
            end,
            length,
          } = pieces.find(({ length }) => {
            if (remaining <= length) return true
            remaining -= length
            return false
          }) ?? { ...pieces[0], length: 0 }
          const share = length > 0 ? remaining / length : 0
          return {
            x: bounds.x + (start.x + (end.x - start.x) * share) * bounds.width,
            y: bounds.y + (start.y + (end.y - start.y) * share) * bounds.height,
          }
        },
      }
    }
  }
}

// The outward normal of an outline shape at a point: the triangle's nearest side, the cylinder's caps (the top and bottom 12% of the height) or vertical sides, else away from the centre
function outlineNormalAt(kind: OutlineShapeKind, bounds: Rect, point: Point): Point {
  const { cx, cy, a: halfWidth, h: halfHeight } = halfExtentsOf(bounds)
  if (kind === "triangle") {
    return nearestSidesNormal(
      outlineSegmentsOf(kind).map((segment) => {
        // Zero-length segments are dropped by outlineSegmentsOf, so the normal is never null.
        const normal = pointNormalize({
          x: (segment.b.y - segment.a.y) * bounds.height,
          y: (segment.a.x - segment.b.x) * bounds.width,
        })!
        const dx = point.x - bounds.x - segment.a.x * bounds.width
        const dy = point.y - bounds.y - segment.a.y * bounds.height
        return { d: Math.abs(dx * normal.x + dy * normal.y), n: normal }
      }),
    )
  }
  if (kind === "cylinder") {
    // TODO(port): 0.12 matches the outline's lid at y=12 of 100.
    const capHeight = 2 * halfHeight * 0.12
    const capOffset =
      Math.sign(point.y - cy) * Math.max(0, Math.abs(point.y - cy) - (halfHeight - capHeight))
    if (capOffset === 0) return { x: point.x < cx ? -1 : 1, y: 0 }
    return (
      pointNormalize({
        x: (point.x - cx) / (halfWidth * halfWidth),
        y: capOffset / (capHeight * capHeight),
      }) ?? DEFAULT_NORMAL
    )
  }
  return pointNormalize({ x: point.x - cx, y: point.y - cy }) ?? DEFAULT_NORMAL
}

// halfExtentsOf(rect): { cx, cy, a: width/2, h: height/2 }
export function halfExtentsOf(rect: Rect): HalfExtents {
  return {
    cx: rect.x + rect.width / 2,
    cy: rect.y + rect.height / 2,
    a: rect.width / 2,
    h: rect.height / 2,
  }
}

// rayHitParam(tEnter, tLeave): the ray parameter to use, tEnter when >= 0 (from outside) else tLeave when >= 0 (from inside), null when the ray misses
export function rayHitParam(tEnter: number, tLeave: number): number | null {
  if (tEnter > tLeave) return null
  if (tEnter >= 0) return tEnter
  return tLeave >= 0 ? tLeave : null
}

// wrapUnit(t): t modulo 1 in [0, 1), with 1 mapping to 0 (outline parameter)
export function wrapUnit(t: number): number {
  const fraction = t - Math.floor(t)
  return fraction === 1 ? 0 : fraction
}

// nearestSidesNormal([{ d, n }]): sums the normals of every side tied for the smallest distance, normalised (so a corner gets the diagonal)
export function nearestSidesNormal(sides: readonly SideDistance[]): Point {
  let smallest = Infinity
  for (const side of sides) smallest = Math.min(smallest, side.d)
  let sumX = 0
  let sumY = 0
  for (const side of sides) {
    if (side.d - smallest <= 1e-9 * Math.max(1, Math.abs(smallest))) {
      sumX += side.n.x
      sumY += side.n.y
    }
  }
  return pointNormalize({ x: sumX, y: sumY }) ?? DEFAULT_NORMAL
}

// rayRectParams(rect, origin, dir): slab test, [tEnter, tLeave] of the ray against the rect; [1, 0] when it misses on a flat axis
export function rayRectParams(rect: Rect, origin: Point, dir: Point): [number, number] {
  let tEnter = -Infinity
  let tLeave = Infinity
  const slabs: [number, number, number, number][] = [
    [origin.x, dir.x, rect.x, rect.x + rect.width],
    [origin.y, dir.y, rect.y, rect.y + rect.height],
  ]
  for (const [position, speed, low, high] of slabs) {
    if (Math.abs(speed) < 1e-15) {
      if (position < low || position > high) return [1, 0]
      continue
    }
    let tLow = (low - position) / speed
    let tHigh = (high - position) / speed
    if (tLow > tHigh) [tLow, tHigh] = [tHigh, tLow]
    tEnter = Math.max(tEnter, tLow)
    tLeave = Math.min(tLeave, tHigh)
  }
  return [tEnter, tLeave]
}

// rectNormalAt(rect, point): outward normal of a rect at a point (towards the point when it is outside, nearest side(s) when on/inside)
export function rectNormalAt(rect: Rect, point: Point): Point {
  const right = rect.x + rect.width
  const bottom = rect.y + rect.height
  const epsilon = 1e-9 * Math.max(1, rect.width, rect.height)
  if (
    point.x < rect.x - epsilon ||
    point.x > right + epsilon ||
    point.y < rect.y - epsilon ||
    point.y > bottom + epsilon
  ) {
    const clamped = {
      x: Math.min(Math.max(point.x, rect.x), right),
      y: Math.min(Math.max(point.y, rect.y), bottom),
    }
    return pointNormalize({ x: point.x - clamped.x, y: point.y - clamped.y }) ?? DEFAULT_NORMAL
  }
  return nearestSidesNormal([
    { d: Math.abs(point.x - rect.x), n: { x: -1, y: 0 } },
    { d: Math.abs(right - point.x), n: { x: 1, y: 0 } },
    { d: Math.abs(point.y - rect.y), n: { x: 0, y: -1 } },
    { d: Math.abs(bottom - point.y), n: { x: 0, y: 1 } },
  ])
}

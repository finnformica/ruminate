// Ported from diagram-ui's docs-site bundle (module 40663). See README.md.
import { pointNormalize } from "../motion/path-geometry"
import type { Point, Rect } from "../types"
import {
  DEFAULT_NORMAL,
  halfExtentsOf,
  nearestSidesNormal,
  rayHitParam,
  rayRectParams,
  rectNormalAt,
  wrapUnit,
  type ShapeGeometry,
} from "./shape-geometry"
import type { OutlineSegment, OutlineShapeKind } from "./shape-outlines"
import { numberOrDefault } from "../util/number-guards"

// the rect() shape's geometry: slab intersection, rectNormalAt, pointAt via roundedRectPointAt with radius 0
export const rectGeometry: ShapeGeometry = {
  intersect(bounds, from, toward) {
    const ray = { x: toward.x - from.x, y: toward.y - from.y }
    if (!pointNormalize(ray)) return null
    const hit = rayHitParam(...rayRectParams(bounds, from, ray))
    return hit === null ? null : { x: from.x + ray.x * hit, y: from.y + ray.y * hit }
  },
  normal: rectNormalAt,
  pointAt: (bounds, t) => roundedRectPointAt(bounds, 0, t),
}

// clampCornerRadius(rect, radius): the radius as a finite number, at most half the width and height
function clampCornerRadius(bounds: Rect, radius: number): number {
  return Math.max(
    0,
    Math.min(numberOrDefault(radius, "finite", 0, ""), bounds.width / 2, bounds.height / 2),
  )
}

// cornerArcCentreOf(rect, radius, point): the centre of the corner arc the point lies in, null when the point is in a straight-side zone or radius <= 0
function cornerArcCentreOf(bounds: Rect, radius: number, point: Point): Point | null {
  if (radius <= 0) return null
  const { cx, cy, a: halfWidth, h: halfHeight } = halfExtentsOf(bounds)
  const dx = point.x - cx
  const dy = point.y - cy
  if (Math.abs(dx) <= halfWidth - radius || Math.abs(dy) <= halfHeight - radius) return null
  return {
    x: cx + Math.sign(dx) * (halfWidth - radius),
    y: cy + Math.sign(dy) * (halfHeight - radius),
  }
}

// roundedRectGeometry(radius): the roundedRect(radius) shape's geometry; intersects the box then re-solves against the corner circle when the hit is in a corner
export function roundedRectGeometry(radius: number): ShapeGeometry {
  return {
    intersect(bounds, from, toward) {
      const ray = { x: toward.x - from.x, y: toward.y - from.y }
      if (!pointNormalize(ray)) return null
      const [tEnter, tLeave] = rayRectParams(bounds, from, ray)
      const boxHit = rayHitParam(tEnter, tLeave)
      if (boxHit === null) return null
      const boxPoint = { x: from.x + ray.x * boxHit, y: from.y + ray.y * boxHit }
      const cornerRadius = clampCornerRadius(bounds, radius)
      const centre = cornerArcCentreOf(bounds, cornerRadius, boxPoint)
      if (!centre) return boxPoint
      // The ray against the corner circle: |from + ray * t - centre| = cornerRadius.
      const offsetX = from.x - centre.x
      const offsetY = from.y - centre.y
      const quadratic = ray.x * ray.x + ray.y * ray.y
      const linear = 2 * (offsetX * ray.x + offsetY * ray.y)
      const discriminant =
        linear * linear -
        4 * quadratic * (offsetX * offsetX + offsetY * offsetY - cornerRadius * cornerRadius)
      if (discriminant < 0) return null
      const root = Math.sqrt(discriminant)
      const t =
        boxHit === tEnter ? (-linear - root) / (2 * quadratic) : (-linear + root) / (2 * quadratic)
      return { x: from.x + ray.x * t, y: from.y + ray.y * t }
    },
    normal(bounds, point) {
      const cornerRadius = clampCornerRadius(bounds, radius)
      const centre = cornerArcCentreOf(bounds, cornerRadius, point)
      if (!centre) return rectNormalAt(bounds, point)
      return (
        pointNormalize({ x: point.x - centre.x, y: point.y - centre.y }) ??
        rectNormalAt(bounds, point)
      )
    },
    pointAt: (bounds, t) => roundedRectPointAt(bounds, clampCornerRadius(bounds, radius), t),
  }
}

// the pill() shape: roundedRectGeometry(Number.MAX_VALUE), so the radius clamps to half the smaller side
export const pillGeometry: ShapeGeometry = roundedRectGeometry(Number.MAX_VALUE)

/** One of the 9 pieces of a rounded rect's outline: its length and the point a share of the way along it. */
interface OutlinePiece {
  len: number
  at: (share: number) => Point
}

// roundedRectPointAt(rect, radius, t): the point t (0-1) of the way round a rounded rect, starting at the top middle going clockwise, by arc length over its 9 segments
function roundedRectPointAt(bounds: Rect, radius: number, t: number): Point {
  const { cx, cy, a: halfWidth, h: halfHeight } = halfExtentsOf(bounds)
  const straightWidth = 2 * (halfWidth - radius)
  const straightHeight = 2 * (halfHeight - radius)
  const arcLength = (Math.PI / 2) * radius
  const pieces: OutlinePiece[] = [
    {
      len: straightWidth / 2,
      at: (share) => ({ x: cx + (straightWidth / 2) * share, y: cy - halfHeight }),
    },
    {
      len: arcLength,
      at: (share) =>
        arcPoint(
          cx + halfWidth - radius,
          cy - halfHeight + radius,
          -Math.PI / 2 + (share * Math.PI) / 2,
        ),
    },
    {
      len: straightHeight,
      at: (share) => ({ x: cx + halfWidth, y: cy - halfHeight + radius + share * straightHeight }),
    },
    {
      len: arcLength,
      at: (share) =>
        arcPoint(cx + halfWidth - radius, cy + halfHeight - radius, (share * Math.PI) / 2),
    },
    {
      len: straightWidth,
      at: (share) => ({ x: cx + halfWidth - radius - share * straightWidth, y: cy + halfHeight }),
    },
    {
      len: arcLength,
      at: (share) =>
        arcPoint(
          cx - halfWidth + radius,
          cy + halfHeight - radius,
          Math.PI / 2 + (share * Math.PI) / 2,
        ),
    },
    {
      len: straightHeight,
      at: (share) => ({ x: cx - halfWidth, y: cy + halfHeight - radius - share * straightHeight }),
    },
    {
      len: arcLength,
      at: (share) =>
        arcPoint(
          cx - halfWidth + radius,
          cy - halfHeight + radius,
          Math.PI + (share * Math.PI) / 2,
        ),
    },
    {
      len: straightWidth / 2,
      at: (share) => ({
        x: cx - halfWidth + radius + (straightWidth / 2) * share,
        y: cy - halfHeight,
      }),
    },
  ]
  function arcPoint(centreX: number, centreY: number, angle: number): Point {
    return { x: centreX + radius * Math.cos(angle), y: centreY + radius * Math.sin(angle) }
  }
  const total = pieces.reduce((sum, piece) => sum + piece.len, 0)
  if (total <= 0) return { x: cx, y: cy }
  let remaining = wrapUnit(t) * total
  for (const piece of pieces) {
    if (remaining <= piece.len && piece.len > 0) return piece.at(remaining / piece.len)
    remaining -= piece.len
  }
  return { x: cx, y: cy - halfHeight }
}

/** The cumulative arc-length table of an ellipse's outline, keyed by its half axes. */
interface EllipseArcTable {
  a: number
  h: number
  table: Float64Array
}

// memo of the last ellipse's cumulative arc-length table (257 entries) keyed by its half axes
let ellipseArcTableCache: EllipseArcTable | null = null

// The arc-length table of the ellipse with half axes (a, h): 256 steps round from the top, cached for the last axes asked for
function ellipseArcTableOf(a: number, h: number): Float64Array {
  if (ellipseArcTableCache && ellipseArcTableCache.a === a && ellipseArcTableCache.h === h) {
    return ellipseArcTableCache.table
  }
  const table = new Float64Array(257)
  let previous: Point = { x: 0, y: -h }
  for (let index = 1; index <= 256; index++) {
    const angle = (index / 256) * 2 * Math.PI
    const point = { x: a * Math.sin(angle), y: -h * Math.cos(angle) }
    table[index] = (table[index - 1] ?? 0) + Math.hypot(point.x - previous.x, point.y - previous.y)
    previous = point
  }
  ellipseArcTableCache = { a, h, table }
  return table
}

// the ellipse() shape's geometry: quadratic ray intersection, gradient normal, pointAt by arc length through the cached table
export const ellipseGeometry: ShapeGeometry = {
  intersect(bounds, from, toward) {
    const { cx, cy, a: halfWidth, h: halfHeight } = halfExtentsOf(bounds)
    const ray = { x: toward.x - from.x, y: toward.y - from.y }
    if (!pointNormalize(ray)) return null
    if (halfWidth <= 0 || halfHeight <= 0) return rectGeometry.intersect(bounds, from, toward)
    // The ray in the unit circle's coordinates.
    const originX = (from.x - cx) / halfWidth
    const originY = (from.y - cy) / halfHeight
    const dirX = ray.x / halfWidth
    const dirY = ray.y / halfHeight
    const quadratic = dirX * dirX + dirY * dirY
    const linear = 2 * (originX * dirX + originY * dirY)
    const discriminant =
      linear * linear - 4 * quadratic * (originX * originX + originY * originY - 1)
    if (discriminant < 0) return null
    const root = Math.sqrt(discriminant)
    const hit = rayHitParam((-linear - root) / (2 * quadratic), (-linear + root) / (2 * quadratic))
    return hit === null ? null : { x: from.x + ray.x * hit, y: from.y + ray.y * hit }
  },
  normal(bounds, point) {
    const { cx, cy, a: halfWidth, h: halfHeight } = halfExtentsOf(bounds)
    if (halfWidth <= 0 || halfHeight <= 0) return rectNormalAt(bounds, point)
    return (
      pointNormalize({
        x: (point.x - cx) / (halfWidth * halfWidth),
        y: (point.y - cy) / (halfHeight * halfHeight),
      }) ?? DEFAULT_NORMAL
    )
  },
  pointAt(bounds, t) {
    const { cx, cy, a: halfWidth, h: halfHeight } = halfExtentsOf(bounds)
    const table = ellipseArcTableOf(halfWidth, halfHeight)
    const total = table[256] ?? 0
    const target = wrapUnit(t) * total
    // Binary search for the step the target length falls in.
    let low = 0
    let high = 256
    while (high - low > 1) {
      const middle = (low + high) >> 1
      if ((table[middle] ?? 0) <= target) low = middle
      else high = middle
    }
    const lowLength = table[low] ?? 0
    const stepLength = (table[high] ?? 0) - lowLength
    const angle =
      ((low + (stepLength > 0 ? (target - lowLength) / stepLength : 0)) / 256) * 2 * Math.PI
    return { x: cx + halfWidth * Math.sin(angle), y: cy - halfHeight * Math.cos(angle) }
  },
}

/** A side of a diamond as a half-plane: points p with n · p <= k are inside. */
interface HalfPlane {
  n: Point
  k: number
}

// diamondHalfPlanesOf(a, h): the four sides of a diamond with half axes a, h as { n: unit normal, k: offset } half-planes
function diamondHalfPlanesOf(a: number, h: number): HalfPlane[] {
  const diagonal = Math.hypot(a, h)
  return [
    { n: { x: h / diagonal, y: -a / diagonal }, k: (a * h) / diagonal },
    { n: { x: h / diagonal, y: a / diagonal }, k: (a * h) / diagonal },
    { n: { x: -h / diagonal, y: a / diagonal }, k: (a * h) / diagonal },
    { n: { x: -h / diagonal, y: -a / diagonal }, k: (a * h) / diagonal },
  ]
}

// the diamond() shape's geometry: half-plane clipping for intersect, nearest side normal, pointAt linear between its four corners
export const diamondGeometry: ShapeGeometry = {
  intersect(bounds, from, toward) {
    const { cx, cy, a: halfWidth, h: halfHeight } = halfExtentsOf(bounds)
    const ray = { x: toward.x - from.x, y: toward.y - from.y }
    if (!pointNormalize(ray)) return null
    if (halfWidth <= 0 || halfHeight <= 0) return rectGeometry.intersect(bounds, from, toward)
    const origin = { x: from.x - cx, y: from.y - cy }
    let tEnter = -Infinity
    let tLeave = Infinity
    for (const { n: normal, k: offset } of diamondHalfPlanesOf(halfWidth, halfHeight)) {
      const speed = normal.x * ray.x + normal.y * ray.y
      const distance = offset - (normal.x * origin.x + normal.y * origin.y)
      if (Math.abs(speed) < 1e-15) {
        if (distance < 0) return null
        continue
      }
      const t = distance / speed
      if (speed > 0) tLeave = Math.min(tLeave, t)
      else tEnter = Math.max(tEnter, t)
    }
    const hit = rayHitParam(tEnter, tLeave)
    return hit === null ? null : { x: from.x + ray.x * hit, y: from.y + ray.y * hit }
  },
  normal(bounds, point) {
    const { cx, cy, a: halfWidth, h: halfHeight } = halfExtentsOf(bounds)
    if (halfWidth <= 0 || halfHeight <= 0) return rectNormalAt(bounds, point)
    const offset = { x: point.x - cx, y: point.y - cy }
    return nearestSidesNormal(
      diamondHalfPlanesOf(halfWidth, halfHeight).map(({ n: normal, k }) => ({
        d: Math.abs(k - (normal.x * offset.x + normal.y * offset.y)),
        n: normal,
      })),
    )
  },
  pointAt(bounds, t) {
    const { cx, cy, a: halfWidth, h: halfHeight } = halfExtentsOf(bounds)
    const corners: Point[] = [
      { x: cx, y: cy - halfHeight },
      { x: cx + halfWidth, y: cy },
      { x: cx, y: cy + halfHeight },
      { x: cx - halfWidth, y: cy },
    ]
    const position = 4 * wrapUnit(t)
    const index = Math.min(3, Math.floor(position))
    const share = position - index
    const start = corners[index] ?? corners[0]
    const end = corners[(index + 1) % 4] ?? corners[0]
    return start && end
      ? { x: start.x + (end.x - start.x) * share, y: start.y + (end.y - start.y) * share }
      : { x: cx, y: cy }
  },
}

// outline point lists for triangle, star, cylinder, heart in a 100x100 box: 2-number entries are line-to points, 6-number entries cubic-bezier controls + end (the SVG paths in the Shapes docs) (export A)
export const SHAPE_OUTLINES: Record<OutlineShapeKind, readonly (readonly number[])[]> = {
  triangle: [
    [50, 0],
    [100, 100],
    [0, 100],
  ],
  star: [
    [50, 0],
    [65.45, 32.92],
    [100, 38.2],
    [75, 63.82],
    [80.9, 100],
    [50, 82.92],
    [19.1, 100],
    [25, 63.82],
    [0, 38.2],
    [34.55, 32.92],
  ],
  cylinder: [
    [50, 0],
    [77.61, 0, 100, 5.37, 100, 12],
    [100, 88],
    [100, 94.63, 77.61, 100, 50, 100],
    [22.39, 100, 0, 94.63, 0, 88],
    [0, 12],
    [0, 5.37, 22.39, 0, 50, 0],
  ],
  heart: [
    [50, 18],
    [57, 4, 66, 0, 74, 0],
    [89, 0, 100, 12, 100, 30],
    [100, 55, 72, 80, 50, 100],
    [28, 80, 0, 55, 0, 30],
    [0, 12, 11, 0, 26, 0],
    [34, 0, 43, 4, 50, 18],
  ],
}

// memo kind -> flattened outline segments
export const outlineSegmentsCache = new Map<OutlineShapeKind, OutlineSegment[]>()

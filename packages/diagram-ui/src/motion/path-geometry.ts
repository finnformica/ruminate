// Ported from diagram-ui's docs-site bundle (module 19156). See README.md.
import type { Point, Rect, Segment } from "../types"

/** An SVG arc segment, in endpoint form. */
export type ArcSegment = Extract<Segment, { type: "A" }>

/** An arc in centre form: centre, radii, the rotation's cos and sin, start angle and sweep angle. */
export interface ArcCenter {
  cx: number
  cy: number
  rx: number
  ry: number
  cos: number
  sin: number
  start: number
  sweep: number
}

/** The nearest point of a path to a point: how far along (0–1 of its length), where, and how far away. */
export interface PathPointHit {
  at: number
  point: Point
  distance: number
}

// SVG arc (endpoint form) to centre form: cx, cy, rx, ry, cos, sin, start angle, sweep angle; null when degenerate
export function arcCenterOf(start: Point, arc: ArcSegment): ArcCenter | null {
  let rx = Math.abs(arc.rx)
  let ry = Math.abs(arc.ry)
  if (rx === 0 || ry === 0 || (start.x === arc.x && start.y === arc.y)) return null
  const rotation = (arc.rotation * Math.PI) / 180
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)
  const dx = (start.x - arc.x) / 2
  const dy = (start.y - arc.y) / 2
  // The half-chord in the ellipse's own frame
  const x1 = cos * dx + sin * dy
  const y1 = -sin * dx + cos * dy
  const radiiCheck = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
  if (radiiCheck > 1) {
    rx *= Math.sqrt(radiiCheck)
    ry *= Math.sqrt(radiiCheck)
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
  const denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1
  const sign =
    (arc.largeArc === arc.sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / denominator))
  const cx1 = (sign * rx * y1) / ry
  const cy1 = (-sign * ry * x1) / rx
  const angleBetween = (ux: number, uy: number, vx: number, vy: number): number =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const startAngle = angleBetween(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
  let sweepAngle = angleBetween(
    (x1 - cx1) / rx,
    (y1 - cy1) / ry,
    (-x1 - cx1) / rx,
    (-y1 - cy1) / ry,
  )
  if (!arc.sweep && sweepAngle > 0) sweepAngle -= 2 * Math.PI
  if (arc.sweep && sweepAngle < 0) sweepAngle += 2 * Math.PI
  return {
    cx: cos * cx1 - sin * cy1 + (start.x + arc.x) / 2,
    cy: sin * cx1 + cos * cy1 + (start.y + arc.y) / 2,
    rx,
    ry,
    cos,
    sin,
    start: startAngle,
    sweep: sweepAngle,
  }
}

// Point on a centre-form arc at an angle
export function arcPointAt(arc: ArcCenter, angle: number): Point {
  const x = arc.rx * Math.cos(angle)
  const y = arc.ry * Math.sin(angle)
  return {
    x: arc.cos * x - arc.sin * y + arc.cx,
    y: arc.sin * x + arc.cos * y + arc.cy,
  }
}

// Tangent direction of a centre-form arc at an angle, following its sweep
export function arcTangentAt(arc: ArcCenter, angle: number): Point {
  const direction = arc.sweep < 0 ? -1 : 1
  const x = -arc.rx * Math.sin(angle) * direction
  const y = arc.ry * Math.cos(angle) * direction
  return {
    x: arc.cos * x - arc.sin * y,
    y: arc.sin * x + arc.cos * y,
  }
}

// a + b
export const pointAdd = (left: Point, right: Point): Point => ({
  x: left.x + right.x,
  y: left.y + right.y,
})
// a - b
export const pointSub = (left: Point, right: Point): Point => ({
  x: left.x - right.x,
  y: left.y - right.y,
})
// point * scalar
export const pointScale = (point: Point, factor: number): Point => ({
  x: point.x * factor,
  y: point.y * factor,
})
// Dot product
export const pointDot = (left: Point, right: Point): number => left.x * right.x + left.y * right.y
// Euclidean distance
export const pointDistance = (left: Point, right: Point): number =>
  Math.hypot(left.x - right.x, left.y - right.y)

// Unit vector, null for a zero vector
export function pointNormalize(vector: Point): Point | null {
  const length = Math.hypot(vector.x, vector.y)
  return length > 1e-12 ? { x: vector.x / length, y: vector.y / length } : null
}

// An arc as 24 points along it (the end last); only the end when the arc is degenerate
function flattenArc(start: Point, arc: ArcSegment): Point[] {
  const end: Point = { x: arc.x, y: arc.y }
  const center = arcCenterOf(start, arc)
  if (!center) return [end]
  const points: Point[] = []
  for (let step = 1; step < 24; step++) {
    points.push(arcPointAt(center, center.start + (center.sweep * step) / 24))
  }
  points.push(end)
  return points
}

// Path segments to a polyline (Q/C/A sampled at 24 steps)
export function flattenSegments(segments: readonly Segment[]): Point[] {
  let previous: Point | undefined
  const points: Point[] = []
  for (const segment of segments) {
    const end: Point = { x: segment.x, y: segment.y }
    if (segment.type !== "M" && segment.type !== "L" && previous) {
      if (segment.type === "Q") {
        const start = previous
        for (let step = 1; step <= 24; step++) {
          const t = step / 24
          const u = 1 - t
          points.push({
            x: u * u * start.x + 2 * u * t * segment.x1 + t * t * segment.x,
            y: u * u * start.y + 2 * u * t * segment.y1 + t * t * segment.y,
          })
        }
      } else if (segment.type === "C") {
        const start = previous
        for (let step = 1; step <= 24; step++) {
          const t = step / 24
          const u = 1 - t
          const w0 = u * u * u
          const w1 = 3 * u * u * t
          const w2 = 3 * u * t * t
          const w3 = t * t * t
          points.push({
            x: w0 * start.x + w1 * segment.x1 + w2 * segment.x2 + w3 * segment.x,
            y: w0 * start.y + w1 * segment.y1 + w2 * segment.y2 + w3 * segment.y,
          })
        }
      } else {
        points.push(...flattenArc(previous, segment))
      }
    } else {
      points.push(end)
    }
    previous = end
  }
  return points
}

// Unit direction of a path at a fraction of its length (for content/labels along the line)
export function pathDirectionAt(segments: readonly Segment[], at: number): Point | undefined {
  const points = flattenSegments(segments)
  const runs: { a: Point; b: Point; length: number }[] = []
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1]
    const b = points[index]
    const length = pointDistance(a, b)
    if (length > 0) runs.push({ a, b, length })
  }
  const total = runs.reduce((sum, run) => sum + run.length, 0)
  if (total === 0) return
  let remaining = Math.min(1, Math.max(0, at)) * total
  let run = runs[0]
  for (const candidate of runs) {
    run = candidate
    if (remaining <= candidate.length) break
    remaining -= candidate.length
  }
  return {
    x: (run.b.x - run.a.x) / run.length,
    y: (run.b.y - run.a.y) / run.length,
  }
}

// Nearest point of a path to a point: { at (fraction of length), point, distance }
export function closestPointOnPath(
  segments: readonly Segment[],
  target: Point,
): PathPointHit | undefined {
  const points = flattenSegments(segments)
  const first = points[0]
  if (!first) return
  let best: PathPointHit = {
    at: 0,
    point: { ...first },
    distance: pointDistance(first, target),
  }
  let bestLength = 0
  let length = 0
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1]
    const b = points[index]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const runLength = Math.hypot(dx, dy)
    const t =
      runLength > 0
        ? Math.min(
            1,
            Math.max(0, ((target.x - a.x) * dx + (target.y - a.y) * dy) / (runLength * runLength)),
          )
        : 0
    const candidate: Point = { x: a.x + dx * t, y: a.y + dy * t }
    const distance = pointDistance(candidate, target)
    if (distance < best.distance) {
      best = { at: 0, point: candidate, distance }
      bestLength = length + runLength * t
    }
    length += runLength
  }
  best.at = length > 0 ? bestLength / length : 0
  return best
}

// Bounding rect of path segments including control points (arcs by radius)
export function segmentsBounds(segments: readonly Segment[]): Rect | undefined {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const include = (x: number, y: number, dx = 0, dy = dx) => {
    minX = Math.min(minX, x - dx)
    minY = Math.min(minY, y - dy)
    maxX = Math.max(maxX, x + dx)
    maxY = Math.max(maxY, y + dy)
  }
  for (const segment of segments) {
    if (segment.type === "Q") include(segment.x1, segment.y1)
    if (segment.type === "C") {
      include(segment.x1, segment.y1)
      include(segment.x2, segment.y2)
    }
    if (segment.type === "A") include(segment.x, segment.y, 2 * Math.max(segment.rx, segment.ry))
    else include(segment.x, segment.y)
  }
  if (minX !== Infinity) {
    return {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    }
  }
}

// n points evenly spaced along a path's length (for morphing between paths)
export function samplePathPoints(segments: readonly Segment[], count: number): Point[] {
  const points = flattenSegments(segments)
  const first = points[0]
  if (!first) return []
  // The length of the polyline up to each point
  const lengths = [0]
  for (let index = 1; index < points.length; index++) {
    lengths.push(lengths[index - 1] + pointDistance(points[index - 1], points[index]))
  }
  const total = lengths[lengths.length - 1]
  const samples: Point[] = []
  let cursor = 1
  for (let sample = 0; sample < count; sample++) {
    if (total === 0) {
      samples.push({ ...first })
      continue
    }
    if (sample === count - 1) {
      samples.push({ ...points[points.length - 1] })
      continue
    }
    const target = (total * sample) / (count - 1)
    while (cursor < points.length - 1 && lengths[cursor] < target) cursor++
    const from = lengths[cursor - 1]
    const to = lengths[cursor]
    const a = points[cursor - 1]
    const b = points[cursor]
    const t = to > from ? (target - from) / (to - from) : 0
    samples.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    })
  }
  return samples
}

// Total length of a list of points
export function polylineLength(points: readonly Point[]): number {
  let length = 0
  for (let index = 1; index < points.length; index++) {
    length += pointDistance(points[index - 1], points[index])
  }
  return length
}

// Appends L (and Q for rounded corners of a radius) segments through points onto a segment list; exported as the path builder's lineThrough core
export function appendRoundedPolyline(
  segments: Segment[],
  start: Point,
  points: readonly Point[],
  radius: number,
): void {
  let previous = start
  for (let index = 0; index < points.length; index++) {
    const corner = points[index]
    const next: Point | undefined = points[index + 1]
    const cornerRadius = next
      ? Math.max(
          0,
          Math.min(radius, pointDistance(previous, corner) / 2, pointDistance(corner, next) / 2),
        )
      : 0
    const incoming = pointNormalize(pointSub(corner, previous))
    const outgoing = next ? pointNormalize(pointSub(next, corner)) : null
    if (
      cornerRadius < 1e-6 ||
      !incoming ||
      !outgoing ||
      // The two directions are the same: a straight run, no corner to round
      (Math.abs(incoming.x * outgoing.y - incoming.y * outgoing.x) < 1e-6 &&
        incoming.x * outgoing.x + incoming.y * outgoing.y > 0)
    ) {
      segments.push({ type: "L", x: corner.x, y: corner.y })
    } else {
      const before = pointSub(corner, pointScale(incoming, cornerRadius))
      const after = pointAdd(corner, pointScale(outgoing, cornerRadius))
      segments.push(
        { type: "L", x: before.x, y: before.y },
        { type: "Q", x1: corner.x, y1: corner.y, x: after.x, y: after.y },
      )
    }
    previous = corner
  }
}

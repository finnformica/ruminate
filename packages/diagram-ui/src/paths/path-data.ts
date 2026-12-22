// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import { appendRoundedPolyline, pointDistance } from "../motion/path-geometry"
import type { Point, ResolvedAnchor, ResolvedEnd, Segment } from "../types"
import type { ResolvedEdgeEnd } from "./edge-ends"
import { isFreeEndGeometry, type EdgePath, type EdgePathEnds } from "./path-config"

/** A custom path as the engine routes it. */
type CustomEdgePath = Extract<EdgePath, { type: "custom" }>

// Points -> [M, L/Q...] with rounded corners of a radius
export function pointsToSegments(points: readonly Point[], radius: number): Segment[] {
  const first = points[0]
  if (!first) return []
  const segments: Segment[] = [{ type: "M", x: first.x, y: first.y }]
  appendRoundedPolyline(segments, first, points.slice(1), radius)
  return segments
}

// The end point of a segment
export function segmentEndPoint(segment: Segment): Point {
  return { x: segment.x, y: segment.y }
}

// Calls a custom path's route with its PathContext (from, to, fromNode, toNode, points, params)
export function runCustomRoute(
  path: CustomEdgePath,
  from: ResolvedEdgeEnd,
  to: ResolvedEdgeEnd,
): Segment[] {
  return path.route({
    from: resolvedEndOf(from),
    to: resolvedEndOf(to),
    fromNode: isFreeEndGeometry(from.node) ? null : from.node,
    toNode: isFreeEndGeometry(to.node) ? null : to.node,
    points: path.points ?? [],
    ...(path.params ? { params: path.params } : {}),
  })
}

// ResolvedEnd for a custom route: the origin point with the border normal when cut, else the end
export function resolvedEndOf({
  cut,
  point,
  end,
}: Pick<ResolvedEdgeEnd, "cut" | "point" | "end">): ResolvedEnd {
  return cut ? { point, normal: end.normal } : end
}

// { h, v }: a line between two points is horizontal / vertical (0.01 px)
function axisFlagsOf(a: Point, b: Point): { h: boolean; v: boolean } {
  return { h: Math.abs(a.y - b.y) <= 0.01, v: Math.abs(a.x - b.x) <= 0.01 }
}

// Cost of matching two lines when a points transition pairs old and new points: 0 same, 1e6 one differs, 1e9 horizontal <-> vertical
export function orientationMismatchCost(
  fromStart: Point,
  fromEnd: Point,
  toStart: Point,
  toEnd: Point,
): number {
  const from = axisFlagsOf(fromStart, fromEnd)
  const to = axisFlagsOf(toStart, toEnd)
  if ((from.h && from.v) || (to.h && to.v)) return 0
  if ((from.h && to.v) || (from.v && to.h)) return 1e9
  return from.h !== to.h || from.v !== to.v ? 1e6 : 0
}

// Points between from and to at t (new points grow out of the last known), dropping near-duplicates unless told not to
export function interpolatePoints(
  from: readonly Point[],
  to: readonly Point[],
  t: number,
  dropDuplicates = true,
): Point[] {
  const points: Point[] = []
  for (let index = 0; index < to.length; index++) {
    const start = from[index] ?? to[index]
    const end = to[index]
    const point =
      t === 1
        ? { ...end }
        : { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t }
    const previous = points[points.length - 1]
    if (!dropDuplicates || !previous || pointDistance(previous, point) > 1e-6) points.push(point)
  }
  return points
}

// Number to 3 decimals for path data, no -0
function formatPathNumber(value: number): string {
  const rounded = Math.round(1e3 * value) / 1e3
  return String(rounded === 0 ? 0 : rounded)
}

// Segments -> SVG path `d` string
export function segmentsToPathData(segments: readonly Segment[]): string {
  let data = ""
  for (const segment of segments) {
    switch (segment.type) {
      case "M":
      case "L":
        data += `${segment.type}${formatPathNumber(segment.x)} ${formatPathNumber(segment.y)}`
        break
      case "Q":
        data += `Q${formatPathNumber(segment.x1)} ${formatPathNumber(segment.y1)} ${formatPathNumber(segment.x)} ${formatPathNumber(segment.y)}`
        break
      case "C":
        data += `C${formatPathNumber(segment.x1)} ${formatPathNumber(segment.y1)} ${formatPathNumber(segment.x2)} ${formatPathNumber(segment.y2)} ${formatPathNumber(segment.x)} ${formatPathNumber(segment.y)}`
        break
      case "A":
        data += `A${formatPathNumber(segment.rx)} ${formatPathNumber(segment.ry)} ${formatPathNumber(segment.rotation)} ${+!!segment.largeArc} ${+!!segment.sweep} ${formatPathNumber(segment.x)} ${formatPathNumber(segment.y)}`
    }
  }
  return data
}

// console.warn for an invalid path option (dev warning)
export function warnInvalidPath(message: unknown): void {
  console.warn(message)
}

// edgeEndProps('from' | 'to', anchor, gap, point) -> { fromPoint, fromAnchor, fromGap } style object for the edge's snapshot/handles
export function edgeEndProps(
  end: "from" | "to",
  anchor: ResolvedAnchor | undefined,
  gap: number | undefined,
  point: Point | undefined,
): EdgePathEnds {
  const props: EdgePathEnds = {}
  if (point) props[`${end}Point`] = { x: point.x, y: point.y }
  if (anchor) props[`${end}Anchor`] = { ...anchor }
  if (gap !== undefined) props[`${end}Gap`] = gap
  return props
}

// An edge end given as an object (a free point) rather than an id
export function isPointEnd(end: unknown): end is Point {
  return typeof end === "object" && end !== null
}

// x and y are finite
export function isFinitePoint(point: Point): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y)
}

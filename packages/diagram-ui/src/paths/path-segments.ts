// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import { nodeCenter } from "../motion/path-builder"
import {
  arcCenterOf,
  arcPointAt,
  pointAdd,
  pointDistance,
  pointNormalize,
  pointScale,
  pointSub,
} from "../motion/path-geometry"
import type { NodeGeometry, Point, ResolvedEnd, Segment } from "../types"
import { pointInsideNode, type InsideParts, type ResolvedEdgeEnd } from "./edge-ends"
import { pointsToSegments, segmentEndPoint } from "./path-data"
import { shapeGeometryOf } from "../shapes/shape-geometry"

type ArcSegment = Extract<Segment, { type: "A" }>
/** What arcCenterOf works out for an A segment: centre, radii, rotation and the sweep of angles. */
type ArcCentre = NonNullable<ReturnType<typeof arcCenterOf>>

/** A segment's curve as a function of its parameter, and a split of it in two at a parameter. */
interface SegmentCurve {
  at: (t: number) => Point
  split: (t: number) => [Segment, Segment]
}

/** A path cut where it leaves a node: the segments outside it and, when it was cut, those inside. */
interface CutSegments {
  outside: Segment[]
  inside?: Segment[]
}

// Points trimmed by the start and end gaps (scaled down when they don't fit) as segments with rounded corners
export function polylineSegmentsWithGaps(
  points: readonly Point[],
  startGap: number,
  endGap: number,
  radius: number,
): Segment[] {
  let length = 0
  for (let index = 1; index < points.length; index++) {
    length += pointDistance(points[index - 1], points[index])
  }
  const gaps = startGap + endGap
  const scale = gaps > length && gaps > 0 ? length / gaps : 1
  const fromStart = trimPolylineStart(points, startGap * scale)
  const endTrim = endGap * scale
  return pointsToSegments(trimPolylineStart([...fromStart].reverse(), endTrim).reverse(), radius)
}

// Drops a length from the start of a list of points
function trimPolylineStart(points: readonly Point[], length: number): Point[] {
  if (length <= 0 || points.length < 2) return [...points]
  let remaining = length
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1]
    const end = points[index]
    const distance = pointDistance(start, end)
    if (remaining < distance || index === points.length - 1) {
      const share = distance > 0 ? Math.min(1, remaining / distance) : 0
      return [
        { x: start.x + (end.x - start.x) * share, y: start.y + (end.y - start.y) * share },
        ...points.slice(index),
      ]
    }
    remaining -= distance
  }
  return [...points]
}

// ResolvedEnd at a point on the node's border, with the shape's normal there
export function endOnBorderAt(end: ResolvedEdgeEnd, point: Point): ResolvedEnd {
  return { point, normal: shapeGeometryOf(end.node.shape).normal(end.node.bounds, point) }
}

// Four points -> [M, C]
export function cubicToSegments(points: readonly Point[]): Segment[] {
  return [{ type: "M", ...points[0] }, segmentOfPoints(points)]
}

// Reverses the four points of a cubic
export function reverseCubic([start, control1, control2, end]: readonly Point[]): Point[] {
  return [end, control2, control1, start]
}

// Moves the first two points of a cubic along its start direction by a gap
export function trimCubicStart(
  [start, control1, control2, end]: readonly Point[],
  gap: number,
): Point[] {
  const direction =
    pointNormalize(pointSub(control1, start)) ??
    pointNormalize(pointSub(control2, start)) ??
    pointNormalize(pointSub(end, start))
  if (!direction) return [start, control1, control2, end]
  const shift = pointScale(direction, gap)
  return [pointAdd(start, shift), pointAdd(control1, shift), control2, end]
}

// Cuts a path at both end nodes' borders: the outside segments and the inside parts
export function cutSegmentsAtNodes(
  segments: Segment[],
  from: ResolvedEdgeEnd,
  to: ResolvedEdgeEnd,
): { segments: Segment[]; inside: InsideParts | undefined } {
  const startCut = from.cut ? cutSegmentsAtNode(segments, from.node) : null
  const afterStart = startCut?.outside ?? segments
  const endCut = to.cut ? cutSegmentsAtNode(reverseSegments(afterStart), to.node) : null
  if (startCut && to.cut && !endCut && cutSegmentsAtNode(reverseSegments(segments), to.node)) {
    // The two cuts overlap: the whole path stays, uncut.
    return { segments, inside: undefined }
  }
  return {
    segments: endCut ? reverseSegments(endCut.outside) : afterStart,
    inside: {
      ...(startCut?.inside ? { from: startCut.inside } : {}),
      ...(endCut?.inside ? { to: endCut.inside } : {}),
    },
  }
}

// Splits a path where it leaves one node (bisection on the segment's curve), or null when it never does
function cutSegmentsAtNode(segments: Segment[], node: NodeGeometry): CutSegments | null {
  for (let index = 1; index < segments.length; index++) {
    const segment = segments[index]
    if (segment.type === "M") continue
    const curve = segmentCurveOf(segmentEndPoint(segments[index - 1]), segment)
    const leaveAt = leaveParameterOf(curve.at, node)
    if (leaveAt === null) continue
    if (leaveAt === 0 && index === 1) return { outside: segments }
    const curvePoint = curve.at(leaveAt)
    const border =
      shapeGeometryOf(node.shape).intersect(node.bounds, nodeCenter(node), curvePoint) ?? curvePoint
    const [insidePart, outsidePart] = curve.split(leaveAt)
    return {
      inside: [...segments.slice(0, index), { ...insidePart, ...border }],
      outside: [{ type: "M", ...border }, outsidePart, ...segments.slice(index + 1)],
    }
  }
  return null
}

// The curve of a segment from its start point: a bezier (de Casteljau) or an arc (by angle)
function segmentCurveOf(start: Point, segment: Segment): SegmentCurve {
  const end = segmentEndPoint(segment)
  const arc: ArcCentre | null = segment.type === "A" ? arcCenterOf(start, segment) : null
  if (!arc) {
    const points = [start, ...controlPointsOf(segment), end]
    return {
      at: (t) => splitBezierAt(points, t)[1][0],
      split(t) {
        const [left, right] = splitBezierAt(points, t)
        return [segmentOfPoints(left), segmentOfPoints(right)]
      },
    }
  }
  // An arc centre was found, so the segment is an A.
  const arcSegment = segment as ArcSegment
  const at = (t: number): Point => arcPointAt(arc, arc.start + arc.sweep * t)
  const arcTo = (share: number, point: Point): Segment => ({
    ...arcSegment,
    rx: arc.rx,
    ry: arc.ry,
    largeArc: Math.abs(arc.sweep) * share > Math.PI,
    ...point,
  })
  return { at, split: (t) => [arcTo(t, at(t)), arcTo(1 - t, end)] }
}

// The parameter where a curve leaves a node: 0 when it starts outside, null when it never leaves; 32 samples then 48 bisections
function leaveParameterOf(at: (t: number) => Point, node: NodeGeometry): number | null {
  if (!pointInsideNode(node, at(0))) return 0
  for (let step = 1; step <= 32; step++) {
    let outside = step / 32
    if (pointInsideNode(node, at(outside))) continue
    let inside = (step - 1) / 32
    for (let iteration = 0; iteration < 48; iteration++) {
      const middle = (inside + outside) / 2
      if (pointInsideNode(node, at(middle))) inside = middle
      else outside = middle
    }
    return outside
  }
  return null
}

// Control points of a Q or C segment
export function controlPointsOf(segment: Segment): Point[] {
  if (segment.type === "Q") return [{ x: segment.x1, y: segment.y1 }]
  if (segment.type !== "C") return []
  return [
    { x: segment.x1, y: segment.y1 },
    { x: segment.x2, y: segment.y2 },
  ]
}

// De Casteljau split of a bezier's points at t: [left points, right points]
function splitBezierAt(points: readonly Point[], t: number): [Point[], Point[]] {
  const left: Point[] = []
  const right: Point[] = []
  let level: readonly Point[] = points
  while (level.length > 0) {
    left.push(level[0])
    right.unshift(level[level.length - 1])
    const current = level
    level = current.slice(1).map((point, index) => {
      const previous = current[index]
      return {
        x: previous.x + (point.x - previous.x) * t,
        y: previous.y + (point.y - previous.y) * t,
      }
    })
  }
  return [left, right]
}

// 2, 3 or 4 points -> L, Q or C segment
function segmentOfPoints(points: readonly Point[]): Segment {
  const [, control1, control2] = points
  const end = points[points.length - 1]
  if (points.length === 2) return { type: "L", ...end }
  if (points.length === 3) return { type: "Q", x1: control1.x, y1: control1.y, ...end }
  return { type: "C", x1: control1.x, y1: control1.y, x2: control2.x, y2: control2.y, ...end }
}

// Segments drawn the other way round (swaps C controls, flips A sweep)
function reverseSegments(segments: readonly Segment[]): Segment[] {
  const last = segments[segments.length - 1]
  if (!last) return []
  const reversed: Segment[] = [{ type: "M", ...segmentEndPoint(last) }]
  for (let index = segments.length - 1; index > 0; index--) {
    const segment = segments[index]
    const end = segmentEndPoint(segments[index - 1])
    if (segment.type === "C") {
      reversed.push({
        ...segment,
        x1: segment.x2,
        y1: segment.y2,
        x2: segment.x1,
        y2: segment.y1,
        ...end,
      })
    } else if (segment.type === "A") {
      reversed.push({ ...segment, sweep: !segment.sweep, ...end })
    } else {
      reversed.push({ ...segment, ...end })
    }
  }
  return reversed
}

// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import { nodeCenter } from "../motion/path-builder"
import {
  arcCenterOf,
  arcTangentAt,
  pointAdd,
  pointDistance,
  pointNormalize,
  pointScale,
  pointSub,
} from "../motion/path-geometry"
import type { NodeGeometry, Point, ResolvedEnd, Segment } from "../types"
import {
  borderDistanceAlong,
  edgeEndOrigin,
  insideLinesOf,
  resolveEdgeEnd,
  selfLoopRoute,
  sideAlignedEnd,
  withInsideParts,
  type InsideParts,
  type ResolvedEdgeEnd,
  type SelfLoop,
} from "./edge-ends"
import { ROUTE_EPSILON, axisDirection } from "./orthogonal-route"
import {
  isFreeEndGeometry,
  type CrossFlags,
  type EdgeEndOverrides,
  type EdgePath,
  type MarkerLengths,
  type SpreadSlot,
} from "./path-config"
import { pointsToSegments, resolvedEndOf, runCustomRoute, segmentEndPoint } from "./path-data"
import {
  controlPointsOf,
  cubicToSegments,
  cutSegmentsAtNodes,
  endOnBorderAt,
  polylineSegmentsWithGaps,
  reverseCubic,
  trimCubicStart,
} from "./path-segments"
import { routeSmoothStep } from "./smooth-step-route"

/** The whole route of one edge: its ends, its segments and the parts inside the nodes. */
export interface RoutedEdge {
  from: ResolvedEnd
  to: ResolvedEnd
  segments: Segment[]
  inside?: InsideParts
}

/** Both ends of an edge resolved, the points the route passes through and which ends cross their node. */
export interface ResolvedEdgeEnds {
  a: ResolvedEdgeEnd
  b: ResolvedEdgeEnd
  via: readonly Point[]
  cross: CrossFlags
}

/** A smoothStep end aimed at its first (or last) given point: the resolved end and the corner the route turns at. */
interface EndTowardPoint {
  info: ResolvedEdgeEnd
  corner: Point
}

// routeEdge(path, fromNode, toNode, markerLengths {start,end}, spread, endOverrides, withMarkerGaps=true) -> { from, to, segments, inside? }: the whole route of one edge
export function routeEdge(
  path: EdgePath,
  fromNode: NodeGeometry,
  toNode: NodeGeometry,
  markerLengths: MarkerLengths = {},
  spread: SpreadSlot | undefined,
  overrides: EdgeEndOverrides = {},
  withMarkerGaps = true,
): RoutedEdge {
  const startMarker = markerLengths.start ?? 0
  const endMarker = markerLengths.end ?? 0
  const startGap = (path.fromGap ?? 0) + (withMarkerGaps ? startMarker : 0)
  const endGap = (path.toGap ?? 0) + (withMarkerGaps ? endMarker : 0)
  const {
    a: from,
    b: to,
    via,
    cross,
  } = resolveEdgeEnds(path, fromNode, toNode, spread, overrides, markerLengths)
  const loop = selfLoopRoute(path, from, to, via)
  if (loop) return selfLoopSegments(path, loop, startGap, endGap)
  if (path.type === "bezier") return routeBezier(from, to, path.curvature ?? 0.25, startGap, endGap)
  if (path.type === "custom") {
    const { segments, inside } = cutSegmentsAtNodes(runCustomRoute(path, from, to), from, to)
    return withInsideParts(customRouteEnds(segments, fromNode, startGap, endGap), inside)
  }
  if (path.type === "smoothStep") {
    const route = routeSmoothStep(
      path,
      from,
      to,
      via,
      startGap,
      endGap,
      withMarkerGaps ? { start: 0, end: 0 } : { start: startMarker, end: endMarker },
      cross,
    )
    return withInsideParts(
      {
        from: route.a.end,
        to: route.b.end,
        segments: pointsToSegments(route.points, path.radius ?? 8),
      },
      insideLinesOf(route.a, route.b),
    )
  }
  const segments = polylineSegmentsWithGaps(
    [from.end.point, ...via, to.end.point],
    startGap,
    endGap,
    path.type === "polyline" ? (path.radius ?? 0) : 0,
  )
  return withInsideParts({ from: from.end, to: to.end, segments }, insideLinesOf(from, to))
}

// A self-loop's segments: a cubic out of and back into the node for a bezier, else its points with the path's corner radius, both trimmed by the gaps
function selfLoopSegments(
  path: EdgePath,
  loop: SelfLoop,
  startGap: number,
  endGap: number,
): RoutedEdge {
  const { from, to, points } = loop
  if (path.type === "bezier") {
    let cubic: Point[] = [
      from.point,
      pointAdd(from.point, pointScale(from.normal, 32)),
      pointAdd(to.point, pointScale(to.normal, 32)),
      to.point,
    ]
    if (startGap) cubic = trimCubicStart(cubic, startGap)
    if (endGap) cubic = reverseCubic(trimCubicStart(reverseCubic(cubic), endGap))
    return { from, to, segments: cubicToSegments(cubic) }
  }
  let radius = 0
  if (path.type === "smoothStep") radius = path.radius ?? 8
  else if (path.type === "polyline") radius = path.radius ?? 0
  return { from, to, segments: polylineSegmentsWithGaps(points, startGap, endGap, radius) }
}

// A bezier between the ends: controls along the normals by curvature × distance, cut at the nodes' borders, then trimmed by the gaps
function routeBezier(
  from: ResolvedEdgeEnd,
  to: ResolvedEdgeEnd,
  curvature: number,
  startGap: number,
  endGap: number,
): RoutedEdge {
  const start = resolvedEndOf(from).point
  const end = resolvedEndOf(to).point
  const pull = 2 * curvature * pointDistance(start, end)
  const { segments, inside } = cutSegmentsAtNodes(
    cubicToSegments([
      start,
      pointAdd(start, pointScale(from.end.normal, pull)),
      pointAdd(end, pointScale(to.end.normal, pull)),
      end,
    ]),
    from,
    to,
  )
  const [moveTo, curve] = segments
  let cubic: Point[] = [segmentEndPoint(moveTo), ...controlPointsOf(curve), segmentEndPoint(curve)]
  const fromEnd = from.cut ? endOnBorderAt(from, cubic[0]) : from.end
  const toEnd = to.cut ? endOnBorderAt(to, cubic[3]) : to.end
  if (startGap) cubic = trimCubicStart(cubic, startGap)
  if (endGap) cubic = reverseCubic(trimCubicStart(reverseCubic(cubic), endGap))
  return withInsideParts({ from: fromEnd, to: toEnd, segments: cubicToSegments(cubic) }, inside)
}

// The ends of a custom route from its segments: their points and tangents, with the first and last segment moved in by the gaps
function customRouteEnds(
  routeSegments: readonly Segment[],
  fromNode: NodeGeometry,
  startGap: number,
  endGap: number,
): RoutedEdge {
  const segments: Segment[] = routeSegments.map((segment) => ({ ...segment }))
  const first = segments[0]
  const second = segments[1]
  const last = segments[segments.length - 1]
  if (!first || !second || !last) {
    const point = first ? segmentEndPoint(first) : nodeCenter(fromNode)
    return {
      from: { point, normal: { x: 1, y: 0 } },
      to: { point, normal: { x: -1, y: 0 } },
      segments,
    }
  }
  const start = segmentEndPoint(first)
  const beforeLast = segments[segments.length - 2]
  const end = segmentEndPoint(last)
  const startTangent = pointNormalize(pointSub(startTangentPoint(second, start), start)) ??
    pointNormalize(pointSub(segmentEndPoint(second), start)) ?? { x: 1, y: 0 }
  const endTangent = pointNormalize(
    pointSub(end, endTangentPoint(last, segmentEndPoint(beforeLast))),
  ) ??
    pointNormalize(pointSub(end, segmentEndPoint(beforeLast))) ?? { x: 1, y: 0 }
  const route: RoutedEdge = {
    from: { point: start, normal: startTangent },
    to: { point: end, normal: pointScale(endTangent, -1) },
    segments,
  }
  if (startGap) {
    const moved = pointAdd(start, pointScale(startTangent, startGap))
    segments[0] = { ...first, x: moved.x, y: moved.y }
  }
  if (endGap) {
    const moved = pointSub(end, pointScale(endTangent, endGap))
    segments[segments.length - 1] = { ...last, x: moved.x, y: moved.y }
  }
  return route
}

// The point a segment heads towards as it leaves its start: the first control, or along an arc's tangent
function startTangentPoint(segment: Segment, start: Point): Point {
  switch (segment.type) {
    case "Q":
    case "C":
      return { x: segment.x1, y: segment.y1 }
    case "A": {
      const arc = arcCenterOf(start, segment)
      return arc ? pointAdd(start, arcTangentAt(arc, arc.start)) : segmentEndPoint(segment)
    }
    default:
      return segmentEndPoint(segment)
  }
}

// The point a segment comes from as it reaches its end: the last control, or back along an arc's tangent
function endTangentPoint(segment: Segment, previousEnd: Point): Point {
  switch (segment.type) {
    case "Q":
      return { x: segment.x1, y: segment.y1 }
    case "C":
      return { x: segment.x2, y: segment.y2 }
    case "A": {
      const arc = arcCenterOf(previousEnd, segment)
      return arc
        ? pointSub(segmentEndPoint(segment), arcTangentAt(arc, arc.start + arc.sweep))
        : previousEnd
    }
    default:
      return previousEnd
  }
}

// Both ends of an edge (centre/anchor/spread, cut at the border), the via points (smoothStep first/last point replaced by its stub corner) and which ends cross
export function resolveEdgeEnds(
  path: EdgePath,
  fromNode: NodeGeometry,
  toNode: NodeGeometry,
  spread: SpreadSlot | undefined,
  overrides: EdgeEndOverrides,
  markerLengths: MarkerLengths = {},
): ResolvedEdgeEnds {
  const points: readonly Point[] =
    path.type === "polyline" || path.type === "smoothStep" ? (path.points ?? []) : []
  const spreadOffset =
    spread && path.type !== "polyline" && path.type !== "custom" && points.length === 0
      ? spreadOffsetOf(fromNode, toNode, path, path.spread, spread)
      : null
  const fromOrigin =
    overrides.fromEnd?.point ?? edgeEndOrigin(fromNode, path.fromAnchor, spreadOffset)
  const toOrigin = overrides.toEnd?.point ?? edgeEndOrigin(toNode, path.toAnchor, spreadOffset)
  const isSmoothStep = path.type === "smoothStep"
  const count = points.length
  const offset = path.type === "smoothStep" ? Math.max(0, path.offset ?? 16) : 0
  const startGap = (path.fromGap ?? 0) + (markerLengths.start ?? 0)
  const endGap = (path.toGap ?? 0) + (markerLengths.end ?? 0)
  let startToward: EndTowardPoint | null = null
  let endToward: EndTowardPoint | null = null
  if (isSmoothStep) {
    const towardStart = (target: Point | undefined) =>
      smoothStepEndTowardPoint(
        fromNode,
        fromOrigin,
        points[0],
        target,
        startGap,
        offset,
        !overrides.from,
        overrides.fromEnd,
      )
    const towardEnd = (target: Point | undefined) =>
      smoothStepEndTowardPoint(
        toNode,
        toOrigin,
        points[count - 1],
        target,
        endGap,
        offset,
        !overrides.to,
        overrides.toEnd,
      )
    startToward = towardStart(points[1])
    endToward = towardEnd(count === 2 && startToward ? startToward.corner : points[count - 2])
    if (count === 2 && endToward) startToward = towardStart(endToward.corner)
  }
  let via = points
  if (startToward || endToward) {
    const replaced = [...points]
    if (startToward) replaced[0] = startToward.corner
    if (endToward) replaced[count - 1] = endToward.corner
    via = replaced
  }
  return {
    a: startToward
      ? startToward.info
      : resolveEdgeEnd(
          fromNode,
          fromOrigin,
          points[0] ?? toOrigin,
          !overrides.from,
          overrides.fromEnd,
          isSmoothStep,
        ),
    b: endToward
      ? endToward.info
      : resolveEdgeEnd(
          toNode,
          toOrigin,
          points[count - 1] ?? fromOrigin,
          !overrides.to,
          overrides.toEnd,
          isSmoothStep,
        ),
    via,
    cross: { start: !!startToward, end: !!endToward },
  }
}

// The offset of a spread edge from the line between the centres: its slot × the gap, squeezed to 80% of the smaller node's half extent across the line; null when the edge takes no part
function spreadOffsetOf(
  fromNode: NodeGeometry,
  toNode: NodeGeometry,
  path: EdgePath,
  spread: number | undefined,
  slot: SpreadSlot,
): Point | null {
  if (
    !(spread !== undefined && spread > 0) ||
    slot.index === 0 ||
    path.fromAnchor ||
    path.toAnchor
  ) {
    return null
  }
  const fromCentre = nodeCenter(fromNode)
  const along = pointNormalize(pointSub(nodeCenter(toNode), fromCentre))
  if (!along) return null
  const across = { x: -along.y, y: along.x }
  const room =
    0.8 * Math.min(borderDistanceAlong(fromNode, across), borderDistanceAlong(toNode, across))
  const gap = slot.half > 0 ? Math.min(spread, room / slot.half) : spread
  return pointScale(across, slot.index * gap)
}

// A smoothStep end aimed along the axis of its first (or last) given point: the resolved end and the corner the route turns at, or null when the point isn't in line
function smoothStepEndTowardPoint(
  node: NodeGeometry,
  origin: Point,
  point: Point | undefined,
  target: Point | undefined,
  gap: number,
  offset: number,
  allowCut: boolean,
  endOverride: ResolvedEnd | undefined,
): EndTowardPoint | null {
  if (!point || !target) return null
  const vertical = Math.abs(point.x - target.x) < ROUTE_EPSILON
  if (vertical === Math.abs(point.y - target.y) < ROUTE_EPSILON) return null
  let info = resolveEdgeEnd(
    node,
    origin,
    vertical ? { x: point.x, y: origin.y } : { x: origin.x, y: point.y },
    allowCut,
    endOverride,
    true,
  )
  const { x, y, width, height } = node.bounds
  const halfExtent = (vertical ? width : height) / 2
  const overNode =
    Math.abs((vertical ? point.x - x : point.y - y) - halfExtent) < halfExtent + gap + ROUTE_EPSILON
  const crosses = (info.cut || isFreeEndGeometry(node)) && overNode
  if (crosses) info = resolveEdgeEnd(node, origin, target, allowCut, endOverride, true)
  const { point: endPoint, normal } = sideAlignedEnd(info).end
  const direction = axisDirection(normal)
  if ((vertical ? direction.x !== 0 : direction.y !== 0) === crosses) return null
  const ahead = (target.x - endPoint.x) * direction.x + (target.y - endPoint.y) * direction.y
  if (crosses && ahead > gap + ROUTE_EPSILON && ahead < gap + offset) {
    return {
      info,
      corner: vertical ? { x: endPoint.x, y: target.y } : { x: target.x, y: endPoint.y },
    }
  }
  const stubEnd = crosses ? pointAdd(endPoint, pointScale(direction, gap + offset)) : endPoint
  return {
    info,
    corner: vertical ? { x: point.x, y: stubEnd.y } : { x: stubEnd.x, y: point.y },
  }
}

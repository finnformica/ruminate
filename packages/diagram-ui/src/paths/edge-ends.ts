// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import { anchorPoint, nodeCenter } from "../motion/path-builder"
import {
  pointAdd,
  pointDistance,
  pointNormalize,
  pointScale,
  pointSub,
} from "../motion/path-geometry"
import type { NodeGeometry, Point, ResolvedAnchor, ResolvedEnd, Segment, ShapeSpec } from "../types"
import { axisDirection } from "./orthogonal-route"
import { isFreeEndGeometry, type EdgePath } from "./path-config"
import { pointsToSegments } from "./path-data"
import { shapeGeometryOf } from "../shapes/shape-geometry"

/**
 * An edge's end resolved against its node: where it starts (`point`: the anchor, the spread
 * centre or the free end), what it aims at, whether the line was cut at the shape's border, and
 * the ResolvedEnd the path is drawn from.
 */
export interface ResolvedEdgeEnd {
  node: NodeGeometry
  point: Point
  aim: Point
  cut: boolean
  end: ResolvedEnd
}

/** The part of a path inside its node: segments, or the two points of a straight line. */
export type InsidePart = readonly Segment[] | readonly [Point, Point]

/** The inside parts at either end of a route, for EdgeExtension. */
export interface InsideParts {
  from?: InsidePart
  to?: InsidePart
}

/** A self-loop: its ends and the points of its line. */
export interface SelfLoop {
  from: ResolvedEnd
  to: ResolvedEnd
  points: Point[]
}

// Shape kinds whose border on a side can sit inside the bounding box (triangle, star, cylinder, heart, custom): a smoothStep pulls its stub out to the box
export const SHAPES_INSIDE_BOUNDS = new Set<ShapeSpec["kind"]>([
  "triangle",
  "star",
  "cylinder",
  "heart",
  "custom",
])

// A cut end re-aimed at the middle axis of the bounding box's side (smoothStep meets a side squarely); a free end gets an axis normal
export function sideAlignedEnd(end: ResolvedEdgeEnd): ResolvedEdgeEnd {
  if (end.cut) return boxSideAlignedEnd(end)
  if (isFreeEndGeometry(end.node)) {
    return { ...end, end: { point: end.end.point, normal: axisDirection(end.end.normal) } }
  }
  return end
}

// The cut end moved to where the shape meets the axis normal of the bounding box's side it leaves through
function boxSideAlignedEnd(end: ResolvedEdgeEnd): ResolvedEdgeEnd {
  const { bounds } = end.node
  const box = shapeGeometryOf(RECT_SHAPE_SPEC)
  const boxHit = box.intersect(bounds, end.point, end.aim)
  const normal = boxHit ? axisDirection(box.normal(bounds, boxHit)) : axisDirection(end.end.normal)
  const point =
    shapeGeometryOf(end.node.shape).intersect(bounds, end.point, pointAdd(end.point, normal)) ??
    end.end.point
  return { ...end, end: { point, normal } }
}

// Axis normal for an anchor point inside a node, by the nearest side; concave shapes probe the outline to pick the side that leaves the shape
export function insideAnchorNormal(node: NodeGeometry, point: Point): Point {
  const { x, y, width, height } = node.bounds
  const outside = pointSub(point, {
    x: Math.min(Math.max(point.x, x), x + width),
    y: Math.min(Math.max(point.y, y), y + height),
  })
  if (outside.x || outside.y) return axisDirection(outside)
  const fromCentre = { x: (point.x - x) / width - 0.5, y: (point.y - y) / height - 0.5 }
  const nearest = axisDirection(fromCentre)
  if (!CONCAVE_SHAPE_KINDS.has(node.shape.kind)) return nearest
  const probeInside = (direction: Point) =>
    pointInsideNode(
      node,
      pointAdd(point, pointScale(direction, CONCAVE_PROBE_SHARE * (width + height))),
    )
  const other: Point = nearest.x
    ? { x: 0, y: fromCentre.y < 0 ? -1 : 1 }
    : { x: fromCentre.x < 0 ? -1 : 1, y: 0 }
  return probeInside(nearest) && !probeInside(other) ? other : nearest
}

// Shape kinds that can be concave (star, heart, custom), probed in insideAnchorNormal
const CONCAVE_SHAPE_KINDS = new Set<ShapeSpec["kind"]>(["star", "heart", "custom"])
// 0.01: probe distance as a share of width + height
const CONCAVE_PROBE_SHARE = 0.01

// Route of an edge from a node to itself with no distinct anchors: a small loop over the top-right corner (or out of and back to the one anchor)
export function selfLoopRoute(
  path: EdgePath,
  from: ResolvedEdgeEnd,
  to: ResolvedEdgeEnd,
  via: readonly Point[],
): SelfLoop | null {
  const node = from.node
  if (
    path.type === "custom" ||
    via.length > 0 ||
    node.id === "" ||
    node.id !== to.node.id ||
    pointDistance(from.point, to.point) > 1e-6
  ) {
    return null
  }
  const [start, startNormal, end, endNormal] =
    from.cut || to.cut ? cornerLoopEnds(node) : anchorLoopEnds(from.end)
  const startOut = pointAdd(start, pointScale(startNormal, 24))
  const endOut = pointAdd(end, pointScale(endNormal, 24))
  const parallel = Math.abs(startNormal.x * endNormal.x + startNormal.y * endNormal.y) > 0.5
  const corner = pointAdd(
    startOut,
    pointScale(
      endNormal,
      (endOut.x - startOut.x) * endNormal.x + (endOut.y - startOut.y) * endNormal.y,
    ),
  )
  return {
    from: { point: start, normal: startNormal },
    to: { point: end, normal: endNormal },
    points: parallel ? [start, startOut, endOut, end] : [start, startOut, corner, endOut, end],
  }
}

// The ends of a loop over a node's top-right corner: on the top side leaving up, and on the right side leaving right
function cornerLoopEnds(node: NodeGeometry): [Point, Point, Point, Point] {
  const { bounds } = node
  const geometry = shapeGeometryOf(node.shape)
  const centre = nodeCenter(node)
  const right = bounds.x + bounds.width
  const onTop = { x: right - Math.min(bounds.width / 4, 12), y: bounds.y }
  const onRight = { x: right, y: bounds.y + Math.min(bounds.height / 4, 12) }
  return [
    geometry.intersect(bounds, centre, onTop) ?? onTop,
    { x: 0, y: -1 },
    geometry.intersect(bounds, centre, onRight) ?? onRight,
    { x: 1, y: 0 },
  ]
}

// The ends of a loop out of and back to the one anchor: 12 units either side of it along the side, both leaving along the anchor's axis normal
function anchorLoopEnds(anchorEnd: ResolvedEnd): [Point, Point, Point, Point] {
  const normal = axisDirection(anchorEnd.normal)
  const aside = pointScale({ x: -normal.y, y: normal.x }, 12)
  return [pointAdd(anchorEnd.point, aside), normal, pointSub(anchorEnd.point, aside), normal]
}

// Where an end starts: the free end's point, the anchor point, or the centre moved by the spread offset
export function edgeEndOrigin(
  node: NodeGeometry,
  anchor: ResolvedAnchor | undefined,
  spreadOffset: Point | null,
): Point {
  if (isFreeEndGeometry(node)) return { x: node.bounds.x, y: node.bounds.y }
  if (anchor) return anchorPoint(node, anchor)
  const centre = nodeCenter(node)
  return spreadOffset ? pointAdd(centre, spreadOffset) : centre
}

// resolveEdgeEnd(node, point, aim, allowCut, endOverride, isSmoothStep) -> { node, point, aim, cut, end: { point, normal } }: cuts the line at the shape's border when the point is inside
export function resolveEdgeEnd(
  node: NodeGeometry,
  point: Point,
  aim: Point,
  allowCut: boolean,
  endOverride: ResolvedEnd | undefined,
  isSmoothStep: boolean,
): ResolvedEdgeEnd {
  if (endOverride) return { node, point, aim, cut: false, end: endOverride }
  if (isFreeEndGeometry(node)) {
    const normal = pointNormalize(pointSub(aim, point)) ?? { x: 1, y: 0 }
    return { node, point, aim, cut: false, end: { point, normal } }
  }
  const geometry = shapeGeometryOf(node.shape)
  const { bounds } = node
  const tolerance = INSIDE_TOLERANCE_SHARE * (bounds.width + bounds.height)
  if (!(allowCut && pointInsideNode(node, point, tolerance))) {
    const normal =
      isSmoothStep && allowCut ? insideAnchorNormal(node, point) : geometry.normal(bounds, point)
    return { node, point, aim, cut: false, end: { point, normal } }
  }
  const border =
    geometry.intersect(bounds, point, aim) ??
    geometry.intersect(bounds, point, { x: point.x + 1, y: point.y }) ??
    point
  return {
    node,
    point,
    aim,
    cut: true,
    end: { point: border, normal: geometry.normal(bounds, border) },
  }
}

// A point is inside a node's shape (tolerance from the border)
export function pointInsideNode(
  node: NodeGeometry,
  point: Point,
  tolerance: number = GEOMETRY_EPSILON,
): boolean {
  const { bounds } = node
  if (!(bounds.width > 0 && bounds.height > 0)) return false
  const centre = nodeCenter(node)
  const distance = pointDistance(centre, point)
  if (distance < GEOMETRY_EPSILON) return true
  const border = shapeGeometryOf(node.shape).intersect(bounds, centre, point)
  return border !== null && distance < pointDistance(centre, border) - tolerance
}

// 1e-9
const GEOMETRY_EPSILON = 1e-9
// 1e-4 of width + height: how far inside counts as inside
export const INSIDE_TOLERANCE_SHARE = 1e-4
// { kind: 'rect' }: the bounding box as a shape
const RECT_SHAPE_SPEC: ShapeSpec = { kind: "rect" }

// The straight lines inside the nodes (origin to border) of the cut ends: { from?: [a, b], to?: [a, b] } for EdgeExtension
export function insideLinesOf(from: ResolvedEdgeEnd, to: ResolvedEdgeEnd): InsideParts {
  return {
    ...(from.cut ? { from: [from.point, from.end.point] as [Point, Point] } : {}),
    ...(to.cut ? { to: [to.point, to.end.point] as [Point, Point] } : {}),
  }
}

// An inside part (segments, or two points) as segments
export function insideLineSegments(part: InsidePart | undefined): Segment[] {
  if (!part) return []
  const [first] = part
  // Segments carry a `type`; a line is two bare points.
  if (first && "type" in first) return part as Segment[]
  return pointsToSegments(part as readonly Point[], 0)
}

// Adds `inside` to a route result when either end has one
export function withInsideParts<Route extends object>(
  route: Route,
  inside: InsideParts | undefined,
): Route & { inside?: InsideParts } {
  return inside && (inside.from || inside.to) ? { ...route, inside } : route
}

// Distance from a node's centre to its border along a direction
export function borderDistanceAlong(node: NodeGeometry, direction: Point): number {
  const centre = nodeCenter(node)
  const border = shapeGeometryOf(node.shape).intersect(
    node.bounds,
    centre,
    pointAdd(centre, direction),
  )
  return border ? pointDistance(centre, border) : 0
}

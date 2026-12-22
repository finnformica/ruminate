// Ported from diagram-ui's docs-site bundle (module 3665). See README.md.
import {
  pointAdd,
  pointDistance,
  pointDot,
  pointNormalize,
  pointScale,
  pointSub,
} from "../motion/path-geometry"
import type {
  EdgePathRequest,
  PathConfig,
  PathHandleMove,
  PathHandleRemove,
  Point,
  RouteSegment,
} from "../types"
import type { EdgePath } from "./path-config"

type SegmentAxis = "x" | "y"

/** Where a handle point sits along a route: the segment it is nearest, how far along it, and its offset from the line. */
export interface RouteAnchor {
  index: number
  t: number
  offset: Point
}

/** An edit of a path's points by a handle: a point moved, a point inserted on a polyline line, or a smoothStep segment moved across its axis. */
type PointEdit =
  | { kind: "point"; index: number }
  | { kind: "insert"; index: number; point: Point }
  | { kind: "segment"; index: number; axis: SegmentAxis; point: Point }

// Copies just x and y out of a point-like object
const pointOf = (point: Point): Point => ({ x: point.x, y: point.y })

// Axis a straight segment moves across: 'x' for a vertical line, 'y' for a horizontal one, undefined for a diagonal
function segmentAxisOf(start: Point, end: Point): SegmentAxis | undefined {
  if (Math.abs(start.x - end.x) < 1e-6) return "x"
  return Math.abs(start.y - end.y) < 1e-6 ? "y" : undefined
}

// Builds the EdgeRoute `segments` (key, start, end, length, axis) from a path's points; on smoothStep drops the fold-back stub pair at each end and marks the remaining end segments stub: 'start'/'end' using the ends' normals
export function routeSegmentsOf(
  path: PathConfig,
  points: readonly Point[],
  normals: { from?: Point; to?: Point } = {},
): RouteSegment[] {
  const segments: RouteSegment[] = []
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1]
    const end = points[index]
    const length = pointDistance(start, end)
    if (length < 1e-6) continue
    const axis = segmentAxisOf(start, end)
    segments.push({
      key: String(index - 1),
      start: pointOf(start),
      end: pointOf(end),
      length,
      ...(axis ? { axis } : {}),
    })
  }
  if (path.type !== "smoothStep") return segments
  const endFolds = segmentsFoldBack(segments.at(-2), segments.at(-1))
  const startFolds = segmentsFoldBack(segments[0], segments[1])
  // The segment runs along the end's normal (sign: 1 towards it, -1 away from it)
  const alongNormal = (
    segment: RouteSegment | undefined,
    normal: Point | undefined,
    sign: number,
  ) => !!segment && !!normal && sign * pointDot(pointSub(segment.end, segment.start), normal) > 1e-6
  const endIsStub = !endFolds && segments.length > 1 && alongNormal(segments.at(-1), normals.to, 1)
  const startIsStub =
    !startFolds && segments.length > 1 && alongNormal(segments[0], normals.from, -1)
  if (endFolds) segments.splice(-2, 2)
  else if (endIsStub) segments.pop()
  if (startFolds) segments.splice(0, 2)
  else if (startIsStub) segments.shift()
  const first = segments[0]
  const last = segments[segments.length - 1]
  if (first && last && first !== last) {
    if (!(startFolds || startIsStub)) first.stub = "start"
    if (!(endFolds || endIsStub)) last.stub = "end"
  }
  return segments
}

// True when two consecutive segments share an axis and run in opposite directions (a U-turn next to a node stub)
function segmentsFoldBack(
  first: RouteSegment | undefined,
  second: RouteSegment | undefined,
): boolean {
  if (!first || !second || !first.axis || first.axis !== second.axis) return false
  const firstDirection = pointSub(first.end, first.start)
  const secondDirection = pointSub(second.end, second.start)
  return firstDirection.x * secondDirection.x + firstDirection.y * secondDirection.y < 0
}

// Closest point on segment b-c to point a, with its parameter t clamped to [0, 1]
function projectPointOnSegment(
  point: Point,
  start: Point,
  end: Point,
): { point: Point; t: number } {
  const direction = pointSub(end, start)
  const lengthSquared = direction.x * direction.x + direction.y * direction.y
  const t =
    lengthSquared < 1e-6
      ? 0
      : Math.min(
          1,
          Math.max(
            0,
            ((point.x - start.x) * direction.x + (point.y - start.y) * direction.y) / lengthSquared,
          ),
        )
  return { point: { x: start.x + direction.x * t, y: start.y + direction.y * t }, t }
}

// Index of the segment of a polyline closest to a point, optionally restricted to one axis and to an index range; -1 when none
function nearestSegmentIndex(
  points: readonly Point[],
  point: Point,
  axis: SegmentAxis | null = null,
  from = 0,
  to: number = points.length - 1,
): number {
  let nearest = -1
  let nearestDistance = Infinity
  for (let index = from; index < to; index++) {
    const start = points[index]
    const end = points[index + 1]
    if (axis !== null && segmentAxisOf(start, end) !== axis) continue
    const distance = pointDistance(point, projectPointOnSegment(point, start, end).point)
    if (distance < nearestDistance - 1e-6) {
      nearest = index
      nearestDistance = distance
    }
  }
  return nearest
}

// Notes where a handle point sits along a route: nearest segment index, parameter t and the offset from the projected point
export function routeAnchorOf(point: Point, route: readonly Point[]): RouteAnchor {
  const index = Math.max(0, nearestSegmentIndex(route, point))
  const start = route[index]
  const end = route[index + 1]
  if (!start || !end) {
    return { index: 0, t: 0, offset: start ? pointSub(point, start) : { x: 0, y: 0 } }
  }
  const { point: projected, t } = projectPointOnSegment(point, start, end)
  return { index, t, offset: pointSub(point, projected) }
}

// Places a route anchor on a new set of route points (matching the segment by head/tail prefixes and axis when the point count changed) and re-applies its offset
export function routeAnchorResolve(
  anchor: RouteAnchor,
  settled: readonly Point[],
  current: readonly Point[],
): Point {
  const start = settled[anchor.index]
  const end = settled[anchor.index + 1]
  if (!start || !end) return pointAdd(current[0] ?? { x: 0, y: 0 }, anchor.offset)
  const projected = {
    x: start.x + (end.x - start.x) * anchor.t,
    y: start.y + (end.y - start.y) * anchor.t,
  }
  const index = matchSegmentIndex(settled, current, anchor.index, projected)
  const currentStart = current[index]
  const currentEnd = current[index + 1]
  return currentStart && currentEnd
    ? pointAdd(
        {
          x: currentStart.x + (currentEnd.x - currentStart.x) * anchor.t,
          y: currentStart.y + (currentEnd.y - currentStart.y) * anchor.t,
        },
        anchor.offset,
      )
    : pointAdd(projected, anchor.offset)
}

// The index of the settled route's segment in the current route: the same when the point counts match, shifted when it lies in the unchanged head or tail, else the nearest segment on the same axis within the changed middle
function matchSegmentIndex(
  settled: readonly Point[],
  current: readonly Point[],
  index: number,
  projected: Point,
): number {
  if (settled.length === current.length) return index
  const { head, tail } = commonEnds(settled, current)
  if (index + 1 < head) return index
  if (index >= settled.length - tail) return index + current.length - settled.length
  const axis = segmentAxisOf(settled[index], settled[index + 1])
  const from = Math.max(0, head - 1)
  const to = Math.min(current.length - 1, current.length - tail)
  const onAxis = nearestSegmentIndex(current, projected, axis, from, to)
  return onAxis >= 0 ? onAxis : Math.max(0, nearestSegmentIndex(current, projected, null, from, to))
}

// How many points two routes share at their start (head) and at their end (tail)
function commonEnds(
  settled: readonly Point[],
  current: readonly Point[],
): { head: number; tail: number } {
  const shortest = Math.min(settled.length, current.length)
  let head = 0
  while (head < shortest && pointDistance(settled[head], current[head]) < 0.001) head++
  let tail = 0
  while (
    tail < shortest - head &&
    pointDistance(settled[settled.length - 1 - tail], current[current.length - 1 - tail]) < 0.001
  ) {
    tail++
  }
  return { head, tail }
}

// The point of a polyline closest to a given point (falls back to the first point or the point itself)
export function nearestPointOnRoute(route: readonly Point[], point: Point): Point {
  const index = nearestSegmentIndex(route, point)
  const start = route[index]
  const end = route[index + 1]
  if (start && end) return projectPointOnSegment(point, start, end).point
  return route[0] ? pointOf(route[0]) : pointOf(point)
}

// Finds a RouteSegment in a points list by matching its start and end (0.5px), else the segment nearest a point on the given axis
function segmentIndexIn(
  points: readonly Point[],
  segment: RouteSegment,
  near: Point,
  axis: SegmentAxis | null,
): number {
  for (let index = 1; index < points.length; index++) {
    if (
      pointDistance(points[index - 1], segment.start) < 0.5 &&
      pointDistance(points[index], segment.end) < 0.5
    ) {
      return index - 1
    }
  }
  return nearestSegmentIndex(points, near, axis)
}

// The public diagram-ui/paths `moveSegment(drag, segment)`: the smoothStep with the dragged segment's corners moved across its axis, end stubs kept clear of the markers (null when not a smoothStep segment)
export function moveSegment(drag: PathHandleMove, segment: RouteSegment): PathConfig | null {
  const { path, points, start, at } = drag
  if (path.type !== "smoothStep" || !segment.axis) return null
  const index = segmentIndexIn(points, segment, start, segment.axis)
  if (index < 0) return null
  return applyPointEdit(
    path,
    { kind: "segment", index, axis: segment.axis, point: start },
    points,
    pointSub(at, start),
    drag.markers,
  )
}

// The path with an edit applied: a polyline's point moved or inserted, or a smoothStep's segment moved (other combinations return the path as is)
function applyPointEdit(
  path: PathConfig,
  edit: PointEdit,
  points: readonly Point[],
  delta: Point,
  markers: { start?: number; end?: number } = {},
): PathConfig {
  if (path.type === "polyline") {
    const moved = path.points.map(pointOf)
    if (edit.kind === "point") {
      const point = moved[edit.index]
      if (point) moved[edit.index] = pointAdd(point, delta)
    } else if (edit.kind === "insert") {
      moved.splice(edit.index, 0, pointAdd(edit.point, delta))
    }
    return pathWithPoints(path, moved)
  }
  if (path.type !== "smoothStep" || edit.kind !== "segment") return path
  return pathWithPoints(path, movedSmoothStepPoints(path.offset, edit, points, delta, markers))
}

// The corners of a smoothStep route with one segment moved across its axis: every corner becomes a point, the two of the segment shifted, an end segment's corner pinned at the end of its stub (offset past the gap and marker) so the line jogs, fold-backs next to a stub dropped, duplicates removed
function movedSmoothStepPoints(
  offset: number | undefined,
  edit: Extract<PointEdit, { kind: "segment" }>,
  points: readonly Point[],
  delta: Point,
  markers: { start?: number; end?: number },
): Point[] {
  const segmentIndex = edit.index
  const last = points.length - 1
  const stub = Math.max(0, offset ?? 16)
  const startStub = stub + Math.max(0, markers.start ?? 0)
  const endStub = stub + Math.max(0, markers.end ?? 0)
  const shift: Point = edit.axis === "x" ? { x: delta.x, y: 0 } : { x: 0, y: delta.y }
  // The point `length` out of `from` towards `toward` (or `from` itself), that point shifted, and whether the segment is longer than the stub
  const stubCorner = (from: Point, toward: Point, length: number) => {
    const along = Math.min(length, pointDistance(from, toward))
    const direction = pointNormalize(pointSub(toward, from))
    const at = direction ? pointAdd(from, pointScale(direction, along)) : from
    return { at, moved: pointAdd(at, shift), pinned: pointDistance(from, toward) > length + 1e-6 }
  }
  const moved: Point[] = []
  if (segmentIndex === 0 && last >= 1) {
    const { at, moved: shifted, pinned } = stubCorner(points[0], points[1], startStub)
    moved.push(...(pinned ? [at, shifted] : [shifted]))
  }
  for (let index = 1; index < last; index++) {
    const point = points[index]
    if (index === 1 || index === last - 1) {
      const previous = points[index - 1]
      const next = points[index + 1]
      // A fold-back next to a stub is dropped
      if (previous && next && pointDot(pointSub(point, previous), pointSub(next, point)) < -1e-6) {
        continue
      }
    }
    moved.push(
      index === segmentIndex || index === segmentIndex + 1
        ? pointAdd(point, shift)
        : pointOf(point),
    )
  }
  if (segmentIndex === last - 1 && last >= 1) {
    const { at, moved: shifted, pinned } = stubCorner(points[last], points[last - 1], endStub)
    moved.push(...(pinned ? [shifted, at] : [shifted]))
  }
  const unique: Point[] = []
  for (const point of moved) {
    const previous = unique[unique.length - 1]
    if (!previous || pointDistance(previous, point) > 1e-6) unique.push(point)
  }
  return unique
}

// The public diagram-ui/paths `removeSegment(remove, segment)`: the smoothStep without the points lying on that segment; null when nothing changes
export function removeSegment(remove: PathHandleRemove, segment: RouteSegment): PathConfig | null {
  const { path, points, at } = remove
  if (path.type !== "smoothStep" || !segment.axis) return null
  const index = segmentIndexIn(points, segment, at, segment.axis)
  if (index < 0) return null
  return removePointEdit(path, { kind: "segment", index, axis: segment.axis, point: at }, points)
}

// The path without what an edit stands for: a polyline's point, or the stored points of a smoothStep lying on the segment; null when nothing changes
function removePointEdit(
  path: PathConfig,
  edit: PointEdit,
  points: readonly Point[],
): PathConfig | null {
  if (path.type === "polyline") {
    return edit.kind === "point" && path.points[edit.index]
      ? pathWithPoints(
          path,
          path.points.filter((point, index) => index !== edit.index).map(pointOf),
        )
      : null
  }
  if (path.type !== "smoothStep" || edit.kind !== "segment" || !path.points?.length) return null
  const start = points[edit.index]
  const end = points[edit.index + 1]
  if (!start || !end) return null
  const stored = path.points
  const kept = stored
    .filter(
      (point, index) =>
        !pointOnAxisSegment(removalTargetOf(stored, index, points), start, end, 1e-6),
    )
    .map(pointOf)
  return kept.length === stored.length ? null : pathWithPoints(path, kept)
}

// Where a stored point is judged against the segment: an inner point as is; the first or last one, when it lies on the route's end stub, as the route corner it stands for (the stub's corner, its projection onto the stub, the second corner on a jog, or the end itself)
function removalTargetOf(stored: readonly Point[], index: number, route: readonly Point[]): Point {
  const point = stored[index]
  const lastRoute = route.length - 1
  const isFirst = index === 0
  if (!isFirst && index !== stored.length - 1) return point
  const neighbour = stored[isFirst ? 1 : index - 1]
  const routeEnd = route[isFirst ? 0 : lastRoute]
  const routeCorner = route[isFirst ? 1 : lastRoute - 1]
  const routeSecond = route[isFirst ? 2 : lastRoute - 2]
  if (!neighbour || !routeEnd || !routeCorner) return point
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
  const sameX = near(point.x, neighbour.x)
  if (sameX === near(point.y, neighbour.y)) return point
  const inLine = (other: Point) => (sameX ? near(other.x, point.x) : near(other.y, point.y))
  const continues =
    (neighbour.x - routeCorner.x) * (routeCorner.x - routeEnd.x) +
      (neighbour.y - routeCorner.y) * (routeCorner.y - routeEnd.y) >
    0
  if (routeSecond && inLine(routeSecond) && !inLine(routeCorner) && continues) return routeSecond
  const projected: Point = sameX ? { x: point.x, y: routeEnd.y } : { x: routeEnd.x, y: point.y }
  if (pointOnAxisSegment(projected, routeCorner, routeEnd, 1e-6)) return projected
  if (route.some((other, i) => i > 0 && pointOnAxisSegment(point, route[i - 1], other, 1e-6)))
    return point
  const cornerOnStub = sameX
    ? near(routeCorner.x, routeEnd.x) && near(routeCorner.y, neighbour.y)
    : near(routeCorner.y, routeEnd.y) && near(routeCorner.x, neighbour.x)
  if (cornerOnStub) return routeCorner
  return inLine(routeEnd) ? routeEnd : point
}

// The public diagram-ui/paths `insertPoint(drag, segment)`: the polyline with a point at drag.at inserted between the segment's ends
export function insertPoint(drag: PathHandleMove, segment: RouteSegment): PathConfig | null {
  const { path, points, start, at } = drag
  if (path.type !== "polyline") return null
  const index = segmentIndexIn(points, segment, start, null)
  if (index < 0) return null
  const inserted = path.points.map(pointOf)
  inserted.splice(index, 0, pointOf(at))
  return { ...path, points: inserted }
}

// Index of a point in a points list by exact match (0.001px), else the point nearest a fallback point
function pointIndexIn(points: readonly Point[], point: Point, fallback: Point): number {
  const exact = points.findIndex((candidate) => pointDistance(candidate, point) < 0.001)
  if (exact >= 0) return exact
  let nearest = -1
  let nearestDistance = Infinity
  for (const [index, candidate] of points.entries()) {
    const distance = pointDistance(candidate, fallback)
    if (distance < nearestDistance) {
      nearest = index
      nearestDistance = distance
    }
  }
  return nearest
}

// The `points` of a polyline, smoothStep or custom path; undefined for other types
const routablePathPointsOf = (path: PathConfig): readonly Point[] | undefined =>
  path.type === "polyline" || path.type === "smoothStep" || path.type === "custom"
    ? path.points
    : undefined

// PathPointHandle's default onMove: the path with the matching point replaced by drag.at
export function movePathPoint(drag: PathHandleMove, point: Point): PathConfig | null {
  const points = routablePathPointsOf(drag.path)
  if (!points?.length) return null
  const index = pointIndexIn(points, point, drag.start)
  // The path has points (routablePathPointsOf), so it is a polyline, smoothStep or custom path.
  return {
    ...drag.path,
    points: points.map((candidate, i) => (i === index ? pointOf(drag.at) : pointOf(candidate))),
  } as PathConfig
}

// PathPointHandle's default onRemove: the path without the matching point
export function removePathPoint(remove: PathHandleRemove, point: Point): PathConfig | null {
  const points = routablePathPointsOf(remove.path)
  if (!points?.length) return null
  const index = pointIndexIn(points, point, remove.at)
  // The path has points (routablePathPointsOf), so it is a polyline, smoothStep or custom path.
  return {
    ...remove.path,
    points: points.filter((candidate, i) => i !== index).map(pointOf),
  } as PathConfig
}

// Copies a path config with new points
function pathWithPoints<Path extends PathConfig>(path: Path, points: Point[]): Path {
  return { ...path, points }
}

// Strips the edge end keys (fromAnchor, toAnchor, fromGap, toGap) the edge merges into its path, giving the public PathConfig
export function pathWithoutEnds(path: EdgePath): PathConfig {
  const { fromAnchor, toAnchor, fromGap, toGap, ...rest } = path
  return rest
}

// True when point a lies on the axis-aligned segment b-c (same x or same y, within tolerance) and between its ends
function pointOnAxisSegment(point: Point, start: Point, end: Point, tolerance: number): boolean {
  const onVertical =
    Math.abs(point.x - start.x) <= tolerance && Math.abs(point.x - end.x) <= tolerance
  const onHorizontal =
    Math.abs(point.y - start.y) <= tolerance && Math.abs(point.y - end.y) <= tolerance
  if (onVertical) return withinRange(point.y, start.y, end.y, tolerance)
  return !!onHorizontal && withinRange(point.x, start.x, end.x, tolerance)
}

// True when a is between b and c, widened by tolerance
function withinRange(value: number, a: number, b: number, tolerance: number): boolean {
  return value >= Math.min(a, b) - tolerance && value <= Math.max(a, b) + tolerance
}

// The public diagram-ui/paths `simplifyWaypoints(request, { tolerance })`: drops points within tolerance of the previous point or the ends and collinear points (smoothStep: only when all three share an x or y); other path types return unchanged
export function simplifyWaypoints(
  request: EdgePathRequest,
  options: { tolerance?: number } = {},
): PathConfig {
  const { path, ends } = request
  if (path.type !== "polyline" && path.type !== "smoothStep") return path
  const tolerance = Math.max(0, options.tolerance ?? 1)
  const isSmoothStep = path.type === "smoothStep"
  const points = path.points ?? []
  const offset = isSmoothStep ? Math.max(0, path.offset ?? 16) : 0
  // An end point within the stub's offset of its end, in line with its neighbour, is a stub corner and stays
  const isStubCorner = (point: Point | undefined, neighbour: Point | undefined, end: Point) =>
    !!point &&
    !!neighbour &&
    pointDistance(point, end) < offset &&
    (Math.abs(point.x - neighbour.x) < 1e-6 || Math.abs(point.y - neighbour.y) < 1e-6)
  const keepFirst = isStubCorner(points[0], points[1], ends.from)
  const keepLast = isStubCorner(points.at(-1), points.at(-2), ends.to)
  const isKeptEnd = (point: Point) =>
    (keepFirst && point === points[0]) || (keepLast && point === points.at(-1))
  const spaced: Point[] = []
  let previous = ends.from
  for (const point of points) {
    if (!(pointDistance(point, previous) <= tolerance) || (keepFirst && point === points[0])) {
      spaced.push(point)
      previous = point
    }
  }
  while (
    spaced.length > 0 &&
    !(keepLast && spaced.at(-1) === points.at(-1)) &&
    pointDistance(spaced[spaced.length - 1], ends.to) <= tolerance
  ) {
    spaced.pop()
  }
  const kept: Point[] = []
  for (let index = 0; index < spaced.length; index++) {
    const point = spaced[index]
    const before = kept[kept.length - 1] ?? ends.from
    const after = spaced[index + 1] ?? ends.to
    const collinear = isSmoothStep
      ? pointOnAxisSegment(point, before, after, tolerance)
      : pointNearLine(point, before, after, tolerance)
    if (!collinear || isKeptEnd(point)) kept.push(pointOf(point))
  }
  if (isSmoothStep && kept.length === 0) {
    const { points, ...rest } = path
    return rest
  }
  return { ...path, points: kept }
}

// True when a point is within tolerance of the line between two others and projects between them
function pointNearLine(point: Point, start: Point, end: Point, tolerance: number): boolean {
  const length = pointDistance(start, end)
  if (length < 1e-6) return pointDistance(point, start) <= tolerance
  const along =
    ((point.x - start.x) * (end.x - start.x) + (point.y - start.y) * (end.y - start.y)) /
    (length * length)
  return (
    !(along < 0) &&
    !(along > 1) &&
    Math.abs((end.x - start.x) * (start.y - point.y) - (start.x - point.x) * (end.y - start.y)) /
      length <=
      tolerance
  )
}

// The public diagram-ui/paths `midpoint(a, b)`: the point halfway between two points
export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

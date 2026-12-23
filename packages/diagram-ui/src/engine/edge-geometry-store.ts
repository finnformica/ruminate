// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// The edge geometry store (the inner IIFE at 3621 of the original): routes every edge from the
// graph store and the live node geometry, with drafts (an edge being edited), spread groups,
// line hops, and the morph/interpolate transitions between routes.
import type { EdgeEntry, EdgePath, GraphStore } from "./graph-store"
import {
  lerpEndKeepNormal,
  lerpEndWithNormal,
  lerpPathEnds,
  pathPointsOf,
  samePoint,
  translatePathPoints,
  type PathEnds,
} from "./path-interpolation"
import type { AnimationEnv, CssTimingReader, MotionStore } from "./types"
import {
  boundsUnion,
  edgeGeometryFromSegments,
  pathEndpointsOf,
  pathHandlePointsOf,
  pointsSameDirection,
} from "../geometry/edge-geometry"
import { liveAbsoluteBoundsOf } from "../geometry/live-geometry"
import { SpatialIndex } from "../geometry/spatial-index"
import {
  lineOrientation,
  lineSegmentsOf,
  pathWithoutHop,
  plainValueEqual,
} from "../motion/edge-compare"
import { rectsEqual } from "../motion/geometry"
import {
  flattenSegments,
  pointDistance,
  pointSub,
  polylineLength,
  samplePathPoints,
  segmentsBounds,
} from "../motion/path-geometry"
import { defaultAnimationEnv, runTransition } from "../motion/transitions"
import { selfLoopRoute } from "../paths/edge-ends"
import { resolveEdgeEnds, routeEdge } from "../paths/edge-route"
import { simplifyRoute } from "../paths/orthogonal-route"
import { clonePoint, freeEndGeometry } from "../paths/path-config"
import {
  interpolatePoints,
  orientationMismatchCost,
  runCustomRoute,
  segmentEndPoint,
  segmentsToPathData,
} from "../paths/path-data"
import { resolveEdgeEndPoints, routeSmoothStep } from "../paths/smooth-step-route"
import type {
  EdgeId,
  NodeGeometry,
  NodeId,
  Point,
  Rect,
  ResolvedEnd,
  Segment,
  Transition,
} from "../types"

// ---- Types

type RoutedEdge = ReturnType<typeof routeEdge>
/** The parts of a route inside its nodes (drawn by `Diagram.EdgeExtension`), as `routeEdge` returns them. */
export type InsideParts = NonNullable<RoutedEdge["inside"]>

/** A routed edge before its path data is built: the ends, the drawn and the hit segments. */
interface RouteResult {
  from: ResolvedEnd
  to: ResolvedEnd
  visible: Segment[]
  hit: Segment[]
  inside: InsideParts | undefined
}

/** An edge's geometry as the store publishes it: ends, segments and path data for the drawn and the hit path, bounds. */
export interface EdgeGeometry {
  from: ResolvedEnd
  to: ResolvedEnd
  segments: Segment[]
  d: string
  hitSegments: Segment[]
  hitD: string
  bounds: Rect
  inside?: InsideParts
}

export interface MarkerLengths {
  start: number
  end: number
}

/** The ends a draft moves: they override the entry's. */
type DraftEnds = Partial<Pick<EdgeEntry, "from" | "to" | "fromPort" | "toPort">>

/** A path being edited, shown in place of the entry's; `held` keeps it until the entry changes. */
interface EdgeDraft {
  path: EdgePath
  held: boolean
  ends?: DraftEnds
}

interface HopSpec {
  style: "arc" | "gap"
  size: number
}

/** An edge's place in its spread group: signed index from the middle, and half the group's span. */
interface SpreadPlacement {
  index: number
  half: number
}

/** The ends that glide: a reconnected end keeps its old point and normal while the route moves. */
interface GlideEnds {
  from?: ResolvedEnd
  to?: ResolvedEnd
}

/** A path with the keys every type may carry, for destructuring across the union. */
type LoosePath = EdgePath & { hop?: unknown; points?: unknown }

/** Which ends are fixed (a port or a free point), with the glide's end overrides when there is one. */
interface EndOverrides {
  from: boolean
  to: boolean
  fromEnd?: ResolvedEnd
  toEnd?: ResolvedEnd
}

/** A transition whose points interpolate from the old route to the new. */
interface InterpolateSource extends PathEnds {
  kind: "interpolate"
  points: { from: Point[]; to: Point[] } | null
  glide: GlideEnds | null | undefined
}

/** A transition that morphs the shown route into the new one by sampled points. */
interface MorphSource {
  kind: "morph"
  record: EdgeEntry | null
  shown: RouteResult
}

interface EdgeTransition {
  source: InterpolateSource | MorphSource
  s: number
  running: { stop(): void } | null
}

interface TransitionSettings {
  transition: Transition
  cssTiming: CssTimingReader | undefined
}

/** A point crossing between two straight segments, for a hop. */
interface Crossing {
  index: number
  at: number
  dir: ReturnType<typeof lineOrientation>
  otherDir: ReturnType<typeof lineOrientation>
}

/** The end pairs of a polyline route whose interior points are matched (the ends are added for the matching). */
interface EndPairs {
  from: [Point, Point]
  to: [Point, Point]
}

/** The corner lists a smoothStep interpolation falls back to when a route has no points of its own. */
interface CornerFallback {
  shown: Point[] | null
  next: Point[] | null
}

export interface EdgeGeometryStoreOptions {
  env?: AnimationEnv
  spatialIndex?: ConstructorParameters<typeof SpatialIndex>[0]
}

export interface EdgeGeometryStore {
  get(id: EdgeId): EdgeGeometry | undefined
  markerLengths(id: EdgeId): Partial<MarkerLengths>
  setMarkerLengths(id: EdgeId, lengths: Partial<MarkerLengths> | null): void
  subscribe(id: EdgeId, listener: (geometry: EdgeGeometry | undefined) => void): () => void
  subscribeChanges(listener: (ids: EdgeId[]) => void): () => void
  queryEdges(rect: Rect): EdgeId[]
  /** A node's geometry with live overrides (a drag, a resize) applied. */
  nodeGeometry(id: NodeId): NodeGeometry | undefined
  setDraft(id: EdgeId, path: EdgePath | null, ends?: DraftEnds): void
  draft(id: EdgeId): EdgePath | null
  holdDraft(id: EdgeId): void
  /** The entry with its draft applied, as the edge is shown. */
  shown(id: EdgeId): EdgeEntry | undefined
  /** The route's points (the corners of a smoothStep or polyline, else the segment ends); `settled` ignores drafts and live geometry. */
  points(id: EdgeId, settled?: boolean): Point[] | null
  /** The edge's points were carried along with its nodes in the last route. */
  carries(id: EdgeId): boolean
  setTransition(id: EdgeId, transition: Transition | null, cssTiming?: CssTimingReader): void
  dispose(): void
}

// ---- Pure helpers

/** Whether a path's `hop` option asks for hops, and how. */
function hopSpecOf(path: EdgePath): HopSpec | null {
  if (path.type === "bezier") return null
  const hop = path.hop
  if (!hop) return null
  const style = hop === true ? "arc" : (hop.style ?? "arc")
  const size = hop === true ? 6 : (hop.size ?? 6)
  return size > 0 ? { style, size } : null
}

/** Where the straight segments of one path cross those of another (interior crossings only). */
function crossingsOf(segments: Segment[], otherSegments: Segment[]): Crossing[] {
  const crossings: Crossing[] = []
  const otherLines = lineSegmentsOf(otherSegments)
  if (otherLines.length === 0) return crossings
  for (const line of lineSegmentsOf(segments)) {
    const direction = { x: line.b.x - line.a.x, y: line.b.y - line.a.y }
    const length = Math.hypot(direction.x, direction.y)
    if (length < 1e-6) continue
    for (const other of otherLines) {
      const otherDirection = { x: other.b.x - other.a.x, y: other.b.y - other.a.y }
      const cross = direction.x * otherDirection.y - direction.y * otherDirection.x
      if (Math.abs(cross) < 1e-6) continue
      const offset = { x: other.a.x - line.a.x, y: other.a.y - line.a.y }
      const t = (offset.x * otherDirection.y - offset.y * otherDirection.x) / cross
      const u = (offset.x * direction.y - offset.y * direction.x) / cross
      if (t <= 1e-6 || t >= 1 - 1e-6 || u <= 1e-6 || u >= 1 - 1e-6) continue
      crossings.push({
        index: line.index,
        at: t * length,
        dir: lineOrientation(line),
        otherDir: lineOrientation(other),
      })
    }
  }
  return crossings
}

/** The segments with a hop (an arc or a gap) at each crossing, nearby crossings merged into one. */
function insertHops(
  segments: Segment[],
  crossings: Crossing[],
  { style, size }: HopSpec,
): Segment[] {
  if (crossings.length === 0) return segments
  const crossingsByIndex = new Map<number, number[]>()
  for (const crossing of crossings) {
    const ats = crossingsByIndex.get(crossing.index)
    if (ats) ats.push(crossing.at)
    else crossingsByIndex.set(crossing.index, [crossing.at])
  }
  const result: Segment[] = []
  let previous: Point | null = null
  segments.forEach((segment, index) => {
    const ats = crossingsByIndex.get(index)
    if (segment.type !== "L" || !previous || !ats) {
      result.push(segment)
      previous = { x: segment.x, y: segment.y }
      return
    }
    const start = previous
    const dx = segment.x - start.x
    const dy = segment.y - start.y
    const length = Math.hypot(dx, dy)
    const unit = { x: dx / length, y: dy / length }
    const pointAt = (distance: number): Point => ({
      x: start.x + unit.x * distance,
      y: start.y + unit.y * distance,
    })
    const inRange = ats.filter((at) => at >= size && at <= length - size).sort((a, b) => a - b)
    const ranges: [number, number][] = []
    for (const at of inRange) {
      const last = ranges[ranges.length - 1]
      if (last && at - size < last[1]) last[1] = at + size
      else ranges.push([at - size, at + size])
    }
    const normal = { x: unit.y, y: -unit.x }
    const sweep = normal.y < -1e-6 || (Math.abs(normal.y) <= 1e-6 && normal.x < 0)
    const rotation = (180 * Math.atan2(unit.y, unit.x)) / Math.PI
    let cursor = 0
    for (const [from, to] of ranges) {
      const fromPoint = pointAt(from)
      const toPoint = pointAt(to)
      if (from - cursor > 1e-6) result.push({ type: "L", x: fromPoint.x, y: fromPoint.y })
      if (style === "gap") result.push({ type: "M", x: toPoint.x, y: toPoint.y })
      else {
        result.push({
          type: "A",
          rx: (to - from) / 2,
          ry: size,
          rotation,
          largeArc: false,
          sweep,
          x: toPoint.x,
          y: toPoint.y,
        })
      }
      cursor = to
    }
    result.push(segment)
    previous = { x: segment.x, y: segment.y }
  })
  return result
}

/** The sampled points reversed when the paths run opposite ways, so the morph does not twist. */
function alignDirection(points: Point[], target: Point[]): Point[] {
  const first = points[0]
  const last = points[points.length - 1]
  const targetFirst = target[0]
  const targetLast = target[target.length - 1]
  if (!first || !last || !targetFirst || !targetLast) return points
  const straight = pointDistance(first, targetFirst) + pointDistance(last, targetLast)
  return pointDistance(first, targetLast) + pointDistance(last, targetFirst) < straight
    ? [...points].reverse()
    : points
}

/** The drawn segments at progress t of a morph: both routes sampled at the same count and blended point by point. */
function morphSegments(from: Segment[], to: Segment[], t: number): Segment[] {
  if (t === 0) return from.map((segment) => ({ ...segment }))
  if (t === 1) return to.map((segment) => ({ ...segment }))
  const count = Math.min(
    96,
    Math.max(
      8,
      Math.ceil(
        Math.max(polylineLength(flattenSegments(from)), polylineLength(flattenSegments(to))) / 6,
      ),
    ),
  )
  const toPoints = samplePathPoints(to, count)
  const fromPoints = alignDirection(samplePathPoints(from, count), toPoints)
  if (fromPoints.length === 0 || toPoints.length === 0) return to.map((segment) => ({ ...segment }))
  return toPoints.map((point, index): Segment => {
    const start = fromPoints[index]
    return {
      type: index === 0 ? "M" : "L",
      x: start.x + (point.x - start.x) * t,
      y: start.y + (point.y - start.y) * t,
    }
  })
}

/** The end records of a path. The store's anchors are resolved, which `pathEndpointsOf` types loosely. */
function pathEndsOf(path: EdgePath): PathEnds {
  return pathEndpointsOf(path) as PathEnds
}

/** The path with its end records replaced by the given ones (missing ones dropped). */
function withPathEnds(path: EdgePath, ends: PathEnds): EdgePath {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { fromAnchor, toAnchor, fromPoint, toPoint, ...rest } = path
  return {
    ...rest,
    ...(ends.from ? { fromAnchor: ends.from } : {}),
    ...(ends.to ? { toAnchor: ends.to } : {}),
    ...(ends.fromPoint ? { fromPoint: ends.fromPoint } : {}),
    ...(ends.toPoint ? { toPoint: ends.toPoint } : {}),
  }
}

/** The path at progress t of an interpolate transition: ends blended, points interpolated. */
function interpolatedPath(source: InterpolateSource, path: EdgePath, t: number): EdgePath {
  const blended = withPathEnds(path, lerpPathEnds(source, pathEndsOf(path), t))
  if (!source.points || blended.type === "straight" || blended.type === "bezier") return blended
  const points = interpolatePoints(source.points.from, source.points.to, t, path.type !== "custom")
  return { ...blended, points }
}

/** The corners of a hit path made of lines (and quadratic corners), simplified; null when it has curves or arcs. */
function cornersOf(segments: Segment[]): Point[] | null {
  const points: Point[] = []
  for (const segment of segments) {
    if (segment.type === "C" || segment.type === "A") return null
    if (segment.type === "Q") points.push({ x: segment.x1, y: segment.y1 })
    points.push({ x: segment.x, y: segment.y })
  }
  return simplifyRoute(points)
}

/** Two paths can interpolate: same type, same kind of ends (unless that end glides), same other options. */
function pathsInterpolable(
  from: EdgePath,
  to: EdgePath,
  glide: GlideEnds | null | undefined,
): boolean {
  if (from.type !== to.type) return false
  const {
    fromAnchor,
    toAnchor,
    fromPoint,
    toPoint,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    hop,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    points,
    ...fromRest
  } = from as LoosePath
  const {
    fromAnchor: nextFromAnchor,
    toAnchor: nextToAnchor,
    fromPoint: nextFromPoint,
    toPoint: nextToPoint,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    hop: nextHop,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    points: nextPoints,
    ...toRest
  } = to as LoosePath
  const fromOk = !!glide?.from || (!fromAnchor == !nextFromAnchor && !fromPoint == !nextFromPoint)
  const toOk = !!glide?.to || (!toAnchor == !nextToAnchor && !toPoint == !nextToPoint)
  return fromOk && toOk && plainValueEqual(fromRest, toRest)
}

/** The points a running interpolation currently shows, else the path's own. */
function currentPointsOf(transition: EdgeTransition, path: EdgePath): readonly Point[] {
  const source = transition.source
  return source.kind === "interpolate" && source.points
    ? interpolatePoints(source.points.from, source.points.to, transition.s, path.type !== "custom")
    : pathPointsOf(path)
}

/**
 * Matches every point of the longer list to one of the shorter (monotonic, by distance and
 * orientation cost); `turns` when a matched pair of legs changes orientation.
 */
function matchPoints(
  longer: readonly Point[],
  shorter: readonly Point[],
): { map: number[]; turns: boolean } {
  const rows = longer.length
  const columns = shorter.length
  const cost: number[][] = Array.from({ length: rows }, () => Array<number>(columns).fill(1 / 0))
  const back: number[][] = Array.from({ length: rows }, () => Array<number>(columns).fill(-1))
  cost[0][0] = pointDistance(longer[0], shorter[0])
  for (let row = 1; row < rows; row++) {
    const previousCosts = cost[row - 1]
    const rowCosts = cost[row]
    const rowBack = back[row]
    const previousPoint = longer[row - 1]
    const point = longer[row]
    for (
      let column = Math.max(0, columns - (rows - row));
      column <= Math.min(row, columns - 1);
      column++
    ) {
      const target = shorter[column]
      const distance = pointDistance(point, target)
      for (const from of [column, column - 1]) {
        const previousCost = from >= 0 ? previousCosts[from] : 1 / 0
        if (previousCost === 1 / 0) continue
        const total =
          previousCost +
          orientationMismatchCost(previousPoint, point, shorter[from], target) +
          distance
        if (total < rowCosts[column]) {
          rowCosts[column] = total
          rowBack[column] = from
        }
      }
    }
  }
  const map: number[] = Array(rows)
  let column = columns - 1
  let turns = false
  for (let row = rows - 1; row >= 0; row--) {
    map[row] = column
    const from = back[row][column]
    if (row > 0) {
      if (
        orientationMismatchCost(longer[row - 1], longer[row], shorter[from], shorter[column]) >= 1e9
      )
        turns = true
      column = from
    }
  }
  return { map, turns }
}

/** Two point lists of equal length to interpolate between, the shorter one's points repeated by the matching; null when they cannot. */
function matchPointLists(
  from: readonly Point[],
  to: readonly Point[],
  type: EdgePath["type"],
  ends: EndPairs | undefined,
): { from: Point[]; to: Point[] } | null {
  if (from.length === 0 || to.length === 0 || (type === "custom" && from.length !== to.length))
    return null
  const fromAll = ends ? [ends.from[0], ...from, ends.from[1]] : from
  const toAll = ends ? [ends.to[0], ...to, ends.to[1]] : to
  const toIsLonger = toAll.length >= fromAll.length
  const longer = toIsLonger ? toAll : fromAll
  const shorter = toIsLonger ? fromAll : toAll
  const { map, turns } = matchPoints(longer, shorter)
  if (turns && type === "polyline") return null
  const matched = map.map((index) => ({ ...shorter[index] }))
  const copied = longer.map((point) => ({ ...point }))
  const pair = toIsLonger ? { from: matched, to: copied } : { from: copied, to: matched }
  return ends ? { from: pair.from.slice(1, -1), to: pair.to.slice(1, -1) } : pair
}

/** The point pairs of an interpolation; none for straight and bezier paths (they have no points). */
function pointPairsOf(
  from: readonly Point[],
  to: readonly Point[],
  path: EdgePath,
  ends: EndPairs | undefined,
): { from: Point[]; to: Point[] } | null {
  return path.type === "straight" || path.type === "bezier"
    ? null
    : matchPointLists(from, to, path.type, ends)
}

/** The interpolate transition from the previous entry to the next, or null when the change cannot interpolate. */
function interpolateSourceOf(
  previous: EdgeEntry,
  next: EdgeEntry,
  running: EdgeTransition | undefined,
  {
    ends,
    glide,
    corners,
  }: { ends: EndPairs | undefined; glide: GlideEnds | null; corners: CornerFallback | null },
): InterpolateSource | null {
  if (
    (!glide && (previous.from !== next.from || previous.to !== next.to)) ||
    !pathsInterpolable(previous.path, next.path, glide)
  ) {
    return null
  }
  const runningSource = running?.source
  if (runningSource && runningSource.kind !== "interpolate") return null
  const previousEnds = pathEndsOf(previous.path)
  const startEnds: PathEnds = runningSource
    ? lerpPathEnds(runningSource, previousEnds, running?.s ?? 0)
    : previousEnds
  let fromPoints = running ? currentPointsOf(running, previous.path) : pathPointsOf(previous.path)
  let toPoints = pathPointsOf(next.path)
  if (plainValueEqual(fromPoints, toPoints))
    return { kind: "interpolate", ...startEnds, points: null, glide }
  if (corners && fromPoints.length === 0) fromPoints = corners.shown ?? []
  else if (corners && toPoints.length === 0) toPoints = corners.next ?? []
  const points = pointPairsOf(fromPoints, toPoints, next.path, ends)
  return points ? { kind: "interpolate", ...startEnds, points, glide } : null
}

/** The corners of a smoothStep or polyline route, the end points of anything else, as a point list. */
function orthogonalPoints(
  path: EdgePath,
  from: NodeGeometry,
  to: NodeGeometry,
  spread: SpreadPlacement | undefined,
  ends: EndOverrides,
  markers: Partial<MarkerLengths>,
): Point[] | null {
  if (path.type !== "smoothStep" && path.type !== "polyline") return null
  const {
    a: fromEnd,
    b: toEnd,
    via,
    cross,
  } = resolveEdgeEnds(path, from, to, spread, ends, markers)
  const loop = selfLoopRoute(path, fromEnd, toEnd, via)
  if (loop) return loop.points.map(clonePoint)
  if (path.type === "polyline") return [fromEnd.end.point, ...via.map(clonePoint), toEnd.end.point]
  const lengths = { start: markers.start ?? 0, end: markers.end ?? 0 }
  return routeSmoothStep(
    path,
    fromEnd,
    toEnd,
    via,
    path.fromGap ?? 0,
    path.toGap ?? 0,
    lengths,
    cross,
  ).points
}

/** The points of a route: the orthogonal corners when it has them, else the distinct segment end points. */
function routePoints(
  path: EdgePath,
  from: NodeGeometry,
  to: NodeGeometry,
  spread: SpreadPlacement | undefined,
  ends: EndOverrides,
  markers: Partial<MarkerLengths> = {},
): Point[] {
  const corners = orthogonalPoints(path, from, to, spread, ends, markers)
  if (corners) return corners
  let segments: Segment[]
  if (path.type === "custom") {
    const { a: fromEnd, b: toEnd } = resolveEdgeEnds(path, from, to, spread, ends, markers)
    segments = runCustomRoute(path, fromEnd, toEnd)
  } else segments = routeEdge(path, from, to, markers, spread, ends, false).segments
  const points: Point[] = []
  for (const segment of segments) {
    const point = segmentEndPoint(segment)
    const last = points[points.length - 1]
    if (!last || pointDistance(last, point) > 1e-6) points.push(point)
  }
  return points
}

// Builds the edge geometry store: routes edges from the store and the live node geometry, with drafts, spread groups, hops and the transitions between routes
export function createEdgeGeometryStore(
  store: GraphStore,
  motion: MotionStore,
  options: EdgeGeometryStoreOptions = {},
): EdgeGeometryStore {
  const env = options.env ?? defaultAnimationEnv
  const geometries = new Map<EdgeId, EdgeGeometry>()
  const markerLengths = new Map<EdgeId, MarkerLengths>()
  const spatialIndex = new SpatialIndex(options.spatialIndex)
  const listeners = new Map<EdgeId, Set<(geometry: EdgeGeometry | undefined) => void>>()
  const changeListeners = new Set<(ids: EdgeId[]) => void>()
  /** The spread group an edge belongs to, and each group's edges in id order. */
  const spreadKeyOfEdge = new Map<EdgeId, string>()
  const spreadGroups = new Map<string, EdgeId[]>()
  /** The entry last seen per edge, to tell what a flush changed. */
  const lastEntries = new Map<EdgeId, EdgeEntry>()
  const transitionSettings = new Map<EdgeId, TransitionSettings>()
  const transitions = new Map<EdgeId, EdgeTransition>()
  /** Geometry before hops are cut into it. */
  const baseGeometries = new Map<EdgeId, EdgeGeometry>()
  const hops = new Map<EdgeId, HopSpec>()
  /** The edges a hopping edge crosses, and the reverse. */
  const crossedEdges = new Map<EdgeId, Set<EdgeId>>()
  const crossedBy = new Map<EdgeId, Set<EdgeId>>()
  const drafts = new Map<EdgeId, EdgeDraft>()
  /** Edges whose points were carried along with their nodes in the last route. */
  const carried = new Set<EdgeId>()
  /** The carry of an edge in transition: by how much, and where its from node was. */
  const carryOffsets = new Map<EdgeId, { by: Point; at: Point }>()

  /** The entry with its draft's ends applied. */
  function withDraftEnds(id: EdgeId, entry: EdgeEntry): EdgeEntry {
    const ends = drafts.get(id)?.ends
    if (!ends) return entry
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { fromPort, toPort, ...rest } = entry
    return { ...rest, ...ends }
  }

  function settledNodeGeometry(id: NodeId): NodeGeometry | undefined {
    const bounds = store.getAbsoluteBounds(id)
    const node = store.getNode(id)
    return bounds && node ? { id, bounds, shape: node.shape } : undefined
  }

  function liveNodeGeometry(id: NodeId): NodeGeometry | undefined {
    const bounds = store.getAbsoluteBounds(id)
    const node = store.getNode(id)
    if (!bounds || !node) return
    if (!motion.active()) return { id, bounds, shape: node.shape }
    const liveBounds = liveAbsoluteBoundsOf(store, motion, id)
    return liveBounds && { id, bounds: liveBounds, shape: node.shape }
  }

  /** The geometry of an edge end: the node's, or a zero-size one at a free point. */
  function endGeometryOf(
    end: NodeId | null,
    point: Point | undefined,
    geometryOf: (id: NodeId) => NodeGeometry | undefined,
  ): NodeGeometry | undefined {
    if (end !== null) return geometryOf(end)
    return point && Number.isFinite(point.x) && Number.isFinite(point.y)
      ? freeEndGeometry(point)
      : undefined
  }

  /** Which ends are fixed: a port, or a free point. */
  function fixedEndsOf(entry: EdgeEntry): EndOverrides {
    return {
      from: entry.fromPort !== undefined || entry.from === null,
      to: entry.toPort !== undefined || entry.to === null,
    }
  }

  /** Routes an edge: the drawn segments (shortened by the markers) and the hit segments. */
  function routeOf(
    id: EdgeId,
    entry: EdgeEntry,
    path: EdgePath = drafts.get(id)?.path ?? entry.path,
    glide?: { ends: GlideEnds; s: number },
  ): RouteResult | undefined {
    const from = endGeometryOf(entry.from, path.fromPoint ?? entry.path.fromPoint, liveNodeGeometry)
    const to = endGeometryOf(entry.to, path.toPoint ?? entry.path.toPoint, liveNodeGeometry)
    if (!from || !to) return
    const routedPath = carriedPath(id, entry, path, from, to)
    const markers = markerLengths.get(id)
    const spread = glide ? undefined : spreadOf(id, entry)
    let ends = fixedEndsOf(entry)
    if (glide) {
      const target = resolveEdgeEndPoints(entry.path, from, to, ends, markers)
      const { ends: glideEnds, s } = glide
      ends = {
        ...ends,
        fromEnd: glideEnds.from && lerpEndKeepNormal(glideEnds.from, target.from, s),
        toEnd: glideEnds.to && lerpEndKeepNormal(glideEnds.to, target.to, s),
      }
    }
    const hit = routeEdge(routedPath, from, to, markers ?? {}, spread, ends, false)
    const visible = markers ? routeEdge(routedPath, from, to, markers, spread, ends) : hit
    return {
      from: hit.from,
      to: hit.to,
      visible: visible.segments,
      hit: hit.segments,
      inside: hit.inside,
    }
  }

  /** The path with its points shifted when both of its nodes moved by the same delta (a drag carries the corners along). */
  function carriedPath(
    id: EdgeId,
    entry: EdgeEntry,
    path: EdgePath,
    from: NodeGeometry,
    to: NodeGeometry,
  ): EdgePath {
    const stored = store.getEdge(id)
    const draftPath = drafts.get(id)?.path
    carried.delete(id)
    if (!stored || !pathPointsOf(path).length || !(draftPath || motion.active())) return path
    const fromShift = nodeShiftOf(
      entry.from,
      stored.from,
      stored.path.fromPoint,
      draftPath?.fromPoint,
      from,
    )
    const toShift =
      fromShift && nodeShiftOf(entry.to, stored.to, stored.path.toPoint, draftPath?.toPoint, to)
    if (!toShift || !(fromShift.x || fromShift.y) || !samePoint(fromShift, toShift)) return path
    carried.add(id)
    const fromBounds = stored.from === null ? undefined : store.getAbsoluteBounds(stored.from)
    if (fromBounds && transitionSettings.has(id)) {
      carryOffsets.set(id, { by: fromShift, at: { x: fromBounds.x, y: fromBounds.y } })
    }
    return translatePathPoints(path, fromShift)
  }

  /** The node's live override is a transition frame (`transition: true`, set by Diagram.Node). TODO(port): geometry/live-geometry.ts's `LiveOverride` lacks the `transition` flag. */
  const overrideInTransition = (id: NodeId): boolean =>
    !!(motion.get(id) as { transition?: unknown } | undefined)?.transition

  /** A node, or one of its ancestors, or (for a group) one of its descendants, is in a live transition. */
  function inTransition(nodeId: NodeId): boolean {
    for (let id: NodeId | undefined = nodeId, depth = 0; id !== undefined; depth++) {
      if (depth > 64 || overrideInTransition(id)) return true
      id = store.getNode(id)?.parentId
    }
    const descendantInTransition = (id: NodeId, depth: number): boolean => {
      if (!store.getNode(id)?.group || depth > 64) return false
      for (const childId of store.childrenOf(id)) {
        if (overrideInTransition(childId) || descendantInTransition(childId, depth + 1)) return true
      }
      return false
    }
    return descendantInTransition(nodeId, 0)
  }

  /** How far an end moved from its settled place: a free point's draft offset, or a node's live offset at the same size. */
  function nodeShiftOf(
    end: NodeId | null,
    storedEnd: NodeId | null,
    storedPoint: Point | undefined,
    draftPoint: Point | undefined,
    geometry: NodeGeometry,
  ): Point | undefined {
    if (end !== storedEnd) return
    if (end === null) return storedPoint && pointSub(draftPoint ?? storedPoint, storedPoint)
    if (inTransition(end)) return
    const settledBounds = store.getAbsoluteBounds(end)
    const liveBounds = geometry.bounds
    return settledBounds &&
      liveBounds.width === settledBounds.width &&
      liveBounds.height === settledBounds.height
      ? pointSub(liveBounds, settledBounds)
      : undefined
  }

  function stopTransition(id: EdgeId): void {
    transitions.get(id)?.running?.stop()
    transitions.delete(id)
  }

  function pointsOf(id: EdgeId, settled = false): Point[] | null {
    const stored = store.getEdge(id)
    if (!stored) return null
    const geometryOf = settled ? settledNodeGeometry : liveNodeGeometry
    const entry = settled ? stored : withDraftEnds(id, stored)
    const path = (settled ? undefined : drafts.get(id)?.path) ?? stored.path
    const from = endGeometryOf(entry.from, path.fromPoint ?? stored.path.fromPoint, geometryOf)
    const to = endGeometryOf(entry.to, path.toPoint ?? stored.path.toPoint, geometryOf)
    if (!from || !to) return null
    const ends = fixedEndsOf(entry)
    return routePoints(
      settled ? path : carriedPath(id, entry, path, from, to),
      from,
      to,
      spreadOf(id, entry),
      ends,
      markerLengths.get(id),
    )
  }

  /** The edge's place in its spread group, when it is in one and its draft keeps it there. */
  function spreadOf(id: EdgeId, entry: EdgeEntry): SpreadPlacement | undefined {
    if (entry.from === null || entry.to === null) return
    const key = spreadKeyOfEdge.get(id)
    const draft = drafts.get(id)
    if (draft?.ends && spreadKeyOf({ ...entry, path: draft.path }) !== key) return
    const group = key === undefined ? undefined : spreadGroups.get(key)
    if (!group || group.length < 2) return
    const half = (group.length - 1) / 2
    const index = group.indexOf(id) - half
    return { index: (entry.from ?? "") < (entry.to ?? "") ? index : -index, half }
  }

  /** The spread group key of an entry (its two nodes, ordered), when its path spreads. */
  function spreadKeyOf(entry: EdgeEntry | undefined): string | undefined {
    const path = entry?.path
    if (
      !entry ||
      !path ||
      path.type === "polyline" ||
      path.type === "custom" ||
      entry.from === null ||
      entry.to === null ||
      (path.type === "smoothStep" && path.points?.length) ||
      !(path.spread !== undefined && path.spread > 0) ||
      path.fromAnchor ||
      path.toAnchor ||
      entry.from === entry.to
    ) {
      return
    }
    const [first, second] = entry.from < entry.to ? [entry.from, entry.to] : [entry.to, entry.from]
    return JSON.stringify([first, second])
  }

  /** Records which edges an edge crosses (and the reverse index). */
  function setCrossings(id: EdgeId, crossed: Set<EdgeId> | null): void {
    for (const otherId of crossedEdges.get(id) ?? []) {
      if (crossed?.has(otherId)) continue
      const reverse = crossedBy.get(otherId)
      reverse?.delete(id)
      if (reverse?.size === 0) crossedBy.delete(otherId)
    }
    if (!crossed || crossed.size === 0) {
      crossedEdges.delete(id)
      return
    }
    for (const otherId of crossed) {
      let reverse = crossedBy.get(otherId)
      if (!reverse) {
        reverse = new Set()
        crossedBy.set(otherId, reverse)
      }
      reverse.add(id)
    }
    crossedEdges.set(id, crossed)
  }

  /** The geometry of an edge before hops: its draft, its running transition, or its plain route. */
  function routeGeometry(id: EdgeId): EdgeGeometry | undefined {
    const entry = store.getEdge(id)
    if (!entry) return
    if (drafts.has(id)) {
      const route = routeOf(id, withDraftEnds(id, entry))
      return route && edgeGeometryFromSegments(route)
    }
    const transition = transitions.get(id)
    if (transition?.source.kind === "interpolate") {
      const { source, s } = transition
      const path = interpolatedPath(source, entry.path, s)
      const route = routeOf(id, entry, path, source.glide ? { ends: source.glide, s } : undefined)
      return route && edgeGeometryFromSegments(route)
    }
    const route = routeOf(id, entry)
    if (!route) return
    if (!transition) return edgeGeometryFromSegments(route)
    const { record, shown } = transition.source
    const start = (record && routeOf(id, record)) ?? shown
    const s = transition.s
    return edgeGeometryFromSegments({
      from: lerpEndWithNormal(start.from, route.from, s),
      to: lerpEndWithNormal(start.to, route.to, s),
      visible: morphSegments(start.visible, route.visible, s),
      hit: route.hit,
      inside: undefined,
    })
  }

  /** The hop an edge asks for; none while it morphs. */
  function hopOf(id: EdgeId): HopSpec | null {
    const entry = store.getEdge(id)
    return entry && transitions.get(id)?.source.kind !== "morph" ? hopSpecOf(entry.path) : null
  }

  /** The geometry with hops cut where the edge crosses others (the lower id, or a horizontal over a vertical, hops). */
  function withHops(id: EdgeId, geometry: EdgeGeometry, hop: HopSpec): EdgeGeometry {
    const crossings: Crossing[] = []
    const crossed = new Set<EdgeId>()
    for (const otherId of spatialIndex.query(geometry.bounds)) {
      const other = otherId === id ? undefined : baseGeometries.get(otherId)
      if (!other) continue
      const otherHops = hops.has(otherId)
      for (const crossing of crossingsOf(geometry.segments, other.segments)) {
        crossed.add(otherId)
        const direction = crossing.dir
        const otherDirection = crossing.otherDir
        if (
          !otherHops ||
          (direction === "horizontal" && otherDirection === "vertical") ||
          ((direction !== "vertical" || otherDirection !== "horizontal") && id > otherId)
        ) {
          crossings.push(crossing)
        }
      }
    }
    setCrossings(id, crossed)
    const segments = insertHops(geometry.segments, crossings, hop)
    if (segments === geometry.segments) return geometry
    const bounds = segmentsBounds(segments)
    return {
      ...geometry,
      d: segmentsToPathData(segments),
      bounds: bounds ? boundsUnion(geometry.bounds, bounds) : geometry.bounds,
    }
  }

  /** Re-routes the given edges (and, with hops, the edges they cross), publishing what changed. */
  function recompute(ids: Iterable<EdgeId>): void {
    const toRecompute = new Set<EdgeId>()
    const reindexed = new Set<EdgeId>()
    for (const id of ids) {
      toRecompute.add(id)
      const geometry = routeGeometry(id)
      const hop = geometry ? hopOf(id) : null
      if (hop) hops.set(id, hop)
      else {
        hops.delete(id)
        setCrossings(id, null)
      }
      if (geometry) {
        baseGeometries.set(id, geometry)
        if (hops.size > 0 || crossedEdges.size > 0) {
          spatialIndex.insert(id, geometry.bounds)
          reindexed.add(id)
        }
      } else {
        baseGeometries.delete(id)
        spatialIndex.remove(id)
      }
    }
    if (hops.size > 0 || crossedEdges.size > 0) {
      for (const id of [...toRecompute]) {
        for (const otherId of crossedBy.get(id) ?? []) toRecompute.add(otherId)
        const geometry = baseGeometries.get(id)
        if (geometry) {
          for (const otherId of spatialIndex.query(geometry.bounds))
            if (hops.has(otherId)) toRecompute.add(otherId)
        }
      }
    }
    const changed: EdgeId[] = []
    for (const id of toRecompute) {
      const previous = geometries.get(id)
      const base = baseGeometries.get(id)
      const hop = hops.get(id)
      const next = base && hop ? withHops(id, base, hop) : base
      if (next && (reindexed.has(id) || !previous || !rectsEqual(previous.bounds, next.bounds))) {
        spatialIndex.insert(id, next.bounds)
      }
      if (
        (!previous && !next) ||
        (previous && next && previous.d === next.d && previous.hitD === next.hitD)
      )
        continue
      if (next) geometries.set(id, next)
      else geometries.delete(id)
      changed.push(id)
      const edgeListeners = listeners.get(id)
      if (edgeListeners) for (const listener of edgeListeners) listener(next)
    }
    if (changed.length > 0) for (const listener of changeListeners) listener(changed)
  }

  /** Whether a changed end may glide (keep its old point while the route moves): null for no end change, false when it cannot. */
  function glideOf(
    id: EdgeId,
    previous: EdgeEntry,
    next: EdgeEntry,
    running: EdgeTransition | undefined,
    shown: EdgeGeometry,
  ): GlideEnds | null | false {
    const runningGlide = running?.source.kind === "interpolate" ? running.source.glide : null
    const fromChanged = previous.from !== next.from || !!runningGlide?.from
    const toChanged = previous.to !== next.to || !!runningGlide?.to
    if (!fromChanged && !toChanged) return null
    const type = next.path.type
    if (type !== "smoothStep" && type !== "polyline") return false
    const isLoop = (entry: EdgeEntry): boolean => entry.from !== null && entry.from === entry.to
    if (
      isLoop(previous) ||
      isLoop(next) ||
      spreadOf(id, previous) ||
      spreadKeyOf(next) !== undefined
    )
      return false
    if (type === "smoothStep") {
      const from = endGeometryOf(next.from, next.path.fromPoint, settledNodeGeometry)
      const to = endGeometryOf(next.to, next.path.toPoint, settledNodeGeometry)
      if (!from || !to) return false
      const target = resolveEdgeEndPoints(
        next.path,
        from,
        to,
        fixedEndsOf(next),
        markerLengths.get(id),
      )
      if (
        (fromChanged && !pointsSameDirection(shown.from.normal, target.from.normal)) ||
        (toChanged && !pointsSameDirection(shown.to.normal, target.to.normal))
      ) {
        return false
      }
    }
    return { from: fromChanged ? shown.from : undefined, to: toChanged ? shown.to : undefined }
  }

  /** Starts the transition from the previous entry's route to the next's, when the edge has one. */
  function startTransition(id: EdgeId, previous: EdgeEntry, next: EdgeEntry): void {
    const settings = transitionSettings.get(id)
    const shown = geometries.get(id)
    const running = transitions.get(id)
    stopTransition(id)
    if (!settings || !shown) return
    const type = next.path.type
    const nextPoints = type === "polyline" || type === "smoothStep" ? pointsOf(id, true) : null
    const nextFirst = nextPoints?.[0]
    const nextLast = nextPoints?.[nextPoints.length - 1]
    const ends: EndPairs | undefined =
      nextFirst && nextLast && type === "polyline"
        ? { from: [shown.from.point, shown.to.point], to: [nextFirst, nextLast] }
        : undefined
    const glide = glideOf(id, previous, next, running, shown)
    const corners: CornerFallback | null =
      type === "smoothStep"
        ? {
            shown: pathHandlePointsOf(cornersOf(shown.hitSegments)),
            next: spreadKeyOf(next) === undefined ? pathHandlePointsOf(nextPoints) : null,
          }
        : null
    let source: InterpolateSource | MorphSource | null =
      glide === false
        ? null
        : interpolateSourceOf(previous, next, running, { ends, glide, corners })
    if (!source) {
      source = {
        kind: "morph",
        record: running ? null : previous,
        shown: {
          from: shown.from,
          to: shown.to,
          visible: shown.segments,
          hit: shown.hitSegments,
          inside: shown.inside,
        },
      }
    }
    const transition: EdgeTransition = { source, s: 0, running: null }
    transitions.set(id, transition)
    const handle = runTransition(
      settings.transition,
      0,
      1,
      (s: number) => {
        if (transitions.get(id) === transition) {
          transition.s = s
          recompute([id])
        }
      },
      () => {
        if (transitions.get(id) === transition) {
          transitions.delete(id)
          recompute([id])
        }
      },
      env,
      settings.cssTiming,
    )
    if (handle) transition.running = handle
    else if (transitions.get(id) === transition) transitions.delete(id)
  }

  /** Follows an edge's entry across a flush: drops it when gone, lifts a held draft, starts a transition when its route changed. */
  function trackEdge(id: EdgeId): void {
    const next = store.getEdge(id)
    const previous = lastEntries.get(id)
    if (!next) {
      lastEntries.delete(id)
      drafts.delete(id)
      carried.delete(id)
      carryOffsets.delete(id)
      stopTransition(id)
      return
    }
    lastEntries.set(id, next)
    const draft = drafts.get(id)
    if (draft) {
      if (draft.held && previous !== next) drafts.delete(id)
      return
    }
    if (!previous || previous === next) return
    const carry = carryOffsets.get(id)
    carryOffsets.delete(id)
    const fromBounds = carry && previous.from !== null && store.getAbsoluteBounds(previous.from)
    const start: EdgeEntry =
      carry && fromBounds && samePoint(pointSub(fromBounds, carry.at), carry.by)
        ? { ...previous, path: translatePathPoints(previous.path, carry.by) }
        : previous
    if (!(
      start.from === next.from &&
      start.to === next.to &&
      plainValueEqual(pathWithoutHop(start.path), pathWithoutHop(next.path))
    )) {
      startTransition(id, start, next)
    }
  }

  /** Re-keys the spread groups of the given edges; returns every edge of a group that changed. */
  function regroupSpread(ids: EdgeId[]): EdgeId[] {
    const changedKeys = new Set<string>()
    for (const id of ids) {
      const previousKey = spreadKeyOfEdge.get(id)
      const nextKey = spreadKeyOf(store.getEdge(id))
      if (previousKey !== nextKey) {
        if (previousKey !== undefined) {
          const rest = spreadGroups.get(previousKey)?.filter((other) => other !== id) ?? []
          if (rest.length > 0) spreadGroups.set(previousKey, rest)
          else spreadGroups.delete(previousKey)
          spreadKeyOfEdge.delete(id)
          changedKeys.add(previousKey)
        }
        if (nextKey !== undefined) {
          const group = spreadGroups.get(nextKey) ?? []
          group.push(id)
          group.sort()
          spreadGroups.set(nextKey, group)
          spreadKeyOfEdge.set(id, nextKey)
          changedKeys.add(nextKey)
        }
      }
    }
    const members: EdgeId[] = []
    for (const key of changedKeys) members.push(...(spreadGroups.get(key) ?? []))
    return members
  }

  /** The edges at a node, its descendants, and the groups above it. */
  function edgesAround(nodeId: NodeId): Set<EdgeId> {
    const result = new Set<EdgeId>()
    const collect = (id: NodeId, depth: number): void => {
      if (depth > 64) return
      for (const edgeId of store.edgesOf(id)) result.add(edgeId)
      for (const childId of store.childrenOf(id)) collect(childId, depth + 1)
    }
    collect(nodeId, 0)
    let parentId = store.getNode(nodeId)?.parentId
    for (let depth = 0; parentId !== undefined && depth <= 64; depth++) {
      const parent = store.getNode(parentId)
      if (!parent?.group) break
      for (const edgeId of store.edgesOf(parentId)) result.add(edgeId)
      parentId = parent.parentId
    }
    return result
  }

  const unsubscribeStore = store.subscribe((diff) => {
    const touched = [...diff.affectedEdges, ...diff.edges.removed]
    for (const id of touched) trackEdge(id)
    recompute(new Set([...touched, ...regroupSpread(touched)]))
  })
  const unsubscribeMotion = motion.subscribeAll((nodeId: NodeId) => recompute(edgesAround(nodeId)))

  return {
    get: (id) => geometries.get(id),
    markerLengths: (id) => markerLengths.get(id) ?? {},
    setMarkerLengths(id, lengths) {
      const start = lengths?.start ?? 0
      const end = lengths?.end ?? 0
      const previous = markerLengths.get(id)
      if ((previous?.start ?? 0) !== start || (previous?.end ?? 0) !== end) {
        if (start === 0 && end === 0) markerLengths.delete(id)
        else markerLengths.set(id, { start, end })
        recompute([id])
      }
    },
    subscribe(id, listener) {
      let edgeListeners = listeners.get(id)
      if (!edgeListeners) {
        edgeListeners = new Set()
        listeners.set(id, edgeListeners)
      }
      edgeListeners.add(listener)
      return () => {
        edgeListeners.delete(listener)
        if (edgeListeners.size === 0) listeners.delete(id)
      }
    },
    subscribeChanges: (listener) => {
      changeListeners.add(listener)
      return () => {
        changeListeners.delete(listener)
      }
    },
    queryEdges: (rect) => spatialIndex.query(rect),
    nodeGeometry: liveNodeGeometry,
    setDraft(id, path, ends) {
      if (path) drafts.set(id, ends ? { path, held: false, ends } : { path, held: false })
      else if (!drafts.delete(id)) return
      recompute([id])
    },
    draft: (id) => drafts.get(id)?.path ?? null,
    holdDraft(id) {
      const draft = drafts.get(id)
      if (draft) draft.held = true
    },
    shown(id) {
      const entry = store.getEdge(id)
      const draft = drafts.get(id)
      return entry && draft ? { ...withDraftEnds(id, entry), path: draft.path } : entry
    },
    points: pointsOf,
    carries: (id) => carried.has(id),
    setTransition(id, transition, cssTiming) {
      if (transition) transitionSettings.set(id, { transition, cssTiming })
      else transitionSettings.delete(id)
    },
    dispose() {
      unsubscribeStore()
      unsubscribeMotion()
      drafts.clear()
      carried.clear()
      carryOffsets.clear()
      for (const id of [...transitions.keys()]) stopTransition(id)
    },
  }
}

// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import { pointAdd, pointDistance, pointScale, pointSub } from "../motion/path-geometry"
import type { NodeGeometry, Point, Rect, ResolvedEnd } from "../types"
import { SHAPES_INSIDE_BOUNDS, sideAlignedEnd, type ResolvedEdgeEnd } from "./edge-ends"
import { resolveEdgeEnds } from "./edge-route"
import {
  ROUTE_EPSILON,
  axisDirection,
  orthogonalRouteCost,
  pickOrthogonalRoute,
  shrinkRect,
  simplifyRoute,
  smoothStepStub,
  turnCost,
  uniqueCoords,
} from "./orthogonal-route"
import type { CrossFlags, EdgeEndOverrides, EdgePath, MarkerLengths } from "./path-config"

/** A smoothStep path as the engine routes it. */
type SmoothStepPath = Extract<EdgePath, { type: "smoothStep" }>

/** What the orthogonal routers work from: the stubs' lengths, the nodes' boxes and which ends cross. */
interface SmoothStepOptions {
  offset: number
  startPull: number
  endPull: number
  startExtra: number
  endExtra: number
  boxes: Rect[]
  cross: CrossFlags
}

/** A partial route through the given points: where it has got to, its cost so far and its last direction. */
interface LegCandidate {
  dir: Point
  score: number
  route: Point[]
}

// Only the two ResolvedEnds (point + normal) of an edge, side-aligned for smoothStep; used for end transitions
export function resolveEdgeEndPoints(
  path: EdgePath,
  fromNode: NodeGeometry,
  toNode: NodeGeometry,
  overrides: EdgeEndOverrides = {},
  markerLengths: MarkerLengths = {},
): { from: ResolvedEnd; to: ResolvedEnd } {
  const { a: from, b: to } = resolveEdgeEnds(
    path,
    fromNode,
    toNode,
    undefined,
    overrides,
    markerLengths,
  )
  return path.type !== "smoothStep"
    ? { from: from.end, to: to.end }
    : { from: sideAlignedEnd(from).end, to: sideAlignedEnd(to).end }
}

// smoothStep router: ends, pull distances for shapes inside their box, then the orthogonal route through given points or the automatic one (candidate corridors scored by bends, crossings and length)
export function routeSmoothStep(
  path: SmoothStepPath,
  from: ResolvedEdgeEnd,
  to: ResolvedEdgeEnd,
  via: readonly Point[],
  startGap: number,
  endGap: number,
  extra: { start: number; end: number },
  cross: CrossFlags = { start: false, end: false },
): { a: ResolvedEdgeEnd; b: ResolvedEdgeEnd; points: Point[] } {
  const start = sideAlignedEnd(from)
  const end = sideAlignedEnd(to)
  const radius = path.radius ?? 8
  const gaps = startGap + endGap + extra.start + extra.end
  const [startPull, endPull] = via.length > 0 ? [0, 0] : insideBoundsPulls(start, end, gaps)
  const options: SmoothStepOptions = {
    offset: path.offset ?? 16,
    startPull: startGap,
    endPull: endGap,
    startExtra: extra.start + startPull,
    endExtra: extra.end + endPull,
    boxes: [start.node.bounds, end.node.bounds],
    cross,
  }
  const points =
    via.length > 0
      ? routeThroughPoints(start.end, end.end, via, { ...options, radius })
      : routeAutomatic(start.end, end.end, options)
  return { a: start, b: end, points }
}

// How far each end's stub is pulled out to its bounding box (shapes whose border sits inside it); none when the two pulls would meet face to face
function insideBoundsPulls(
  from: ResolvedEdgeEnd,
  to: ResolvedEdgeEnd,
  gaps: number,
): [number, number] {
  const pullOf = ({ node: { bounds, shape }, end: { point, normal } }: ResolvedEdgeEnd): number => {
    if (!SHAPES_INSIDE_BOUNDS.has(shape.kind)) return 0
    const direction = axisDirection(normal)
    const far = { x: bounds.x + bounds.width, y: bounds.y + bounds.height }
    const alongX = direction.x > 0 ? far.x - point.x : point.x - bounds.x
    const alongY = direction.y > 0 ? far.y - point.y : point.y - bounds.y
    return Math.max(0, direction.x ? alongX : alongY)
  }
  const [startPull, endPull] = [pullOf(from), pullOf(to)]
  const [startDirection, endDirection] = [
    axisDirection(from.end.normal),
    axisDirection(to.end.normal),
  ]
  const facing =
    (to.end.point.x - from.end.point.x) * startDirection.x +
    (to.end.point.y - from.end.point.y) * startDirection.y -
    gaps
  return startDirection.x + endDirection.x === 0 &&
    startDirection.y + endDirection.y === 0 &&
    facing > 0 &&
    startPull + endPull > facing
    ? [0, 0]
    : [startPull, endPull]
}

// The smoothStep through its given points: a stub out of each end, then the cheapest orthogonal legs between consecutive points (bends, crossings, length)
function routeThroughPoints(
  from: ResolvedEnd,
  to: ResolvedEnd,
  points: readonly Point[],
  options: SmoothStepOptions & { radius: number },
): Point[] {
  const startDirection = axisDirection(from.normal)
  const endDirection = axisDirection(to.normal)
  const offset = Math.max(0, options.offset)
  const { startExtra = 0, endExtra = 0, startPull, endPull } = options
  const bendCost = Math.max(1, offset)
  const cross = options.cross
  const startStub = smoothStepStub(
    from.point,
    startDirection,
    startPull,
    startExtra,
    offset,
    points[0],
    cross?.start,
  )
  const endStub = smoothStepStub(
    to.point,
    endDirection,
    endPull,
    endExtra,
    offset,
    points.at(-1),
    cross?.end,
  )
  const { line: startLine, end: startOut, back: startBack } = startStub
  const { line: endLine, end: endOut, back: endBack } = endStub
  const span = Math.max(offset, 2 * options.radius)
  const obstacles = options.boxes.map((box) => shrinkRect(box, 0.5))
  const stops: Point[] = [startOut, ...points]
  if (!endBack) stops.push(endOut)
  const firstPoint = points[0]
  let candidates: LegCandidate[] = [
    startBack
      ? {
          dir: pointScale(startDirection, -1),
          score: pointDistance(startOut, firstPoint),
          route: [startLine, startOut, firstPoint],
        }
      : { dir: startDirection, score: 0, route: [startLine, startOut] },
  ]
  for (let index = startBack ? 2 : 1; index < stops.length; index++) {
    const firstBendCost =
      index === 1 && pointDistance(startLine, startOut) - startExtra < ROUTE_EPSILON
        ? 1e12
        : bendCost
    const legStart = stops[index - 1]
    const legEnd = stops[index]
    const requiredDirection =
      index !== stops.length - 1 || endBack ? null : pointScale(endDirection, -1)
    const next = new Map<string, LegCandidate>()
    for (const candidate of candidates) {
      const straight = isStraightLeg(legStart, legEnd, candidate.dir, requiredDirection)
      const legs = straight
        ? [[legEnd]]
        : legCandidates(legStart, legEnd, candidate.dir, span, offset, options.boxes)
      for (const leg of legs) {
        offerCandidate(
          next,
          candidate,
          leg,
          orthogonalRouteCost(
            legStart,
            candidate.dir,
            leg,
            firstBendCost,
            bendCost,
            straight ? [] : obstacles,
          ),
        )
      }
    }
    candidates = [...next.values()]
  }
  const best = finishRoute(candidates, stops.at(-1)!, endOut, pointScale(endDirection, -1), {
    back: endBack,
    bend: bendCost,
    turn: pointDistance(endOut, endLine) - endExtra < ROUTE_EPSILON ? 1e12 : bendCost,
  })
  return simplifyRoute([...(best?.route ?? [startLine, startOut, ...points, endOut]), endLine])
}

// A leg is one straight line: axis-aligned, not back on the direction it starts in, nor against the direction it must end in
function isStraightLeg(
  start: Point,
  end: Point,
  direction: Point,
  requiredDirection: Point | null,
): boolean {
  if (Math.abs(start.x - end.x) >= ROUTE_EPSILON && Math.abs(start.y - end.y) >= ROUTE_EPSILON) {
    return false
  }
  const length = pointDistance(start, end)
  const along = length < ROUTE_EPSILON ? direction : pointScale(pointSub(end, start), 1 / length)
  const forward = (vector: Point) => along.x * vector.x + along.y * vector.y > -0.5
  return forward(direction) && (!requiredDirection || forward(requiredDirection))
}

// The orthogonal legs to try between two points: the one or two L bends, then the U corridors `span` away from either point and `offset` outside each box
function legCandidates(
  start: Point,
  end: Point,
  direction: Point,
  span: number,
  offset: number,
  boxes: readonly Rect[],
): Point[][] {
  const legs: Point[][] = []
  if (Math.abs(start.x - end.x) < ROUTE_EPSILON || Math.abs(start.y - end.y) < ROUTE_EPSILON) {
    legs.push([end])
  } else {
    const horizontalFirst = [{ x: end.x, y: start.y }, end]
    const verticalFirst = [{ x: start.x, y: end.y }, end]
    if (Math.abs(direction.y) > 0.5) legs.push(verticalFirst, horizontalFirst)
    else legs.push(horizontalFirst, verticalFirst)
  }
  const xs = [start.x + span, start.x - span, end.x + span, end.x - span]
  const ys = [start.y + span, start.y - span, end.y + span, end.y - span]
  for (const box of boxes) {
    xs.push(box.x - offset, box.x + box.width + offset)
    ys.push(box.y - offset, box.y + box.height + offset)
  }
  for (const x of uniqueCoords(xs)) legs.push([{ x, y: start.y }, { x, y: end.y }, end])
  for (const y of uniqueCoords(ys)) legs.push([{ x: start.x, y }, { x: end.x, y }, end])
  return legs
}

// Keeps the cheapest candidate per final direction
function offerCandidate(
  next: Map<string, LegCandidate>,
  candidate: LegCandidate,
  leg: readonly Point[],
  cost: { cost: number; dir: Point },
): void {
  const score = candidate.score + cost.cost + (leg.length > 2 ? 0.001 : 0)
  const key = `${cost.dir.x},${cost.dir.y}`
  const known = next.get(key)
  if (!known || score < known.score - ROUTE_EPSILON) {
    next.set(key, { dir: cost.dir, score, route: [...candidate.route, ...leg] })
  }
}

// The cheapest candidate once it turns into the end's stub (or, when the end folds back, runs on to the stub's end)
function finishRoute(
  candidates: readonly LegCandidate[],
  last: Point,
  endOut: Point,
  endDirection: Point,
  { back, bend, turn }: { back: boolean; bend: number; turn: number },
): LegCandidate | null {
  let best: LegCandidate | null = null
  for (const candidate of candidates) {
    const score = back
      ? candidate.score + orthogonalRouteCost(last, candidate.dir, [endOut], bend, bend, []).cost
      : candidate.score + turnCost(candidate.dir, endDirection, turn)
    if (!best || score < best.score - ROUTE_EPSILON) {
      best = { ...candidate, score, route: back ? [...candidate.route, endOut] : candidate.route }
    }
  }
  return best
}

// The automatic smoothStep: stubs out of both ends, then the best of the corridors between them (one bend, two bends, zigzags through the gap between the boxes)
function routeAutomatic(from: ResolvedEnd, to: ResolvedEnd, options: SmoothStepOptions): Point[] {
  const startDirection = axisDirection(from.normal)
  const endDirection = axisDirection(to.normal)
  const start = pointAdd(from.point, pointScale(startDirection, options.startPull))
  const end = pointAdd(to.point, pointScale(endDirection, options.endPull))
  const startExtra = options.startExtra ?? 0
  const endExtra = options.endExtra ?? 0
  const stubLength = stubLengthOf(
    start,
    end,
    startDirection,
    endDirection,
    Math.max(0, options.offset),
    startExtra + endExtra,
  )
  const startOut = pointAdd(start, pointScale(startDirection, stubLength + startExtra))
  const endOut = pointAdd(end, pointScale(endDirection, stubLength + endExtra))
  let left = Math.min(startOut.x, endOut.x)
  let right = Math.max(startOut.x, endOut.x)
  let top = Math.min(startOut.y, endOut.y)
  let bottom = Math.max(startOut.y, endOut.y)
  for (const box of options.boxes) {
    left = Math.min(left, box.x - stubLength)
    right = Math.max(right, box.x + box.width + stubLength)
    top = Math.min(top, box.y - stubLength)
    bottom = Math.max(bottom, box.y + box.height + stubLength)
  }
  const xs = uniqueCoords([(startOut.x + endOut.x) / 2, startOut.x, endOut.x, right, left])
  const ys = uniqueCoords([(startOut.y + endOut.y) / 2, startOut.y, endOut.y, bottom, top])
  const horizontalAt = (y: number): Point[] => [
    { x: startOut.x, y },
    { x: endOut.x, y },
  ]
  const verticalAt = (x: number): Point[] => [
    { x, y: startOut.y },
    { x, y: endOut.y },
  ]
  const corridors = xs.map(verticalAt)
  if (startDirection.y && endDirection.y)
    corridors.unshift(horizontalAt((startOut.y + endOut.y) / 2))
  const zigzagsAt = (x: number, y: number): Point[][] => [
    [
      { x, y: startOut.y },
      { x, y },
      { x: endOut.x, y },
    ],
    [
      { x: startOut.x, y },
      { x, y },
      { x, y: endOut.y },
    ],
  ]
  const sameDirection = startDirection.x === endDirection.x && startDirection.y === endDirection.y
  const zigzags: Point[][] = []
  const [gapX, gapY] = boxGapMiddles(options.boxes)
  if (!startDirection.y !== !endDirection.y) {
    if (gapX !== null) corridors.unshift(verticalAt(gapX))
    if (gapY !== null) corridors.unshift(horizontalAt(gapY))
  } else if (sameDirection && startDirection.x && gapX !== null) {
    zigzags.push(...ys.flatMap((y) => zigzagsAt(gapX, y)))
  } else if (sameDirection && startDirection.y && gapY !== null) {
    zigzags.push(...xs.flatMap((x) => zigzagsAt(x, gapY)))
  }
  corridors.push(...ys.map(horizontalAt))
  const obstacles = options.boxes.map((box) => shrinkRect(box, 0.5))
  let best = pickOrthogonalRoute(
    corridors,
    start,
    startOut,
    endOut,
    end,
    startDirection,
    endDirection,
    stubLength,
    obstacles,
  )
  if (!best || best.crossings > 0) {
    const twoBends = pickOrthogonalRoute(
      xs.flatMap((x) => ys.flatMap((y) => zigzagsAt(x, y))),
      start,
      startOut,
      endOut,
      end,
      startDirection,
      endDirection,
      stubLength,
      obstacles,
    )
    if (twoBends && (!best || twoBends.score < best.score - ROUTE_EPSILON)) best = twoBends
  }
  const zigzag =
    best &&
    pickOrthogonalRoute(
      zigzags,
      start,
      startOut,
      endOut,
      end,
      startDirection,
      endDirection,
      stubLength,
      obstacles,
    )
  if (zigzag && best && Math.abs(zigzag.score - best.score) < ROUTE_EPSILON) best = zigzag
  return (
    best?.route ?? simplifyRoute([start, startOut, { x: startOut.x, y: endOut.y }, endOut, end])
  )
}

// The stubs' length: the offset, shortened to share the distance between ends that face each other
function stubLengthOf(
  start: Point,
  end: Point,
  startDirection: Point,
  endDirection: Point,
  offset: number,
  extras: number,
): number {
  const along = (end.x - start.x) * startDirection.x + (end.y - start.y) * startDirection.y
  return startDirection.x + endDirection.x !== 0 ||
    startDirection.y + endDirection.y !== 0 ||
    along <= 0
    ? offset
    : Math.min(offset, Math.max(0, (along - extras) / 2))
}

// The middle of the gap between the two boxes on each axis, null where they overlap
function boxGapMiddles([first, second]: readonly Rect[]): [number | null, number | null] {
  const middle = (position: "x" | "y", size: "width" | "height"): number | null => {
    if (!first || !second) return null
    const nearEdge = Math.min(first[position] + first[size], second[position] + second[size])
    const farEdge = Math.max(first[position], second[position])
    return nearEdge < farEdge ? (nearEdge + farEdge) / 2 : null
  }
  return [middle("x", "width"), middle("y", "height")]
}

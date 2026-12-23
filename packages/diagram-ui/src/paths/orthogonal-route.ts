// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import {
  pointAdd,
  pointDistance,
  pointDot,
  pointNormalize,
  pointScale,
  pointSub,
} from "../motion/path-geometry"
import type { Point, Rect } from "../types"

/** The stub out of a smoothStep end: where its straight line ends, where the route goes on from, and whether the first point lies behind the end. */
export interface SmoothStepStub {
  line: Point
  end: Point
  back: boolean
}

/** A route candidate with its score and the direction it ends in. */
export interface RouteCandidate {
  route: Point[]
  score: number
  crossings: number
}

// 1e-6
export const ROUTE_EPSILON = 1e-6

// Snaps a vector to the nearest axis unit vector
export function axisDirection(vector: Point): Point {
  return Math.abs(vector.x) >= Math.abs(vector.y)
    ? { x: vector.x < 0 ? -1 : 1, y: 0 }
    : { x: 0, y: vector.y < 0 ? -1 : 1 }
}

// The stub out of an end for a smoothStep with points: { line, end, back } (back when the first point is behind the end)
export function smoothStepStub(
  point: Point,
  normal: Point,
  pull: number,
  extra: number,
  offset: number,
  firstPoint: Point | undefined,
  cross = false,
): SmoothStepStub {
  const line = pointAdd(point, pointScale(normal, pull))
  const back = cross && pointBehindStub(line, normal, extra, firstPoint)
  if (
    back &&
    firstPoint &&
    pointDot(pointSub(firstPoint, point), normal) < -(pull + extra) - ROUTE_EPSILON
  ) {
    const behind = pointAdd(point, pointScale(normal, -pull))
    return { line: behind, end: behind, back }
  }
  const end = back
    ? pointAdd(line, pointScale(normal, extra + Math.max(1, offset)))
    : stubEndToward(pointAdd(line, pointScale(normal, extra)), normal, offset, firstPoint)
  return { line, end, back }
}

// The first given point lies on the stub's axis, no further out than its extra length
function pointBehindStub(
  line: Point,
  normal: Point,
  extra: number,
  firstPoint: Point | undefined,
): boolean {
  if (!firstPoint) return false
  const offset = pointSub(firstPoint, line)
  return (
    Math.abs(offset.x * normal.y - offset.y * normal.x) < ROUTE_EPSILON &&
    offset.x * normal.x + offset.y * normal.y < extra + ROUTE_EPSILON
  )
}

// Where the stub ends: at the first given point when it sits on the stub's axis within the offset, else the offset out
function stubEndToward(
  start: Point,
  normal: Point,
  offset: number,
  firstPoint: Point | undefined,
): Point {
  if (firstPoint) {
    const delta = pointSub(firstPoint, start)
    const along = delta.x * normal.x + delta.y * normal.y
    if (
      Math.abs(delta.x * normal.y - delta.y * normal.x) < ROUTE_EPSILON &&
      along > ROUTE_EPSILON &&
      along < offset
    ) {
      return { x: firstPoint.x, y: firstPoint.y }
    }
  }
  return pointAdd(start, pointScale(normal, offset))
}

// Cost of a leg of a route: turns, length and 1e9 per box crossed; returns the final direction
export function orthogonalRouteCost(
  start: Point,
  startDirection: Point,
  points: readonly Point[],
  firstBendCost: number,
  bendCost: number,
  boxes: readonly Rect[],
): { cost: number; dir: Point } {
  let cost = 0
  let previous = start
  let direction = startDirection
  for (const point of points) {
    const length = pointDistance(previous, point)
    if (length < ROUTE_EPSILON) continue
    const next = pointScale(pointSub(point, previous), 1 / length)
    cost += turnCost(direction, next, previous === start ? firstBendCost : bendCost) + length
    for (const box of boxes) {
      if (lineCrossesRect(previous, point, box)) cost += 1e9
    }
    direction = next
    previous = point
  }
  return { cost, dir: direction }
}

// 0 straight on, bend cost for a turn, 1e15 for a reversal
export function turnCost(from: Point, to: Point, bendCost: number): number {
  const dot = from.x * to.x + from.y * to.y
  if (dot < -0.5) return 1e15
  return dot < 1 - ROUTE_EPSILON ? bendCost : 0
}

// Best candidate corridor for an automatic smoothStep: valid (axis-aligned, no reversals, stubs long enough), least crossings, bends, length
export function pickOrthogonalRoute(
  candidates: readonly (readonly Point[])[],
  start: Point,
  stubStart: Point,
  stubEnd: Point,
  end: Point,
  startDirection: Point,
  endDirection: Point,
  minStub: number,
  boxes: readonly Rect[],
): RouteCandidate | null {
  let best: RouteCandidate | null = null
  for (const corridor of candidates) {
    const route = simplifyRoute([start, stubStart, ...corridor, stubEnd, end])
    if (!routeIsValid(route, startDirection, endDirection, minStub)) continue
    const crossings = countCrossings([stubStart, ...corridor, stubEnd], boxes)
    const score = 1e9 * crossings + (route.length - 2) * Math.max(1, minStub) + routeLength(route)
    if (!best || score < best.score - ROUTE_EPSILON) best = { route, score, crossings }
  }
  return best
}

// A route is axis-aligned, never reverses, leaves and arrives in the given directions, and its stubs are at least minStub long
function routeIsValid(
  route: readonly Point[],
  startDirection: Point,
  endDirection: Point,
  minStub: number,
): boolean {
  if (route.length < 2) return false
  for (let index = 1; index < route.length; index++) {
    const previous = route[index - 1]
    const point = route[index]
    if (
      Math.abs(previous.x - point.x) > ROUTE_EPSILON &&
      Math.abs(previous.y - point.y) > ROUTE_EPSILON
    ) {
      return false
    }
    if (index >= 2) {
      const before = pointNormalize(pointSub(previous, route[index - 2]))
      const after = pointNormalize(pointSub(point, previous))
      if (before && after && before.x * after.x + before.y * after.y < -0.5) return false
    }
  }
  const firstLeg = pointSub(route[1], route[0])
  const lastLeg = pointSub(route[route.length - 1], route[route.length - 2])
  return (
    !!sameDirection(firstLeg, startDirection) &&
    !!sameDirection(lastLeg, pointScale(endDirection, -1)) &&
    Math.hypot(firstLeg.x, firstLeg.y) >= minStub - ROUTE_EPSILON &&
    Math.hypot(lastLeg.x, lastLeg.y) >= minStub - ROUTE_EPSILON
  )
}

// How many of the route's lines cross a box
function countCrossings(route: readonly Point[], boxes: readonly Rect[]): number {
  let crossings = 0
  for (let index = 1; index < route.length; index++) {
    for (const box of boxes) {
      if (lineCrossesRect(route[index - 1], route[index], box)) crossings++
    }
  }
  return crossings
}

// The length of a polyline
function routeLength(route: readonly Point[]): number {
  let length = 0
  for (let index = 1; index < route.length; index++) {
    length += pointDistance(route[index - 1], route[index])
  }
  return length
}

// Numbers without near-duplicates
export function uniqueCoords(values: readonly number[]): number[] {
  const unique: number[] = []
  for (const value of values) {
    if (!unique.some((known) => Math.abs(known - value) < ROUTE_EPSILON)) unique.push(value)
  }
  return unique
}

// Rect inset by a margin on every side
export function shrinkRect(rect: Rect, margin: number): Rect {
  return {
    x: rect.x + margin,
    y: rect.y + margin,
    width: Math.max(0, rect.width - 2 * margin),
    height: Math.max(0, rect.height - 2 * margin),
  }
}

// Drops repeated and collinear points of a route
export function simplifyRoute(points: readonly Point[]): Point[] {
  const route: Point[] = []
  for (const point of points) {
    const last = route[route.length - 1]
    if (last && pointDistance(last, point) < ROUTE_EPSILON) continue
    const beforeLast = route[route.length - 2]
    if (last && beforeLast && sameDirection(pointSub(last, beforeLast), pointSub(point, last))) {
      route[route.length - 1] = point
    } else {
      route.push(point)
    }
  }
  return route
}

// Two vectors point the same way
function sameDirection(a: Point, b: Point): boolean {
  const unitA = pointNormalize(a)
  const unitB = pointNormalize(b)
  return (
    !!unitA &&
    !!unitB &&
    Math.abs(unitA.x - unitB.x) < ROUTE_EPSILON &&
    Math.abs(unitA.y - unitB.y) < ROUTE_EPSILON
  )
}

// An axis-aligned line's bounding box overlaps a rect
function lineCrossesRect(a: Point, b: Point, rect: Rect): boolean {
  const left = Math.min(a.x, b.x)
  const right = Math.max(a.x, b.x)
  const top = Math.min(a.y, b.y)
  const bottom = Math.max(a.y, b.y)
  return (
    right > rect.x && left < rect.x + rect.width && bottom > rect.y && top < rect.y + rect.height
  )
}

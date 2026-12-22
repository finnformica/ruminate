// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { useContext, type ComponentPropsWithoutRef, type ReactNode } from "react"
import {
  insertPoint,
  midpoint,
  movePathPoint,
  moveSegment,
  removePathPoint,
  removeSegment,
} from "../paths/path-points"
import type {
  EdgeRoute,
  PathConfig,
  PathHandleMove,
  PathHandlePosition,
  PathHandleRemove,
  Point,
  RouteSegment,
} from "../types"
import {
  EdgePathHandle,
  EdgePathHandlesContext,
  type EdgePathHandleProps,
} from "./edge-path-handle"
import { EdgePathHandles } from "./edge-path-handles"

/**
 * A handle at the middle of a segment that drags it across itself (`moveSegment`) and removes the
 * points on it (`removeSegment`), with `data-kind="segment"` and `data-axis`. Any default can be
 * replaced by its prop.
 */
export interface PathSegmentHandleProps extends Omit<EdgePathHandleProps, "position"> {
  segment: RouteSegment
  /** @default the segment's middle */
  position?: PathHandlePosition
}

/**
 * A handle on one of the path's `points` that moves it and removes it, with `data-kind="point"`.
 * Any default can be replaced by its prop.
 */
export interface PathPointHandleProps extends Omit<EdgePathHandleProps, "position"> {
  /** One of the edge's `path.points`. */
  point: Point
  /** @default the point */
  position?: PathHandlePosition
}

/**
 * A handle at the middle of a segment that adds a point there as it's dragged (`insertPoint`), with
 * `data-kind="insert"`.  Any default can be replaced by its prop.
 */
export interface PathInsertHandleProps extends Omit<EdgePathHandleProps, "position"> {
  segment: RouteSegment
  /** @default the segment's middle */
  position?: PathHandlePosition
}

/** `Diagram.EdgePathHandles` with a `Diagram.PathSegmentHandle` on each segment of a `smoothStep` edge. */
export interface SmoothStepHandlesProps extends Omit<ComponentPropsWithoutRef<"div">, "children"> {
  /** No handle on segments shorter than this, in px. @default 0 */
  minLength?: number
}

/**
 * `Diagram.EdgePathHandles` with a `Diagram.PathPointHandle` on each point of a `polyline` edge and
 * a `Diagram.PathInsertHandle` on each line.
 */
export interface PolylineHandlesProps extends Omit<ComponentPropsWithoutRef<"div">, "children"> {
  /** Handles that add a point. @default true */
  insert?: boolean
}

/**
 * The ready-made handles for its edge's path type: `Diagram.SmoothStepHandles`,
 * `Diagram.PolylineHandles` or, for a custom path with `points`, `Diagram.CustomPathHandles`;
 * nothing for the others.
 */
export interface PathHandlesProps extends SmoothStepHandlesProps, PolylineHandlesProps {}

// Ready-made segment handle: EdgePathHandle at the segment's midpoint with moveSegment/removeSegment defaults, data-kind=segment, data-axis
export const PathSegmentHandle = function PathSegmentHandle({
  segment,
  position,
  onMove,
  onRemove,
  ...rest
}: PathSegmentHandleProps) {
  return (
    <EdgePathHandle
      {...rest}
      data-kind="segment"
      data-axis={segment.axis}
      position={position ?? midpoint(segment.start, segment.end)}
      onMove={onMove ?? ((drag: PathHandleMove) => moveSegment(drag, segment))}
      onRemove={onRemove ?? ((remove: PathHandleRemove) => removeSegment(remove, segment))}
    />
  )
}
PathSegmentHandle.displayName = "Diagram.PathSegmentHandle"

// Exact x/y equality of two points
const pointsEqual = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y

// The `points` of a polyline/smoothStep/custom path, else []
const pathPointsOrEmpty = (path: PathConfig): readonly Point[] =>
  (path.type === "polyline" || path.type === "smoothStep" || path.type === "custom"
    ? path.points
    : undefined) ?? []

// Ready-made point handle: follows its point in the drawn path (by equality, else by index), movePathPoint/removePathPoint defaults, data-kind=point
const PathPointHandle = function PathPointHandle({
  point,
  position,
  onMove,
  onRemove,
  ...rest
}: PathPointHandleProps) {
  // TODO(port): the route read here is the settled one (`EdgePathHandlesView.route`), not the draft; the bundle reads the same
  const settledPath = useContext(EdgePathHandlesContext)?.route()?.path
  const pointIndex = settledPath
    ? pathPointsOrEmpty(settledPath).findIndex((candidate) => pointsEqual(candidate, point))
    : -1
  const target: Point = { x: point.x, y: point.y }
  return (
    <EdgePathHandle
      {...rest}
      data-kind="point"
      position={
        position ??
        (({ path }: { path: PathConfig }) => {
          const points = pathPointsOrEmpty(path)
          return (
            points.find((candidate) => pointsEqual(candidate, target)) ?? points[pointIndex] ?? null
          )
        })
      }
      onMove={onMove ?? ((drag: PathHandleMove) => movePathPoint(drag, point))}
      onRemove={onRemove ?? ((remove: PathHandleRemove) => removePathPoint(remove, point))}
    />
  )
}
PathPointHandle.displayName = "Diagram.PathPointHandle"

// Ready-made insert handle at a segment's midpoint with insertPoint as default onMove, data-kind=insert
const PathInsertHandle = function PathInsertHandle({
  segment,
  position,
  onMove,
  ...rest
}: PathInsertHandleProps) {
  return (
    <EdgePathHandle
      {...rest}
      data-kind="insert"
      position={position ?? midpoint(segment.start, segment.end)}
      onMove={onMove ?? ((drag: PathHandleMove) => insertPoint(drag, segment))}
    />
  )
}
PathInsertHandle.displayName = "Diagram.PathInsertHandle"

// A segment handle on each smoothStep segment at least minLength long
function smoothStepHandles({ segments }: EdgeRoute, minLength: number): ReactNode {
  return segments
    .filter((segment) => segment.length >= minLength)
    .map((segment) => <PathSegmentHandle key={segment.key} segment={segment} />)
}

// A point handle on each polyline point, with an insert handle on each line between them when `insert`
function polylineHandles({ path, segments }: EdgeRoute, insert: boolean): ReactNode {
  const points = pathPointsOrEmpty(path)
  const handles: ReactNode[] = []
  for (let index = 0; index <= points.length; index++) {
    const segment = segments.find((candidate) => candidate.key === String(index))
    if (insert && segment) {
      handles.push(<PathInsertHandle key={`insert-${segment.key}`} segment={segment} />)
    }
    const point = points[index]
    if (point) handles.push(<PathPointHandle key={`point-${index}`} point={point} />)
  }
  return handles
}

// A point handle on each of a custom path's points
function customPathHandles({ path }: EdgeRoute): ReactNode {
  return pathPointsOrEmpty(path).map((point, index) => (
    <PathPointHandle key={`point-${index}`} point={point} />
  ))
}

// Picks the handle set by path type: smoothStep -> segment handles at least minLength long; polyline -> point handles with insert handles unless insert={false}; custom -> point handles
export const PathHandles = function PathHandles({
  minLength = 0,
  insert = true,
  ...rest
}: PathHandlesProps) {
  return (
    <EdgePathHandles {...rest}>
      {(route: EdgeRoute) =>
        route.path.type === "smoothStep"
          ? smoothStepHandles(route, minLength)
          : route.path.type === "polyline"
            ? polylineHandles(route, insert)
            : route.path.type === "custom"
              ? customPathHandles(route)
              : null
      }
    </EdgePathHandles>
  )
}

// CSS length for a port anchor: `${fraction*100}%`, or calc(% +/- offsetpx) when an offset is given
export function anchorOffsetCss(fraction: number, offset?: number): string {
  const percent = `${100 * fraction}%`
  return offset ? `calc(${percent} ${offset < 0 ? "-" : "+"} ${Math.abs(offset)}px)` : percent
}
PathHandles.displayName = "Diagram.PathHandles"
// TODO(port): the bundle had a stray `new WeakSet()` after this displayName statement, with no binding (a tree-shaken leftover); dropped.

// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import type {
  NodeGeometry,
  PathConfig,
  PathParams,
  PathType,
  Point,
  ResolvedAnchor,
  ResolvedEnd,
} from "../types"

/**
 * The end keys the edge merges into its path for routing (edgeEndProps writes them;
 * pathWithoutEnds strips them before any public callback sees the path).
 */
export interface EdgePathEnds {
  fromPoint?: Point
  toPoint?: Point
  fromAnchor?: ResolvedAnchor
  toAnchor?: ResolvedAnchor
  fromGap?: number
  toGap?: number
}

/** The edge's path as the engine routes it: the normalised PathConfig with the end keys merged in. */
export type EdgePath = PathConfig & EdgePathEnds

/** The `path` prop as given: a type name, or a config (with or without the end keys). */
export type PathConfigInput = PathType | PathConfig | EdgePath

/** Reports a path option that was dropped: its key (`params.<name>` for a param) and value. */
export type InvalidPathOption = (key: string, value: unknown) => void

/** The lengths of the edge's end markers, which the route leaves room for. */
export interface MarkerLengths {
  start?: number
  end?: number
}

/**
 * How an edge's ends are to be resolved. `from`/`to`: the end is fixed (a port, or no node) and
 * is never cut at the shape's border; `fromEnd`/`toEnd`: a ResolvedEnd to use as is (an end
 * transition in flight).
 */
export interface EdgeEndOverrides {
  from?: boolean
  to?: boolean
  fromEnd?: ResolvedEnd
  toEnd?: ResolvedEnd
}

/** An edge's place among the parallel edges it is spread with: its signed slot and half their count. */
export interface SpreadSlot {
  index: number
  half: number
}

/** Which ends of a smoothStep run across their node to the far side. */
export interface CrossFlags {
  start: boolean
  end: boolean
}

// Path options that must be finite numbers: radius, offset, curvature
const FINITE_PATH_OPTIONS = new Set(["radius", "offset", "curvature"])

// { x, y } copy of a point
export function clonePoint(point: Point): Point {
  return { x: point.x, y: point.y }
}

// NodeGeometry for a free end (a point, not a node): id '', zero-size rect bounds
export function freeEndGeometry(point: Point): NodeGeometry {
  return {
    id: "",
    bounds: { x: point.x, y: point.y, width: 0, height: 0 },
    shape: { kind: "rect" },
  }
}

// A NodeGeometry stands for a free end (id === '')
export function isFreeEndGeometry(node: NodeGeometry): boolean {
  return node.id === ""
}

// PathConfig prop (string or object) to a normalised object: drops undefined keys, non-finite radius/offset/curvature and invalid params (reporting each through onInvalid), copies points and hop
export function normalizePathConfig(
  path: PathConfigInput,
  onInvalid?: InvalidPathOption,
): EdgePath {
  if (typeof path === "string") return { type: path }
  const normalized: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(path)) {
    if (value === undefined) continue
    if (FINITE_PATH_OPTIONS.has(key) && typeof value === "number" && !Number.isFinite(value)) {
      onInvalid?.(key, value)
      continue
    }
    if (key === "points") {
      normalized[key] = (value as readonly Point[]).map(clonePoint)
    } else if (key === "params") {
      const params = normalizePathParams(value, onInvalid)
      if (params) normalized[key] = params
    } else if (key === "hop" && typeof value === "object") {
      const hop: Record<string, unknown> = {}
      for (const [hopKey, hopValue] of Object.entries(value)) {
        if (hopValue !== undefined) hop[hopKey] = hopValue
      }
      normalized[key] = hop
    } else {
      normalized[key] = value
    }
  }
  // Built key by key, so the record is cast to the path it holds.
  return normalized as unknown as EdgePath
}

// The `params` of a path with its undefined and invalid (non-string, non-boolean, non-finite) entries dropped, each reported; undefined when nothing is left or it is not an object
function normalizePathParams(
  value: unknown,
  onInvalid: InvalidPathOption | undefined,
): PathParams | undefined {
  if (typeof value !== "object" || value === null) {
    onInvalid?.("params", value)
    return undefined
  }
  const params: Record<string, number | string | boolean> = {}
  let any = false
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue
    if (!(
      typeof entry === "string" ||
      typeof entry === "boolean" ||
      (typeof entry === "number" && Number.isFinite(entry))
    )) {
      onInvalid?.(`params.${key}`, entry)
      continue
    }
    params[key] = entry
    any = true
  }
  return any ? params : undefined
}

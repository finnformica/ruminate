// Ported from diagram-ui's docs-site bundle (module 19156). See README.md.
import type { Point, Segment } from "../types"

/** A straight run of a path: the segment's index and its two ends. */
export interface LineSegment {
  index: number
  a: Point
  b: Point
}

// Deep equality by value for plain objects/arrays (path, shape and transition descriptions compare by value)
export function plainValueEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) {
    return false
  }
  if (Array.isArray(left)) {
    return (
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => plainValueEqual(item, right[index]))
    )
  }
  if (Array.isArray(right) || !isPlainObject(left) || !isPlainObject(right)) return false
  const leftRecord = left as Record<string, unknown>
  const rightRecord = right as Record<string, unknown>
  const keys = Object.keys(leftRecord)
  return (
    keys.length === Object.keys(rightRecord).length &&
    keys.every(
      (key) =>
        Object.hasOwn(rightRecord, key) && plainValueEqual(leftRecord[key], rightRecord[key]),
    )
  )
}

// Prototype is Object.prototype or null
function isPlainObject(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

// Path config without its hop option (hops are purely visual, so they don't count as a route change)
export function pathWithoutHop<Config extends object>(config: Config): Omit<Config, "hop"> {
  if (!("hop" in config)) return config
  const { hop, ...rest } = config as Config & { hop?: unknown }
  return rest
}

// The straight (L) segments of a path as { index, a, b } pairs, for line hops
export function lineSegmentsOf(segments: readonly Segment[]): LineSegment[] {
  const lines: LineSegment[] = []
  let previous: Point | null = null
  segments.forEach((segment, index) => {
    if (segment.type === "L" && previous) {
      lines.push({ index, a: previous, b: { x: segment.x, y: segment.y } })
    }
    previous = { x: segment.x, y: segment.y }
  })
  return lines
}

// 'horizontal' | 'vertical' | 'other' for a line segment pair
export function lineOrientation(line: LineSegment): "horizontal" | "vertical" | "other" {
  if (Math.abs(line.a.y - line.b.y) < 1e-6) return "horizontal"
  if (Math.abs(line.a.x - line.b.x) < 1e-6) return "vertical"
  return "other"
}

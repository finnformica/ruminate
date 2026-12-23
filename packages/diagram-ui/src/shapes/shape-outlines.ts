// Ported from diagram-ui's docs-site bundle (module 40663). See README.md.
import type { Point } from "../types"
import { SHAPE_OUTLINES, outlineSegmentsCache } from "./shape-primitives"

/** The shape kinds drawn from an outline point list (SHAPE_OUTLINES) rather than a formula. */
export type OutlineShapeKind = "triangle" | "star" | "cylinder" | "heart"

/** One straight piece of a flattened outline, in unit coordinates (0–1 across the node's box). */
export interface OutlineSegment {
  a: Point
  b: Point
}

// outlineSegmentsOf(kind): the shape's outline as closed line segments [{ a, b }] in unit coordinates, each cubic flattened into 24 pieces, zero-length segments dropped; cached
export function outlineSegmentsOf(kind: OutlineShapeKind): OutlineSegment[] {
  const cached = outlineSegmentsCache.get(kind)
  if (cached) return cached
  const points: Point[] = []
  for (const entry of SHAPE_OUTLINES[kind]) {
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0, x = 0, y = 0] = entry.map((value) => value / 100)
    const previous = points.at(-1)
    if (entry.length === 2 || !previous) {
      points.push({ x: x1, y: y1 })
      continue
    }
    // A cubic from the previous point through (x1, y1), (x2, y2) to (x, y), in 24 pieces.
    for (let step = 1; step <= 24; step++) {
      const t = step / 24
      const s = 1 - t
      const [w0, w1, w2, w3] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
      points.push({
        x: w0 * previous.x + w1 * x1 + w2 * x2 + w3 * x,
        y: w0 * previous.y + w1 * y1 + w2 * y2 + w3 * y,
      })
    }
  }
  const segments = points
    .map((point, index) => ({ a: point, b: points[(index + 1) % points.length] ?? point }))
    .filter(({ a, b }) => a.x !== b.x || a.y !== b.y)
  outlineSegmentsCache.set(kind, segments)
  return segments
}

// Ported from diagram-ui's docs-site bundle (module 41715, `diagram-ui/shapes`). See README.md.
import type { CustomShape, ShapeSpec } from "../types"

/** The default: the bounding box. */
export function rect(): ShapeSpec {
  return { kind: "rect" }
}

/** A rectangle with a corner radius, in diagram units. */
export function roundedRect(radius: number): ShapeSpec {
  return { kind: "roundedRect", radius }
}

/** Circles and ellipses. */
export function ellipse(): ShapeSpec {
  return { kind: "ellipse" }
}

/** Decision nodes. */
export function diamond(): ShapeSpec {
  return { kind: "diamond" }
}

/** Ends as round as they can be, like a very large border radius. */
export function pill(): ShapeSpec {
  return { kind: "pill" }
}

/** Pointing up. */
export function triangle(): ShapeSpec {
  return { kind: "triangle" }
}

/** Five points. */
export function star(): ShapeSpec {
  return { kind: "star" }
}

/** Databases and queues. */
export function cylinder(): ShapeSpec {
  return { kind: "cylinder" }
}

export function heart(): ShapeSpec {
  return { kind: "heart" }
}

/** An outline of your own. */
export function defineShape(shape: CustomShape): ShapeSpec {
  return { kind: "custom", shape }
}

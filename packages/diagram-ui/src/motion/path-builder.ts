// Ported from diagram-ui's docs-site bundle (module 19156). See README.md.
import { appendRoundedPolyline } from "./path-geometry"
import { numberOrDefault } from "../util/number-guards"
import type { PathBuilder as PathBuilderApi, Point, Rect, ResolvedAnchor, Segment } from "../types"

// Class behind pathBuilder(): moveTo, lineTo, quadTo, curveTo, arcTo, lineThrough(points, { radius }), build()
class PathBuilder implements PathBuilderApi {
  segments: Segment[]
  current: Point

  constructor(start: Point) {
    this.current = { x: start.x, y: start.y }
    this.segments = [{ type: "M", x: start.x, y: start.y }]
  }

  moveTo(point: Point): this {
    return this.push({ type: "M", x: point.x, y: point.y })
  }

  lineTo(point: Point): this {
    return this.push({ type: "L", x: point.x, y: point.y })
  }

  quadTo(control: Point, point: Point): this {
    return this.push({ type: "Q", x1: control.x, y1: control.y, x: point.x, y: point.y })
  }

  curveTo(control1: Point, control2: Point, point: Point): this {
    return this.push({
      type: "C",
      x1: control1.x,
      y1: control1.y,
      x2: control2.x,
      y2: control2.y,
      x: point.x,
      y: point.y,
    })
  }

  arcTo(
    point: Point,
    options: { rx: number; ry?: number; rotation?: number; largeArc?: boolean; sweep?: boolean },
  ): this {
    return this.push({
      type: "A",
      rx: options.rx,
      ry: options.ry ?? options.rx,
      rotation: options.rotation ?? 0,
      largeArc: options.largeArc ?? false,
      sweep: options.sweep ?? false,
      x: point.x,
      y: point.y,
    })
  }

  lineThrough(points: readonly Point[], options?: { radius?: number }): this {
    const last = points[points.length - 1]
    if (!last) return this
    const radius = numberOrDefault(options?.radius, "finite", 0, "")
    appendRoundedPolyline(this.segments, this.current, points, radius)
    this.current = { x: last.x, y: last.y }
    return this
  }

  build(): Segment[] {
    return this.segments.map((segment) => ({ ...segment }))
  }

  push(segment: Segment): this {
    this.segments.push(segment)
    this.current = { x: segment.x, y: segment.y }
    return this
  }
}

// Centre of a NodeGeometry's bounds
export function nodeCenter(node: { bounds: Rect }): Point {
  const bounds = node.bounds
  return {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  }
}

// Absolute point of a (resolved numeric) anchor on a NodeGeometry, with offsetX/offsetY
export function anchorPoint(node: { bounds: Rect }, anchor: ResolvedAnchor): Point {
  const bounds = node.bounds
  return {
    x: bounds.x + anchor.x * bounds.width + (anchor.offsetX ?? 0),
    y: bounds.y + anchor.y * bounds.height + (anchor.offsetY ?? 0),
  }
}

// Public pathBuilder(start): new PathBuilder (diagram-ui/paths)
export function pathBuilder(start: Point): PathBuilderApi {
  return new PathBuilder(start)
}

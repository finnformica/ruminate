// Ported from diagram-ui's docs-site bundle (module 41078, diagram-ui/modifiers). See README.md.
import { resolveAnchor } from "../geometry/anchor"
import { shapeGeometryOf } from "../shapes/shape-geometry"
import type {
  Anchor,
  ConnectContext,
  ConnectEnd,
  ConnectModifier,
  NodeId,
  Point,
  Rect,
  ResolvedAnchor,
} from "../types"
import { isNumberKind } from "../util/number-guards"

/** A node end: the one kind the connect modifiers move. */
type NodeEnd = Extract<ConnectEnd, { kind: "node" }>

// A fraction kept within the node's box.
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))

// The target node's bounds, when it has a size.
function targetBoundsOf(context: ConnectContext, id: NodeId): Rect | undefined {
  const bounds = context.query.bounds(id)
  return bounds && bounds.width > 0 && bounds.height > 0 ? bounds : undefined
}

// Where the end is on the node, as fractions of its box: its anchor, else the pointer; undefined by keyboard.
function endAnchorOf(end: NodeEnd, context: ConnectContext, bounds: Rect): Point | undefined {
  if (end.anchor) return end.anchor
  const pointer = context.pointer
  if (pointer)
    return {
      x: clamp01((pointer.x - bounds.x) / bounds.width),
      y: clamp01((pointer.y - bounds.y) / bounds.height),
    }
}

/**
 * Moves a node end to the nearest of `points`, anchors on the node's box. With `threshold`, a
 * distance in screen pixels, only when the nearest point is that close (always by keyboard).
 * (export F)
 */
export function snapToPoints(points: Anchor[], options?: { threshold?: number }): ConnectModifier {
  const resolved: ResolvedAnchor[] = points.map(resolveAnchor)
  const rawThreshold = options?.threshold
  const threshold =
    rawThreshold === undefined || rawThreshold === Infinity
      ? Infinity
      : isNumberKind(rawThreshold, "nonNegative")
        ? rawThreshold
        : Infinity
  return (end, context) => {
    let nearest: Point | undefined
    if (end.kind !== "node" || resolved.length === 0) return end
    const bounds = targetBoundsOf(context, end.target)
    const anchor = bounds && endAnchorOf(end, context, bounds)
    if (!bounds || !anchor) return end
    let nearestDistance = Infinity
    for (const point of resolved) {
      const x = point.x + (point.offsetX ?? 0) / bounds.width
      const y = point.y + (point.offsetY ?? 0) / bounds.height
      const distance = Math.hypot((x - anchor.x) * bounds.width, (y - anchor.y) * bounds.height)
      if (distance < nearestDistance) {
        nearestDistance = distance
        nearest = { x, y }
      }
    }
    if (!nearest) return end
    const pointer = context.pointer
    if (
      pointer &&
      threshold !== Infinity &&
      (end.anchor
        ? nearestDistance
        : Math.hypot(
            bounds.x + nearest.x * bounds.width - pointer.x,
            bounds.y + nearest.y * bounds.height - pointer.y,
          )) >
        threshold / context.zoom
    )
      return end
    return { ...end, anchor: nearest }
  }
}

/**
 * Moves a node end to its node's outline: the nearest side of a `rect` or `roundedRect` (onto the
 * curve near a rounded corner), and on any other shape where the line from the centre through the
 * end crosses it. An end already on the outline stays. (export l)
 */
export function toOutline(): ConnectModifier {
  return (end, context) => {
    if (end.kind !== "node") return end
    const bounds = targetBoundsOf(context, end.target)
    const anchor = bounds && endAnchorOf(end, context, bounds)
    if (!bounds || !anchor) return end
    // The anchor pushed onto the nearest side: top, right, bottom or left.
    const sideDistances = [
      anchor.y * bounds.height,
      (1 - anchor.x) * bounds.width,
      (1 - anchor.y) * bounds.height,
      anchor.x * bounds.width,
    ]
    const nearestSide = sideDistances.indexOf(Math.min(...sideDistances))
    const onSide: Point = { x: clamp01(anchor.x), y: clamp01(anchor.y) }
    if (nearestSide === 0) onSide.y = 0
    else if (nearestSide === 1) onSide.x = 1
    else if (nearestSide === 2) onSide.y = 1
    else onSide.x = 0
    const shape = context.query.shape(end.target)
    if (shape.kind === "rect") return { ...end, anchor: onSide }
    const geometry = shapeGeometryOf(shape)
    const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
    const toDiagram = (fraction: Point): Point => ({
      x: bounds.x + fraction.x * bounds.width,
      y: bounds.y + fraction.y * bounds.height,
    })
    const anchorPoint = toDiagram(anchor)
    const throughAnchor = geometry.intersect(bounds, center, anchorPoint)
    if (
      throughAnchor &&
      Math.hypot(throughAnchor.x - anchorPoint.x, throughAnchor.y - anchorPoint.y) <= 0.5
    )
      return end.anchor ? end : { ...end, anchor }
    const onOutline =
      shape.kind !== "roundedRect" && throughAnchor
        ? throughAnchor
        : geometry.intersect(bounds, center, toDiagram(onSide))
    return onOutline
      ? {
          ...end,
          anchor: {
            x: (onOutline.x - bounds.x) / bounds.width,
            y: (onOutline.y - bounds.y) / bounds.height,
          },
        }
      : { ...end, anchor: onSide }
  }
}

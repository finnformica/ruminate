// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import type { RefObject } from "react"
import { pointAlongPathWithSide } from "./edge-content-placement"
import type { EdgeGeometry } from "../engine/edge-geometry-store"
import type { EdgeContentPosition, EdgeContentSide, Rect } from "../types"

/** The props of a Diagram.EdgeContent that the editor and the cutout read. */
interface EdgeContentSettings {
  at: number
  side: EdgeContentSide
  onPositionChange: ((position: EdgeContentPosition) => void | Promise<void>) | undefined
  cutout: boolean
}

/** One Diagram.EdgeContent as registered in the engine's `contents` map, under its edge's id. */
export interface EdgeContentEntry {
  element: RefObject<HTMLElement | null>
  props: { current: EdgeContentSettings }
  /** The position while the editor moves the content, else null. */
  live: EdgeContentPosition | null
  /** The measured box, null until mounted. */
  size: { width: number; height: number } | null
  /** Re-places the element along its edge. */
  place: () => void
}

// The box of one content at its position along the path, from its measured size
function edgeContentBoxOf(
  segments: EdgeGeometry["segments"],
  position: EdgeContentPosition,
  size: { width: number; height: number },
): Rect | undefined {
  const placement = pointAlongPathWithSide(segments, position.at, position.side)
  if (!placement) return
  const { point, shift } = placement
  return {
    x: point.x - size.width * (0.5 - 0.5 * shift.x),
    y: point.y - size.height * (0.5 - 0.5 * shift.y),
    width: size.width,
    height: size.height,
  }
}

// Bounding boxes of an edge's contents along its path (cutout ones on the line only when asked)
export function edgeContentBoxes(
  geometry: Pick<EdgeGeometry, "segments"> | undefined,
  entries: Iterable<EdgeContentEntry> | undefined,
  cutoutOnLineOnly = false,
): Rect[] {
  const boxes: Rect[] = []
  if (!geometry) return boxes
  for (const entry of entries ?? []) {
    const position = entry.live ?? entry.props.current
    if (cutoutOnLineOnly && !(entry.props.current.cutout && position.side === "on")) continue
    const box = entry.size && edgeContentBoxOf(geometry.segments, position, entry.size)
    if (box) boxes.push(box)
  }
  return boxes
}

// SVG path d for a rect
export function rectPathD({ x, y, width, height }: Rect): string {
  return `M${x} ${y}h${width}v${height}h${-width}Z`
}

// document.createElementNS for SVG with attributes
export function createSvgElement<Tag extends keyof SVGElementTagNameMap>(
  tag: Tag,
  attributes: Record<string, string>,
): SVGElementTagNameMap[Tag] {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag)
  for (const name in attributes) element.setAttribute(name, attributes[name])
  return element
}

// Ported from diagram-ui's docs-site bundle (module 19156). See README.md.
import { numberOrDefault } from "../util/number-guards"
import type { Insets, Point, Rect, Viewport, ZoomLevels } from "../types"

/** A width and height, as a viewport's size. */
export type Size = { width: number; height: number }

// Two rects overlap (touching counts)
export function rectsIntersect(left: Rect, right: Rect): boolean {
  return (
    left.x <= right.x + right.width &&
    right.x <= left.x + left.width &&
    left.y <= right.y + right.height &&
    right.y <= left.y + left.height
  )
}

// Two nullable rects have the same x, y, width, height
export function rectsEqual(left: Rect | null | undefined, right: Rect | null | undefined): boolean {
  return (
    left === right ||
    (!!left &&
      !!right &&
      left.x === right.x &&
      left.y === right.y &&
      left.width === right.width &&
      left.height === right.height)
  )
}

// { top: 0, right: 0, bottom: 0, left: 0 }
export const ZERO_INSETS: Insets = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
}

// Turns -0 into 0
export const unsignZero = (value: number): number => (value === 0 ? 0 : value)

// Insets prop (number | per-side | nullish) to a full non-negative Insets; the component/prop name params are for warnings (unused in this build)
export function normalizeInsets(
  insets: number | Partial<Insets> | null | undefined,
  componentName = "Diagram.Viewport",
  propName = "insets",
): Insets {
  if (insets == null) return ZERO_INSETS
  const sides: Partial<Insets> =
    typeof insets === "number"
      ? { top: insets, right: insets, bottom: insets, left: insets }
      : insets
  return {
    top: numberOrDefault(sides.top, "nonNegative", 0, ""),
    right: numberOrDefault(sides.right, "nonNegative", 0, ""),
    bottom: numberOrDefault(sides.bottom, "nonNegative", 0, ""),
    left: numberOrDefault(sides.left, "nonNegative", 0, ""),
  }
}

// Two Insets are the same on every side
export function insetsEqual(left: Insets, right: Insets): boolean {
  return (
    left.top === right.top &&
    left.right === right.right &&
    left.bottom === right.bottom &&
    left.left === right.left
  )
}

// The rect inside a size after its insets (viewport's usable area)
export function applyInsets(size: Size, insets: Insets): Rect {
  const x = Math.min(insets.left, size.width)
  const y = Math.min(insets.top, size.height)
  return {
    x,
    y,
    width: Math.max(0, size.width - x - insets.right),
    height: Math.max(0, size.height - y - insets.bottom),
  }
}

// Centre point of a rect (x/y default 0)
export function rectCenter(rect: Size & Partial<Point>): Point {
  return {
    x: (rect.x ?? 0) + rect.width / 2,
    y: (rect.y ?? 0) + rect.height / 2,
  }
}

// Diagram point to screen point through a viewport (x * zoom + x)
export function diagramToScreenPoint(viewport: Viewport, point: Point): Point {
  return {
    x: point.x * viewport.zoom + viewport.x,
    y: point.y * viewport.zoom + viewport.y,
  }
}

// Screen point to diagram point through a viewport
export function screenToDiagramPoint(viewport: Viewport, point: Point): Point {
  return {
    x: (point.x - viewport.x) / viewport.zoom,
    y: (point.y - viewport.y) / viewport.zoom,
  }
}

// clamp(value, min, max)
export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

// Viewport with a new zoom keeping a screen point fixed
export function zoomViewportAround(viewport: Viewport, zoom: number, screenPoint: Point): Viewport {
  const factor = zoom / viewport.zoom
  return {
    x: screenPoint.x - (screenPoint.x - viewport.x) * factor,
    y: screenPoint.y - (screenPoint.y - viewport.y) * factor,
    zoom,
  }
}

// Point halfway between two points
export function pointMidpoint(left: Point, right: Point): Point {
  return {
    x: (left.x + right.x) / 2,
    y: (left.y + right.y) / 2,
  }
}

// Viewport (same zoom) that puts a diagram point at the centre of a screen rect
export function viewportCenteredOn(
  viewport: Viewport,
  point: Point,
  screenRect: Size & Partial<Point>,
): Viewport {
  const center = rectCenter(screenRect)
  return {
    x: center.x - point.x * viewport.zoom,
    y: center.y - point.y * viewport.zoom,
    zoom: viewport.zoom,
  }
}

// Name of the zoomLevels entry for a zoom, with 5% hysteresis against the current level
export function pickZoomLevel(
  zoom: number,
  zoomLevels: ZoomLevels | null | undefined,
  currentLevel: string | null,
): string | null {
  if (!zoomLevels) return null
  const levels = Object.entries(zoomLevels).sort((left, right) => left[1] - right[1])
  if (levels.length === 0) return null
  // The index of the highest level whose threshold the zoom reaches
  const indexAt = (value: number): number => {
    let index = 0
    for (let candidate = 1; candidate < levels.length; candidate++) {
      if (value >= (levels[candidate]?.[1] ?? 0)) index = candidate
    }
    return index
  }
  const index = indexAt(zoom)
  const currentIndex =
    currentLevel === null ? -1 : levels.findIndex(([name]) => name === currentLevel)
  const pickedIndex =
    currentIndex >= 0 && index > currentIndex ? Math.max(currentIndex, indexAt(zoom / 1.05)) : index
  return levels[pickedIndex]?.[0] ?? null
}

// Bounding rect of a list of rects, null when empty
export function unionOfRects(rects: readonly Rect[]): Rect | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const rect of rects) {
    minX = Math.min(minX, rect.x)
    minY = Math.min(minY, rect.y)
    maxX = Math.max(maxX, rect.x + rect.width)
    maxY = Math.max(maxY, rect.y + rect.height)
  }
  return minX <= maxX
    ? {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
      }
    : null
}

// Rect grown by dx on each side horizontally and dy vertically
export function inflateRect(rect: Rect, dx: number, dy: number): Rect {
  return {
    x: rect.x - dx,
    y: rect.y - dy,
    width: rect.width + 2 * dx,
    height: rect.height + 2 * dy,
  }
}

// Two viewports have the same x, y, zoom
export function viewportsEqual(left: Viewport, right: Viewport): boolean {
  return left.x === right.x && left.y === right.y && left.zoom === right.zoom
}

// (fromFlag, toFlag) -> 'both' | 'from' | 'to' | null, the value of data-end-selected / data-end-focused
export function whichEdgeEnds(from: boolean, to: boolean): "both" | "from" | "to" | null {
  if (from && to) return "both"
  if (from) return "from"
  if (to) return "to"
  return null
}

// Ported from diagram-ui's docs-site bundle (module 19156). See README.md.
import { numberOrDefault } from "../util/number-guards"

// Two rects overlap (touching counts)
export function rectsIntersect(a, b) {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}
// Two nullable rects have the same x, y, width, height
export function rectsEqual(a, b) {
  return a === b || !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
// { top: 0, right: 0, bottom: 0, left: 0 }
export let ZERO_INSETS = {
    top: 0,
    right: 0,
    bottom: 0,
    left: 0
  },
  unsignZero = a => 0 === a ? 0 : a;
// Insets prop (number | per-side | nullish) to a full non-negative Insets; the component/prop name params are for warnings (unused in this build)
export function normalizeInsets(a, b = "Diagram.Viewport", c = "insets") {
  if (null == a) return ZERO_INSETS;
  let d = "number" == typeof a ? {
    top: a,
    right: a,
    bottom: a,
    left: a
  } : a;
  return {
    top: numberOrDefault(d.top, "nonNegative", 0, ""),
    right: numberOrDefault(d.right, "nonNegative", 0, ""),
    bottom: numberOrDefault(d.bottom, "nonNegative", 0, ""),
    left: numberOrDefault(d.left, "nonNegative", 0, "")
  };
}
// Two Insets are the same on every side
export function insetsEqual(a, b) {
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
}
// The rect inside a size after its insets (viewport's usable area)
export function applyInsets(a, b) {
  let c = Math.min(b.left, a.width),
    d = Math.min(b.top, a.height);
  return {
    x: c,
    y: d,
    width: Math.max(0, a.width - c - b.right),
    height: Math.max(0, a.height - d - b.bottom)
  };
}
// Centre point of a rect (x/y default 0)
export function rectCenter(a) {
  return {
    x: (a.x ?? 0) + a.width / 2,
    y: (a.y ?? 0) + a.height / 2
  };
}
// Diagram point to screen point through a viewport (x * zoom + x)
export function diagramToScreenPoint(a, b) {
  return {
    x: b.x * a.zoom + a.x,
    y: b.y * a.zoom + a.y
  };
}
// Screen point to diagram point through a viewport
export function screenToDiagramPoint(a, b) {
  return {
    x: (b.x - a.x) / a.zoom,
    y: (b.y - a.y) / a.zoom
  };
}
// clamp(value, min, max)
export function clampNumber(a, b, c) {
  return Math.min(c, Math.max(b, a));
}
// Viewport with a new zoom keeping a screen point fixed
export function zoomViewportAround(a, b, c) {
  let d = b / a.zoom;
  return {
    x: c.x - (c.x - a.x) * d,
    y: c.y - (c.y - a.y) * d,
    zoom: b
  };
}
// Point halfway between two points
export function pointMidpoint(a, b) {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2
  };
}
// Viewport (same zoom) that puts a diagram point at the centre of a screen rect
export function viewportCenteredOn(a, b, c) {
  let d = rectCenter(c);
  return {
    x: d.x - b.x * a.zoom,
    y: d.y - b.y * a.zoom,
    zoom: a.zoom
  };
}
// Name of the zoomLevels entry for a zoom, with 5% hysteresis against the current level
export function pickZoomLevel(a, b, c) {
  if (!b) return null;
  let d = Object.entries(b).sort((a, b) => a[1] - b[1]);
  if (0 === d.length) return null;
  let e = a => {
      let b = 0;
      for (let c = 1; c < d.length; c++) a >= (d[c]?.[1] ?? 0) && (b = c);
      return b;
    },
    f = e(a),
    g = null === c ? -1 : d.findIndex(([a]) => a === c),
    h = g >= 0 && f > g ? Math.max(g, e(a / 1.05)) : f;
  return d[h]?.[0] ?? null;
}
// Bounding rect of a list of rects, null when empty
export function unionOfRects(a) {
  let b = 1 / 0,
    c = 1 / 0,
    d = -1 / 0,
    e = -1 / 0;
  for (let f of a) b = Math.min(b, f.x), c = Math.min(c, f.y), d = Math.max(d, f.x + f.width), e = Math.max(e, f.y + f.height);
  return b <= d ? {
    x: b,
    y: c,
    width: d - b,
    height: e - c
  } : null;
}
// Rect grown by dx on each side horizontally and dy vertically
export function inflateRect(a, b, c) {
  return {
    x: a.x - b,
    y: a.y - c,
    width: a.width + 2 * b,
    height: a.height + 2 * c
  };
}
// Two viewports have the same x, y, zoom
export function viewportsEqual(a, b) {
  return a.x === b.x && a.y === b.y && a.zoom === b.zoom;
}
// (fromFlag, toFlag) -> 'both' | 'from' | 'to' | null, the value of data-end-selected / data-end-focused
export function whichEdgeEnds(a, b) {
  return a && b ? "both" : a ? "from" : b ? "to" : null;
}

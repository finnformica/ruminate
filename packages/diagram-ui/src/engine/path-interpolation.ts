// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { pointAdd } from "../motion/path-geometry"

// True when two points are within 1e-6 (Manhattan distance)
export let samePoint = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 1e-6;
// Returns the path config with every `points` entry shifted by a delta (uses the point-add helper `ac`)
export function translatePathPoints(a, b) {
  return {
    ...a,
    points: pathPointsOf(a).map(a => pointAdd(a, b))
  };
}
// The `points` array of a path config, or [] when it has none
export function pathPointsOf(a) {
  return ("points" in a ? a.points : undefined) ?? [];
}
// Interpolates an anchor (x, y, offsetX, offsetY) between two anchors at t
function lerpAnchor(a, b, c) {
  var d, e, f, g, h, i, j, k;
  if (!a || !b) return b;
  let l = {
      x: (d = a.x, e = b.x, d + (e - d) * c),
      y: (f = a.y, g = b.y, f + (g - f) * c)
    },
    m = (h = a.offsetX ?? 0, i = b.offsetX ?? 0, h + (i - h) * c),
    n = (j = a.offsetY ?? 0, k = b.offsetY ?? 0, j + (k - j) * c);
  return m && (l.offsetX = m), n && (l.offsetY = n), l;
}
// Interpolates a point between two points at t (returns b when either is missing)
function lerpPoint(a, b, c) {
  var d, e;
  return a && b ? {
    x: (d = a.x, d + (b.x - d) * c),
    y: (e = a.y, e + (b.y - e) * c)
  } : b;
}
// Interpolates an edge's end record (from/to anchors, fromPoint/toPoint) at t
export function lerpPathEnds(a, b, c) {
  return {
    from: lerpAnchor(a.from, b.from, c),
    to: lerpAnchor(a.to, b.to, c),
    fromPoint: lerpPoint(a.fromPoint, b.fromPoint, c),
    toPoint: lerpPoint(a.toPoint, b.toPoint, c)
  };
}
// Interpolates an edge end {point, normal} at t keeping the start normal (the glide of a reconnected end)
export function lerpEndKeepNormal(a, b, c) {
  return {
    point: {
      x: a.point.x + (b.point.x - a.point.x) * c,
      y: a.point.y + (b.point.y - a.point.y) * c
    },
    normal: a.normal
  };
}
// Interpolates an edge end {point, normal} at t, renormalising the blended normal
export function lerpEndWithNormal(a, b, c) {
  let d = {
      x: a.point.x + (b.point.x - a.point.x) * c,
      y: a.point.y + (b.point.y - a.point.y) * c
    },
    e = a.normal.x + (b.normal.x - a.normal.x) * c,
    f = a.normal.y + (b.normal.y - a.normal.y) * c,
    g = Math.hypot(e, f);
  return {
    point: d,
    normal: g > 1e-9 ? {
      x: e / g,
      y: f / g
    } : b.normal
  };
}

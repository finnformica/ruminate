// Ported from diagram-ui's docs-site bundle (module 43809). See README.md.
import { groupLiveBoundsStoreCreate, isSelfOrDescendantOf, liveAbsoluteBoundsOf, liveAbsolutePositionOf, liveContentOriginOf, liveOverridesStoreCreate } from "./live-geometry"
import { segmentsBounds } from "../motion/path-geometry"
import { segmentsToPathData } from "../paths/path-data"

// boundsUnion(a, b): the box around two rects
export function boundsUnion(a, b) {
  let c = Math.min(a.x, b.x),
    d = Math.min(a.y, b.y);
  return {
    x: c,
    y: d,
    width: Math.max(a.x + a.width, b.x + b.width) - c,
    height: Math.max(a.y + a.height, b.y + b.height) - d
  };
}
// edgeGeometryFromSegments({ from, to, visible, hit, inside }): the edge geometry record { from, to, segments, d, hitSegments, hitD, bounds, inside? } with path d strings and the bounds of the visible and hit paths
export function edgeGeometryFromSegments({
  from: a,
  to: b,
  visible: c,
  hit: d,
  inside: e
}) {
  let f = segmentsBounds(c),
    g = segmentsBounds(d),
    h = f && g ? boundsUnion(f, g) : f ?? g ?? {
      ...a.point,
      width: 0,
      height: 0
    },
    i = segmentsToPathData(c);
  return {
    from: a,
    to: b,
    segments: c,
    d: i,
    hitSegments: d,
    hitD: c === d ? i : segmentsToPathData(d),
    bounds: h,
    ...(e ? {
      inside: e
    } : {})
  };
}
// pathEndpointsOf(routed): { from: fromAnchor, to: toAnchor, fromPoint, toPoint } from a routed path
export function pathEndpointsOf(a) {
  return {
    from: a.fromAnchor,
    to: a.toAnchor,
    fromPoint: a.fromPoint,
    toPoint: a.toPoint
  };
}
// pathHandlePointsOf(points): the interior points of a path's point list, or the midpoint of its two ends when it has none; null without points (where edge path handles sit)
export function pathHandlePointsOf(a) {
  let b = a?.[0],
    c = a?.[a.length - 1];
  return a && b && c ? a.length > 2 ? a.slice(1, -1) : [{
    x: (b.x + c.x) / 2,
    y: (b.y + c.y) / 2
  }] : null;
}
// sameDirection(u, v): two unit vectors point the same way (dot product > 1 - 1e-6)
export function pointsSameDirection(a, b) {
  return a.x * b.x + a.y * b.y > 1 - 1e-6;
}
// 64: the deepest parent chain the geometry walks follow
export const MAX_NESTING_DEPTH = 64;

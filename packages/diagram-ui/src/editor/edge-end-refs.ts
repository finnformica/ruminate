// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { anchorPoint } from "../motion/path-builder"
import { INSIDE_TOLERANCE_SHARE, insideAnchorNormal, pointInsideNode } from "../paths/edge-ends"
import { isFinitePoint, isPointEnd } from "../paths/path-data"
import { shapeGeometryOf } from "../shapes/shape-geometry"

// Value is an object with finite x and y
export let isFinitePointEnd = a => isPointEnd(a) && isFinitePoint(a);
// { from, to } of an edge: port id, node id or free point
export function edgeEndIds(a) {
  return {
    from: a.fromPort ?? a.from ?? pointOrOrigin(a.path.fromPoint),
    to: a.toPort ?? a.to ?? pointOrOrigin(a.path.toPoint)
  };
}
// A point's x/y, defaulting to 0
export let pointOrOrigin = a => ({
    x: a?.x ?? 0,
    y: a?.y ?? 0
  }),
  hasPointEnd = a => isPointEnd(a.from) || isPointEnd(a.to);
// End ids equal: same item or identical point
function endIdEquals(a, b) {
  return isPointEnd(a) || isPointEnd(b) ? isPointEnd(a) && isPointEnd(b) && a.x === b.x && a.y === b.y : a === b;
}
// Both ends of two { from, to } pairs equal
export let endPairsEqual = (a, b) => endIdEquals(a.from, b.from) && endIdEquals(a.to, b.to),
  shiftPointEnd = (a, b) => isPointEnd(a) ? {
    x: a.x + b.x,
    y: a.y + b.y
  } : a;
// Rebuilds an edge's from/to/ports/path (points, anchors) for a new { from, to } pair
export function edgeWithEnds(a, b, c) {
  let d = edgeEndIds(b),
    e = e => {
      let f = c[e];
      if (endIdEquals(f, d[e])) return {
        node: b[e],
        port: "from" === e ? b.fromPort : b.toPort,
        point: "from" === e ? b.path.fromPoint : b.path.toPoint,
        anchor: "from" === e ? b.path.fromAnchor : b.path.toAnchor
      };
      if (isPointEnd(f)) return {
        node: null,
        port: undefined,
        point: {
          x: f.x,
          y: f.y
        },
        anchor: undefined
      };
      let g = a.getPort(f);
      return g ? {
        node: g.node,
        port: g.id,
        point: undefined,
        anchor: g.anchor
      } : a.getNode(f) ? {
        node: f,
        port: undefined,
        point: undefined,
        anchor: undefined
      } : null;
    },
    f = e("from"),
    g = e("to");
  if (!f || !g) return null;
  let {
      fromPoint: h,
      toPoint: i,
      fromAnchor: j,
      toAnchor: k,
      ...l
    } = b.path,
    m = {
      ...l,
      ...(f.point ? {
        fromPoint: f.point
      } : {}),
      ...(g.point ? {
        toPoint: g.point
      } : {}),
      ...(f.anchor ? {
        fromAnchor: f.anchor
      } : {}),
      ...(g.anchor ? {
        toAnchor: g.anchor
      } : {})
    };
  return {
    from: f.node,
    to: g.node,
    ...(undefined !== f.port ? {
      fromPort: f.port
    } : {}),
    ...(undefined !== g.port ? {
      toPort: g.port
    } : {}),
    path: m
  };
}
// Edge with one end moved to a target id and anchor; drops smoothStep points when the attach axis flips
export function edgeWithMovedEnd(a, b, c, d, e) {
  let f = edgeWithEnds(a, b, {
    ...edgeEndIds(b),
    [c]: d
  });
  if (!f) return f;
  let g = f.path,
    h = "from" === c ? "fromAnchor" : "toAnchor";
  isPointEnd(d) || a.getPort(d) || (e ? g[h] = e : delete g[h]);
  let i = "from" === c ? "fromPort" : "toPort",
    j = endAttachAxis(a, b[c], b[i], b.path[h]),
    k = endAttachAxis(a, f[c], f[i], g[h]);
  return "smoothStep" === g.type && j && k && j !== k && delete g.points, f;
}
// 'x' or 'y': the axis of the outline normal where an end attaches, null when aimed at the centre
function endAttachAxis(a, b, c, d) {
  let e = undefined === c ? d : a.getPort(c)?.anchor,
    f = null === b ? undefined : a.getNode(b),
    g = f && a.getAbsoluteBounds(f.id);
  return e && f && g ? function (a, b, c) {
    let d = anchorPoint(a, b),
      {
        bounds: e
      } = a;
    if (!c && pointInsideNode(a, d, INSIDE_TOLERANCE_SHARE * (e.width + e.height))) return null;
    let f = c ? shapeGeometryOf(a.shape).normal(e, d) : insideAnchorNormal(a, d);
    return Math.abs(f.x) >= Math.abs(f.y) ? "x" : "y";
  }({
    id: f.id,
    bounds: g,
    shape: f.shape
  }, e, undefined !== c) : null;
}

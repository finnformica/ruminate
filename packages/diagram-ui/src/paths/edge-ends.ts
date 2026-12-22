// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import { anchorPoint, nodeCenter } from "../motion/path-builder"
import { pointAdd, pointDistance, pointNormalize, pointScale, pointSub } from "../motion/path-geometry"
import { axisDirection } from "./orthogonal-route"
import { isFreeEndGeometry } from "./path-config"
import { pointsToSegments } from "./path-data"
import { shapeGeometryOf } from "../shapes/shape-geometry"

// Shape kinds whose border on a side can sit inside the bounding box (triangle, star, cylinder, heart, custom): a smoothStep pulls its stub out to the box
export let SHAPES_INSIDE_BOUNDS = new Set(["triangle", "star", "cylinder", "heart", "custom"]);
// A cut end re-aimed at the middle axis of the bounding box's side (smoothStep meets a side squarely); a free end gets an axis normal
export function sideAlignedEnd(a) {
  return a.cut ? function (a) {
    let {
        bounds: b
      } = a.node,
      c = shapeGeometryOf(RECT_SHAPE_SPEC),
      d = c.intersect(b, a.point, a.aim),
      e = d ? axisDirection(c.normal(b, d)) : axisDirection(a.end.normal),
      f = shapeGeometryOf(a.node.shape).intersect(b, a.point, pointAdd(a.point, e)) ?? a.end.point;
    return {
      ...a,
      end: {
        point: f,
        normal: e
      }
    };
  }(a) : isFreeEndGeometry(a.node) ? {
    ...a,
    end: {
      point: a.end.point,
      normal: axisDirection(a.end.normal)
    }
  } : a;
}
// Axis normal for an anchor point inside a node, by the nearest side; concave shapes probe the outline to pick the side that leaves the shape
export function insideAnchorNormal(a, b) {
  let {
      x: c,
      y: d,
      width: e,
      height: f
    } = a.bounds,
    g = pointSub(b, {
      x: Math.min(Math.max(b.x, c), c + e),
      y: Math.min(Math.max(b.y, d), d + f)
    });
  if (g.x || g.y) return axisDirection(g);
  let h = {
      x: (b.x - c) / e - 0.5,
      y: (b.y - d) / f - 0.5
    },
    i = axisDirection(h);
  if (!CONCAVE_SHAPE_KINDS.has(a.shape.kind)) return i;
  let j = c => pointInsideNode(a, pointAdd(b, pointScale(c, CONCAVE_PROBE_SHARE * (e + f)))),
    k = i.x ? {
      x: 0,
      y: h.y < 0 ? -1 : 1
    } : {
      x: h.x < 0 ? -1 : 1,
      y: 0
    };
  return j(i) && !j(k) ? k : i;
}
// Shape kinds that can be concave (star, heart, custom), probed in insideAnchorNormal
let CONCAVE_SHAPE_KINDS = new Set(["star", "heart", "custom"]),
  CONCAVE_PROBE_SHARE = 0.01;
// Route of an edge from a node to itself with no distinct anchors: a small loop over the top-right corner (or out of and back to the one anchor)
export function selfLoopRoute(a, b, c, d) {
  var e;
  let f,
    g,
    h = b.node;
  if ("custom" === a.type || d.length > 0 || "" === h.id || h.id !== c.node.id || pointDistance(b.point, c.point) > 1e-6) return null;
  let [i, j, k, l] = b.cut || c.cut ? function (a) {
      let {
          bounds: b
        } = a,
        c = shapeGeometryOf(a.shape),
        d = nodeCenter(a),
        e = b.x + b.width,
        f = {
          x: e - Math.min(b.width / 4, 12),
          y: b.y
        },
        g = {
          x: e,
          y: b.y + Math.min(b.height / 4, 12)
        };
      return [c.intersect(b, d, f) ?? f, {
        x: 0,
        y: -1
      }, c.intersect(b, d, g) ?? g, {
        x: 1,
        y: 0
      }];
    }(h) : (g = pointScale({
      x: -(f = axisDirection((e = b.end).normal)).y,
      y: f.x
    }, 12), [pointAdd(e.point, g), f, pointSub(e.point, g), f]),
    m = pointAdd(i, pointScale(j, 24)),
    n = pointAdd(k, pointScale(l, 24)),
    o = Math.abs(j.x * l.x + j.y * l.y) > 0.5,
    p = pointAdd(m, pointScale(l, (n.x - m.x) * l.x + (n.y - m.y) * l.y));
  return {
    from: {
      point: i,
      normal: j
    },
    to: {
      point: k,
      normal: l
    },
    points: o ? [i, m, n, k] : [i, m, p, n, k]
  };
}
// Where an end starts: the free end's point, the anchor point, or the centre moved by the spread offset
export function edgeEndOrigin(a, b, c) {
  if (isFreeEndGeometry(a)) return {
    x: a.bounds.x,
    y: a.bounds.y
  };
  if (b) return anchorPoint(a, b);
  let d = nodeCenter(a);
  return c ? pointAdd(d, c) : d;
}
// resolveEdgeEnd(node, point, aim, allowCut, endOverride, isSmoothStep) -> { node, point, aim, cut, end: { point, normal } }: cuts the line at the shape's border when the point is inside
export function resolveEdgeEnd(a, b, c, d, e, f) {
  if (e) return {
    node: a,
    point: b,
    aim: c,
    cut: false,
    end: e
  };
  if (isFreeEndGeometry(a)) {
    let d = pointNormalize(pointSub(c, b)) ?? {
      x: 1,
      y: 0
    };
    return {
      node: a,
      point: b,
      aim: c,
      cut: false,
      end: {
        point: b,
        normal: d
      }
    };
  }
  let g = shapeGeometryOf(a.shape),
    {
      bounds: h
    } = a,
    i = INSIDE_TOLERANCE_SHARE * (h.width + h.height);
  if (!(d && pointInsideNode(a, b, i))) {
    let e = f && d ? insideAnchorNormal(a, b) : g.normal(h, b);
    return {
      node: a,
      point: b,
      aim: c,
      cut: false,
      end: {
        point: b,
        normal: e
      }
    };
  }
  let j = g.intersect(h, b, c) ?? g.intersect(h, b, {
    x: b.x + 1,
    y: b.y
  }) ?? b;
  return {
    node: a,
    point: b,
    aim: c,
    cut: true,
    end: {
      point: j,
      normal: g.normal(h, j)
    }
  };
}
// A point is inside a node's shape (tolerance from the border)
export function pointInsideNode(a, b, c = GEOMETRY_EPSILON) {
  let {
    bounds: d
  } = a;
  if (!(d.width > 0 && d.height > 0)) return false;
  let e = nodeCenter(a),
    f = pointDistance(e, b);
  if (f < GEOMETRY_EPSILON) return true;
  let g = shapeGeometryOf(a.shape).intersect(d, e, b);
  return null !== g && f < pointDistance(e, g) - c;
}
// 1e-9
export let GEOMETRY_EPSILON = 1e-9,
  INSIDE_TOLERANCE_SHARE = 1e-4,
  RECT_SHAPE_SPEC = {
    kind: "rect"
  };
// The straight lines inside the nodes (origin to border) of the cut ends: { from?: [a, b], to?: [a, b] } for EdgeExtension
export function insideLinesOf(a, b) {
  return {
    ...(a.cut ? {
      from: [a.point, a.end.point]
    } : {}),
    ...(b.cut ? {
      to: [b.point, b.end.point]
    } : {})
  };
}
// An inside part (segments, or two points) as segments
export function insideLineSegments(a) {
  if (!a) return [];
  let [b] = a;
  return b && "type" in b ? a : pointsToSegments(a, 0);
}
// Adds `inside` to a route result when either end has one
export function withInsideParts(a, b) {
  return b && (b.from || b.to) ? {
    ...a,
    inside: b
  } : a;
}
// Distance from a node's centre to its border along a direction
export function borderDistanceAlong(a, b) {
  let c = nodeCenter(a),
    d = shapeGeometryOf(a.shape).intersect(a.bounds, c, pointAdd(c, b));
  return d ? pointDistance(c, d) : 0;
}

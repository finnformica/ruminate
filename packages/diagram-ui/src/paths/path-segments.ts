// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import { nodeCenter } from "../motion/path-builder"
import { arcCenterOf, arcPointAt, pointAdd, pointDistance, pointNormalize, pointScale, pointSub } from "../motion/path-geometry"
import { pointInsideNode } from "./edge-ends"
import { pointsToSegments, segmentEndPoint } from "./path-data"
import { shapeGeometryOf } from "../shapes/shape-geometry"

// Points trimmed by the start and end gaps (scaled down when they don't fit) as segments with rounded corners
export function polylineSegmentsWithGaps(a, b, c, d) {
  var e, f;
  let g = 0;
  for (let b = 1; b < a.length; b++) g += pointDistance(a[b - 1], a[b]);
  let h = b + c,
    i = h > g && h > 0 ? g / h : 1;
  return pointsToSegments((e = trimPolylineStart(a, b * i), f = c * i, trimPolylineStart([...e].reverse(), f).reverse()), d);
}
// Drops a length from the start of a list of points
function trimPolylineStart(a, b) {
  if (b <= 0 || a.length < 2) return [...a];
  let c = b;
  for (let b = 1; b < a.length; b++) {
    let d = a[b - 1],
      e = a[b],
      f = pointDistance(d, e);
    if (c < f || b === a.length - 1) {
      let g = f > 0 ? Math.min(1, c / f) : 0;
      return [{
        x: d.x + (e.x - d.x) * g,
        y: d.y + (e.y - d.y) * g
      }, ...a.slice(b)];
    }
    c -= f;
  }
  return [...a];
}
// ResolvedEnd at a point on the node's border, with the shape's normal there
export function endOnBorderAt(a, b) {
  return {
    point: b,
    normal: shapeGeometryOf(a.node.shape).normal(a.node.bounds, b)
  };
}
// Four points -> [M, C]
export function cubicToSegments(a) {
  return [{
    type: "M",
    ...a[0]
  }, segmentOfPoints(a)];
}
// Reverses the four points of a cubic
export function reverseCubic([a, b, c, d]) {
  return [d, c, b, a];
}
// Moves the first two points of a cubic along its start direction by a gap
export function trimCubicStart([a, b, c, d], e) {
  let f = pointNormalize(pointSub(b, a)) ?? pointNormalize(pointSub(c, a)) ?? pointNormalize(pointSub(d, a));
  if (!f) return [a, b, c, d];
  let g = pointScale(f, e);
  return [pointAdd(a, g), pointAdd(b, g), c, d];
}
// Cuts a path at both end nodes' borders: the outside segments and the inside parts
export function cutSegmentsAtNodes(a, b, c) {
  let d = b.cut ? cutSegmentsAtNode(a, b.node) : null,
    e = d?.outside ?? a,
    f = c.cut ? cutSegmentsAtNode(reverseSegments(e), c.node) : null;
  return d && c.cut && !f && cutSegmentsAtNode(reverseSegments(a), c.node) ? {
    segments: a,
    inside: undefined
  } : {
    segments: f ? reverseSegments(f.outside) : e,
    inside: {
      ...(d?.inside ? {
        from: d.inside
      } : {}),
      ...(f?.inside ? {
        to: f.inside
      } : {})
    }
  };
}
// Splits a path where it leaves one node (bisection on the segment's curve), or null when it never does
function cutSegmentsAtNode(a, b) {
  for (let e = 1; e < a.length; e++) {
    var c, d;
    let f = a[e];
    if ("M" === f.type) continue;
    let g = function (a, b) {
        let c = segmentEndPoint(b),
          d = "A" === b.type ? arcCenterOf(a, b) : null;
        if (!d) {
          let d = [a, ...controlPointsOf(b), c];
          return {
            at: a => splitBezierAt(d, a)[1][0],
            split(a) {
              let [b, c] = splitBezierAt(d, a);
              return [segmentOfPoints(b), segmentOfPoints(c)];
            }
          };
        }
        let e = a => arcPointAt(d, d.start + d.sweep * a),
          f = (a, c) => ({
            ...b,
            rx: d.rx,
            ry: d.ry,
            largeArc: Math.abs(d.sweep) * a > Math.PI,
            ...c
          });
        return {
          at: e,
          split: a => [f(a, e(a)), f(1 - a, c)]
        };
      }(segmentEndPoint(a[e - 1]), f),
      h = function (a, b) {
        if (!pointInsideNode(b, a(0))) return 0;
        for (let c = 1; c <= 32; c++) {
          let d = c / 32;
          if (pointInsideNode(b, a(d))) continue;
          let e = (c - 1) / 32;
          for (let c = 0; c < 48; c++) {
            let c = (e + d) / 2;
            pointInsideNode(b, a(c)) ? e = c : d = c;
          }
          return d;
        }
        return null;
      }(g.at, b);
    if (null === h) continue;
    if (0 === h && 1 === e) return {
      outside: a
    };
    let i = (c = b, d = g.at(h), shapeGeometryOf(c.shape).intersect(c.bounds, nodeCenter(c), d) ?? d),
      [j, k] = g.split(h);
    return {
      inside: [...a.slice(0, e), {
        ...j,
        ...i
      }],
      outside: [{
        type: "M",
        ...i
      }, k, ...a.slice(e + 1)]
    };
  }
  return null;
}
// Control points of a Q or C segment
export function controlPointsOf(a) {
  return "Q" === a.type ? [{
    x: a.x1,
    y: a.y1
  }] : "C" !== a.type ? [] : [{
    x: a.x1,
    y: a.y1
  }, {
    x: a.x2,
    y: a.y2
  }];
}
// De Casteljau split of a bezier's points at t: [left points, right points]
function splitBezierAt(a, b) {
  let c = [],
    d = [],
    e = a;
  for (; e.length > 0;) c.push(e[0]), d.unshift(e[e.length - 1]), e = e.slice(1).map((a, c) => {
    var d;
    return d = e[c], {
      x: d.x + (a.x - d.x) * b,
      y: d.y + (a.y - d.y) * b
    };
  });
  return [c, d];
}
// 2, 3 or 4 points -> L, Q or C segment
function segmentOfPoints(a) {
  let [, b, c] = a,
    d = a[a.length - 1];
  return 2 === a.length ? {
    type: "L",
    ...d
  } : 3 === a.length ? {
    type: "Q",
    x1: b.x,
    y1: b.y,
    ...d
  } : {
    type: "C",
    x1: b.x,
    y1: b.y,
    x2: c.x,
    y2: c.y,
    ...d
  };
}
// Segments drawn the other way round (swaps C controls, flips A sweep)
function reverseSegments(a) {
  let b = a[a.length - 1];
  if (!b) return [];
  let c = [{
    type: "M",
    ...segmentEndPoint(b)
  }];
  for (let b = a.length - 1; b > 0; b--) {
    let d = a[b],
      e = segmentEndPoint(a[b - 1]);
    "C" === d.type ? c.push({
      ...d,
      x1: d.x2,
      y1: d.y2,
      x2: d.x1,
      y2: d.y1,
      ...e
    }) : "A" === d.type ? c.push({
      ...d,
      sweep: !d.sweep,
      ...e
    }) : c.push({
      ...d,
      ...e
    });
  }
  return c;
}

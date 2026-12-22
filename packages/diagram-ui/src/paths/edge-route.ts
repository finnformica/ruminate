// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import { nodeCenter } from "../motion/path-builder"
import { arcCenterOf, arcTangentAt, pointAdd, pointDistance, pointNormalize, pointScale, pointSub } from "../motion/path-geometry"
import { borderDistanceAlong, edgeEndOrigin, insideLinesOf, resolveEdgeEnd, selfLoopRoute, sideAlignedEnd, withInsideParts } from "./edge-ends"
import { ROUTE_EPSILON, axisDirection } from "./orthogonal-route"
import { isFreeEndGeometry } from "./path-config"
import { pointsToSegments, resolvedEndOf, runCustomRoute, segmentEndPoint } from "./path-data"
import { controlPointsOf, cubicToSegments, cutSegmentsAtNodes, endOnBorderAt, polylineSegmentsWithGaps, reverseCubic, trimCubicStart } from "./path-segments"
import { routeSmoothStep } from "./smooth-step-route"

// routeEdge(path, fromNode, toNode, markerLengths {start,end}, spread, endOverrides, withMarkerGaps=true) -> { from, to, segments, inside? }: the whole route of one edge
export function routeEdge(a, b, c, d = {}, e, f = {}, g = true) {
  let h = d.start ?? 0,
    i = d.end ?? 0,
    j = (a.fromGap ?? 0) + (g ? h : 0),
    k = (a.toGap ?? 0) + (g ? i : 0),
    {
      a: l,
      b: m,
      via: n,
      cross: o
    } = resolveEdgeEnds(a, b, c, e, f, d),
    p = selfLoopRoute(a, l, m, n);
  if (p) return function (a, b, c, d) {
    let {
      from: e,
      to: f,
      points: g
    } = b;
    if ("bezier" === a.type) {
      let a = [e.point, pointAdd(e.point, pointScale(e.normal, 32)), pointAdd(f.point, pointScale(f.normal, 32)), f.point];
      return c && (a = trimCubicStart(a, c)), d && (a = reverseCubic(trimCubicStart(reverseCubic(a), d))), {
        from: e,
        to: f,
        segments: cubicToSegments(a)
      };
    }
    let h = 0;
    return "smoothStep" === a.type ? h = a.radius ?? 8 : "polyline" === a.type && (h = a.radius ?? 0), {
      from: e,
      to: f,
      segments: polylineSegmentsWithGaps(g, c, d, h)
    };
  }(a, p, j, k);
  if ("bezier" === a.type) return function (a, b, c, d, e) {
    let f = resolvedEndOf(a).point,
      g = resolvedEndOf(b).point,
      h = 2 * c * pointDistance(f, g),
      {
        segments: i,
        inside: j
      } = cutSegmentsAtNodes(cubicToSegments([f, pointAdd(f, pointScale(a.end.normal, h)), pointAdd(g, pointScale(b.end.normal, h)), g]), a, b),
      [k, l] = i,
      m = [segmentEndPoint(k), ...controlPointsOf(l), segmentEndPoint(l)],
      n = a.cut ? endOnBorderAt(a, m[0]) : a.end,
      o = b.cut ? endOnBorderAt(b, m[3]) : b.end;
    return d && (m = trimCubicStart(m, d)), e && (m = reverseCubic(trimCubicStart(reverseCubic(m), e))), withInsideParts({
      from: n,
      to: o,
      segments: cubicToSegments(m)
    }, j);
  }(l, m, a.curvature ?? 0.25, j, k);
  if ("custom" === a.type) {
    let {
      segments: c,
      inside: d
    } = cutSegmentsAtNodes(runCustomRoute(a, l, m), l, m);
    return withInsideParts(function (a, b, c, d) {
      let e = a.map(a => ({
          ...a
        })),
        f = e[0],
        g = e[1],
        h = e[e.length - 1];
      if (!f || !g || !h) {
        let a = f ? segmentEndPoint(f) : nodeCenter(b);
        return {
          from: {
            point: a,
            normal: {
              x: 1,
              y: 0
            }
          },
          to: {
            point: a,
            normal: {
              x: -1,
              y: 0
            }
          },
          segments: e
        };
      }
      let i = segmentEndPoint(f),
        j = e[e.length - 2],
        k = segmentEndPoint(h),
        l = pointNormalize(pointSub(function (a, b) {
          switch (a.type) {
            case "Q":
            case "C":
              return {
                x: a.x1,
                y: a.y1
              };
            case "A":
              {
                let c = arcCenterOf(b, a);
                return c ? pointAdd(b, arcTangentAt(c, c.start)) : segmentEndPoint(a);
              }
            default:
              return segmentEndPoint(a);
          }
        }(g, i), i)) ?? pointNormalize(pointSub(segmentEndPoint(g), i)) ?? {
          x: 1,
          y: 0
        },
        m = pointNormalize(pointSub(k, function (a, b) {
          switch (a.type) {
            case "Q":
              return {
                x: a.x1,
                y: a.y1
              };
            case "C":
              return {
                x: a.x2,
                y: a.y2
              };
            case "A":
              {
                let c = arcCenterOf(b, a);
                return c ? pointSub(segmentEndPoint(a), arcTangentAt(c, c.start + c.sweep)) : b;
              }
            default:
              return b;
          }
        }(h, segmentEndPoint(j)))) ?? pointNormalize(pointSub(k, segmentEndPoint(j))) ?? {
          x: 1,
          y: 0
        },
        n = {
          from: {
            point: i,
            normal: l
          },
          to: {
            point: k,
            normal: pointScale(m, -1)
          },
          segments: e
        };
      if (c) {
        let a = pointAdd(i, pointScale(l, c));
        e[0] = {
          ...f,
          x: a.x,
          y: a.y
        };
      }
      if (d) {
        let a = pointSub(k, pointScale(m, d));
        e[e.length - 1] = {
          ...h,
          x: a.x,
          y: a.y
        };
      }
      return n;
    }(c, b, j, k), d);
  }
  if ("smoothStep" === a.type) {
    let b = routeSmoothStep(a, l, m, n, j, k, g ? {
      start: 0,
      end: 0
    } : {
      start: h,
      end: i
    }, o);
    return withInsideParts({
      from: b.a.end,
      to: b.b.end,
      segments: pointsToSegments(b.points, a.radius ?? 8)
    }, insideLinesOf(b.a, b.b));
  }
  let q = polylineSegmentsWithGaps([l.end.point, ...n, m.end.point], j, k, "polyline" === a.type ? a.radius ?? 0 : 0);
  return withInsideParts({
    from: l.end,
    to: m.end,
    segments: q
  }, insideLinesOf(l, m));
}
// Both ends of an edge (centre/anchor/spread, cut at the border), the via points (smoothStep first/last point replaced by its stub corner) and which ends cross
export function resolveEdgeEnds(a, b, c, d, e, f = {}) {
  var g, h, i;
  let j,
    k,
    l,
    m = "polyline" === a.type || "smoothStep" === a.type ? a.points ?? [] : [],
    n = d && "polyline" !== a.type && "custom" !== a.type && 0 === m.length ? function (a, b, c, d, e) {
      if (!(undefined !== d && d > 0) || 0 === e.index || c.fromAnchor || c.toAnchor) return null;
      let f = nodeCenter(a),
        g = pointNormalize(pointSub(nodeCenter(b), f));
      if (!g) return null;
      let h = {
          x: -g.y,
          y: g.x
        },
        i = 0.8 * Math.min(borderDistanceAlong(a, h), borderDistanceAlong(b, h)),
        j = e.half > 0 ? Math.min(d, i / e.half) : d;
      return pointScale(h, e.index * j);
    }(b, c, a, a.spread, d) : null,
    o = e.fromEnd?.point ?? edgeEndOrigin(b, a.fromAnchor, n),
    p = e.toEnd?.point ?? edgeEndOrigin(c, a.toAnchor, n),
    q = "smoothStep" === a.type,
    r = m.length,
    s = "smoothStep" === a.type ? Math.max(0, a.offset ?? 16) : 0,
    t = (a.fromGap ?? 0) + (f.start ?? 0),
    u = (a.toGap ?? 0) + (f.end ?? 0),
    [v, w] = q ? (g = m, h = a => smoothStepEndTowardPoint(b, o, m[0], a, t, s, !e.from, e.fromEnd), i = a => smoothStepEndTowardPoint(c, p, m[r - 1], a, u, s, !e.to, e.toEnd), j = g.length, k = h(g[1]), l = i(2 === j && k ? k.corner : g[j - 2]), 2 === j && l && (k = h(l.corner)), [k, l]) : [null, null],
    x = m;
  if (v || w) {
    let a = [...m];
    v && (a[0] = v.corner), w && (a[r - 1] = w.corner), x = a;
  }
  return {
    a: v ? v.info : resolveEdgeEnd(b, o, m[0] ?? p, !e.from, e.fromEnd, q),
    b: w ? w.info : resolveEdgeEnd(c, p, m[r - 1] ?? o, !e.to, e.toEnd, q),
    via: x,
    cross: {
      start: !!v,
      end: !!w
    }
  };
}
// A smoothStep end aimed along the axis of its first (or last) given point: the resolved end and the corner the route turns at, or null when the point isn't in line
function smoothStepEndTowardPoint(a, b, c, d, e, f, g, h) {
  if (!c || !d) return null;
  let i = Math.abs(c.x - d.x) < ROUTE_EPSILON;
  if (i === Math.abs(c.y - d.y) < ROUTE_EPSILON) return null;
  let j = resolveEdgeEnd(a, b, i ? {
      x: c.x,
      y: b.y
    } : {
      x: b.x,
      y: c.y
    }, g, h, true),
    {
      x: k,
      y: l,
      width: m,
      height: n
    } = a.bounds,
    o = (i ? m : n) / 2,
    p = Math.abs((i ? c.x - k : c.y - l) - o) < o + e + ROUTE_EPSILON,
    q = (j.cut || isFreeEndGeometry(a)) && p;
  q && (j = resolveEdgeEnd(a, b, d, g, h, true));
  let {
      point: r,
      normal: s
    } = sideAlignedEnd(j).end,
    t = axisDirection(s);
  if ((i ? 0 !== t.x : 0 !== t.y) === q) return null;
  let u = (d.x - r.x) * t.x + (d.y - r.y) * t.y;
  if (q && u > e + ROUTE_EPSILON && u < e + f) return {
    info: j,
    corner: i ? {
      x: r.x,
      y: d.y
    } : {
      x: d.x,
      y: r.y
    }
  };
  let v = q ? pointAdd(r, pointScale(t, e + f)) : r;
  return {
    info: j,
    corner: i ? {
      x: c.x,
      y: v.y
    } : {
      x: v.x,
      y: c.y
    }
  };
}

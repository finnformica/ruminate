// Ported from diagram-ui's docs-site bundle (module 3665). See README.md.
import { midpoint } from "../components/node"
import { pointAdd, pointDistance, pointDot, pointNormalize, pointScale, pointSub } from "../motion/path-geometry"

// Copies just x and y out of a point-like object
let pointOf = a => ({
  x: a.x,
  y: a.y
});
// Axis a straight segment moves across: 'x' for a vertical line, 'y' for a horizontal one, undefined for a diagonal
function segmentAxisOf(a, b) {
  return 1e-6 > Math.abs(a.x - b.x) ? "x" : 1e-6 > Math.abs(a.y - b.y) ? "y" : undefined;
}
// Builds the EdgeRoute `segments` (key, start, end, length, axis) from a path's points; on smoothStep drops the fold-back stub pair at each end and marks the remaining end segments stub: 'start'/'end' using the ends' normals
export function routeSegmentsOf(a, b, c = {}) {
  let d = [];
  for (let a = 1; a < b.length; a++) {
    let c = b[a - 1],
      e = b[a],
      f = pointDistance(c, e);
    if (f < 1e-6) continue;
    let g = segmentAxisOf(c, e);
    d.push({
      key: String(a - 1),
      start: pointOf(c),
      end: pointOf(e),
      length: f,
      ...(g ? {
        axis: g
      } : {})
    });
  }
  if ("smoothStep" !== a.type) return d;
  let e = segmentsFoldBack(d.at(-2), d.at(-1)),
    f = segmentsFoldBack(d[0], d[1]),
    g = (a, b, c) => !!a && !!b && c * pointDot(pointSub(a.end, a.start), b) > 1e-6,
    h = !e && d.length > 1 && g(d.at(-1), c.to, 1),
    i = !f && d.length > 1 && g(d[0], c.from, -1);
  e ? d.splice(-2, 2) : h && d.pop(), f ? d.splice(0, 2) : i && d.shift();
  let j = d[0],
    k = d[d.length - 1];
  return j && k && j !== k && (f || i || (j.stub = "start"), e || h || (k.stub = "end")), d;
}
// True when two consecutive segments share an axis and run in opposite directions (a U-turn next to a node stub)
function segmentsFoldBack(a, b) {
  if (!a || !b || !a.axis || a.axis !== b.axis) return false;
  let c = pointSub(a.end, a.start),
    d = pointSub(b.end, b.start);
  return c.x * d.x + c.y * d.y < 0;
}
// Closest point on segment b-c to point a, with its parameter t clamped to [0, 1]
function projectPointOnSegment(a, b, c) {
  let d = pointSub(c, b),
    e = d.x * d.x + d.y * d.y,
    f = e < 1e-6 ? 0 : Math.min(1, Math.max(0, ((a.x - b.x) * d.x + (a.y - b.y) * d.y) / e));
  return {
    point: {
      x: b.x + d.x * f,
      y: b.y + d.y * f
    },
    t: f
  };
}
// Index of the segment of a polyline closest to a point, optionally restricted to one axis and to an index range; -1 when none
function nearestSegmentIndex(a, b, c = null, d = 0, e = a.length - 1) {
  let f = -1,
    g = 1 / 0;
  for (let h = d; h < e; h++) {
    let d = a[h],
      e = a[h + 1];
    if (null !== c && segmentAxisOf(d, e) !== c) continue;
    let i = pointDistance(b, projectPointOnSegment(b, d, e).point);
    i < g - 1e-6 && (f = h, g = i);
  }
  return f;
}
// Notes where a handle point sits along a route: nearest segment index, parameter t and the offset from the projected point
export function routeAnchorOf(a, b) {
  let c = Math.max(0, nearestSegmentIndex(b, a)),
    d = b[c],
    e = b[c + 1];
  if (!d || !e) return {
    index: 0,
    t: 0,
    offset: d ? pointSub(a, d) : {
      x: 0,
      y: 0
    }
  };
  let {
    point: f,
    t: g
  } = projectPointOnSegment(a, d, e);
  return {
    index: c,
    t: g,
    offset: pointSub(a, f)
  };
}
// Places a route anchor on a new set of route points (matching the segment by head/tail prefixes and axis when the point count changed) and re-applies its offset
export function routeAnchorResolve(a, b, c) {
  let d = b[a.index],
    e = b[a.index + 1];
  if (!d || !e) return pointAdd(c[0] ?? {
    x: 0,
    y: 0
  }, a.offset);
  let f = {
      x: d.x + (e.x - d.x) * a.t,
      y: d.y + (e.y - d.y) * a.t
    },
    g = function (a, b, c, d) {
      if (a.length === b.length) return c;
      let {
        head: e,
        tail: f
      } = function (a, b) {
        let c = Math.min(a.length, b.length),
          d = 0;
        for (; d < c && 0.001 > pointDistance(a[d], b[d]);) d++;
        let e = 0;
        for (; e < c - d && 0.001 > pointDistance(a[a.length - 1 - e], b[b.length - 1 - e]);) e++;
        return {
          head: d,
          tail: e
        };
      }(a, b);
      if (c + 1 < e) return c;
      if (c >= a.length - f) return c + b.length - a.length;
      let g = segmentAxisOf(a[c], a[c + 1]),
        h = Math.max(0, e - 1),
        i = Math.min(b.length - 1, b.length - f),
        j = nearestSegmentIndex(b, d, g, h, i);
      return j >= 0 ? j : Math.max(0, nearestSegmentIndex(b, d, null, h, i));
    }(b, c, a.index, f),
    h = c[g],
    i = c[g + 1];
  return h && i ? pointAdd({
    x: h.x + (i.x - h.x) * a.t,
    y: h.y + (i.y - h.y) * a.t
  }, a.offset) : pointAdd(f, a.offset);
}
// The point of a polyline closest to a given point (falls back to the first point or the point itself)
export function nearestPointOnRoute(a, b) {
  let c = nearestSegmentIndex(a, b),
    d = a[c],
    e = a[c + 1];
  return d && e ? projectPointOnSegment(b, d, e).point : a[0] ? pointOf(a[0]) : pointOf(b);
}
// Finds a RouteSegment in a points list by matching its start and end (0.5px), else the segment nearest a point on the given axis
function segmentIndexIn(a, b, c, d) {
  for (let c = 1; c < a.length; c++) if (0.5 > pointDistance(a[c - 1], b.start) && 0.5 > pointDistance(a[c], b.end)) return c - 1;
  return nearestSegmentIndex(a, c, d);
}
// The public diagram-ui/paths `moveSegment(drag, segment)`: the smoothStep with the dragged segment's corners moved across its axis, end stubs kept clear of the markers (null when not a smoothStep segment)
export function moveSegment(a, b) {
  let {
    path: c,
    points: d,
    start: e,
    at: f
  } = a;
  if ("smoothStep" !== c.type || !b.axis) return null;
  let g = segmentIndexIn(d, b, e, b.axis);
  return g < 0 ? null : function (a, b, c, d, e = {}) {
    if ("polyline" === a.type) {
      let c = a.points.map(pointOf);
      if ("point" === b.kind) {
        let a = c[b.index];
        a && (c[b.index] = pointAdd(a, d));
      } else "insert" === b.kind && c.splice(b.index, 0, pointAdd(b.point, d));
      return pathWithPoints(a, c);
    }
    return "smoothStep" !== a.type || "segment" !== b.kind ? a : pathWithPoints(a, function (a, b, c, d, e) {
      let f = b.index,
        g = c.length - 1,
        h = Math.max(0, a ?? 16),
        i = h + Math.max(0, e.start ?? 0),
        j = h + Math.max(0, e.end ?? 0),
        k = "x" === b.axis ? {
          x: d.x,
          y: 0
        } : {
          x: 0,
          y: d.y
        },
        l = (a, b, c) => {
          var d;
          let e,
            f = (d = Math.min(c, pointDistance(a, b)), (e = pointNormalize(pointSub(b, a))) ? pointAdd(a, pointScale(e, d)) : a);
          return {
            at: f,
            moved: pointAdd(f, k),
            pinned: pointDistance(a, b) > c + 1e-6
          };
        },
        m = [];
      if (0 === f && g >= 1) {
        let {
          at: a,
          moved: b,
          pinned: d
        } = l(c[0], c[1], i);
        m.push(...(d ? [a, b] : [b]));
      }
      for (let a = 1; a < g; a++) {
        var n, o, p;
        let b = c[a];
        (1 === a || a === g - 1) && (n = c[a - 1], o = b, p = c[a + 1], n && p && -1e-6 > pointDot(pointSub(o, n), pointSub(p, o))) || m.push(a === f || a === f + 1 ? pointAdd(b, k) : pointOf(b));
      }
      if (f === g - 1 && g >= 1) {
        let {
          at: a,
          moved: b,
          pinned: d
        } = l(c[g], c[g - 1], j);
        m.push(...(d ? [b, a] : [b]));
      }
      var q = m;
      let r = [];
      for (let a of q) {
        let b = r[r.length - 1];
        (!b || pointDistance(b, a) > 1e-6) && r.push(a);
      }
      return r;
    }(a.offset, b, c, d, e));
  }(c, {
    kind: "segment",
    index: g,
    axis: b.axis,
    point: e
  }, d, pointSub(f, e), a.markers);
}
// The public diagram-ui/paths `removeSegment(remove, segment)`: the smoothStep without the points lying on that segment; null when nothing changes
export function removeSegment(a, b) {
  let {
    path: c,
    points: d,
    at: e
  } = a;
  if ("smoothStep" !== c.type || !b.axis) return null;
  let f = segmentIndexIn(d, b, e, b.axis);
  return f < 0 ? null : function (a, b, c) {
    if ("polyline" === a.type) return "point" === b.kind && a.points[b.index] ? pathWithPoints(a, a.points.filter((a, c) => c !== b.index).map(pointOf)) : null;
    if ("smoothStep" !== a.type || "segment" !== b.kind || !a.points?.length) return null;
    let d = c[b.index],
      e = c[b.index + 1];
    if (!d || !e) return null;
    let f = a.points,
      g = f.filter((a, b) => !pointOnAxisSegment(function (a, b, c) {
        let d = a[b],
          e = c.length - 1,
          f = 0 === b;
        if (!f && b !== a.length - 1) return d;
        let g = a[f ? 1 : b - 1],
          h = c[f ? 0 : e],
          i = c[f ? 1 : e - 1],
          j = c[f ? 2 : e - 2];
        if (!g || !h || !i) return d;
        let k = (a, b) => 1e-6 > Math.abs(a - b),
          l = k(d.x, g.x);
        if (l === k(d.y, g.y)) return d;
        let m = a => l ? k(a.x, d.x) : k(a.y, d.y),
          n = (g.x - i.x) * (i.x - h.x) + (g.y - i.y) * (i.y - h.y) > 0;
        if (j && m(j) && !m(i) && n) return j;
        let o = l ? {
          x: d.x,
          y: h.y
        } : {
          x: h.x,
          y: d.y
        };
        return pointOnAxisSegment(o, i, h, 1e-6) ? o : c.some((a, b) => b > 0 && pointOnAxisSegment(d, c[b - 1], a, 1e-6)) ? d : (l ? k(i.x, h.x) && k(i.y, g.y) : k(i.y, h.y) && k(i.x, g.x)) ? i : m(h) ? h : d;
      }(f, b, c), d, e, 1e-6)).map(pointOf);
    return g.length === f.length ? null : pathWithPoints(a, g);
  }(c, {
    kind: "segment",
    index: f,
    axis: b.axis,
    point: e
  }, d);
}
// The public diagram-ui/paths `insertPoint(drag, segment)`: the polyline with a point at drag.at inserted between the segment's ends
export function insertPoint(a, b) {
  let {
    path: c,
    points: d,
    start: e,
    at: f
  } = a;
  if ("polyline" !== c.type) return null;
  let g = segmentIndexIn(d, b, e, null);
  if (g < 0) return null;
  let h = c.points.map(pointOf);
  return h.splice(g, 0, pointOf(f)), {
    ...c,
    points: h
  };
}
// Index of a point in a points list by exact match (0.001px), else the point nearest a fallback point
function pointIndexIn(a, b, c) {
  let d = a.findIndex(a => 0.001 > pointDistance(a, b));
  if (d >= 0) return d;
  let e = -1,
    f = 1 / 0;
  for (let [b, d] of a.entries()) {
    let a = pointDistance(d, c);
    a < f && (e = b, f = a);
  }
  return e;
}
// The `points` of a polyline, smoothStep or custom path; undefined for other types
let routablePathPointsOf = a => "polyline" === a.type || "smoothStep" === a.type || "custom" === a.type ? a.points : undefined;
// PathPointHandle's default onMove: the path with the matching point replaced by drag.at
export function movePathPoint(a, b) {
  let c = routablePathPointsOf(a.path);
  if (!c?.length) return null;
  let d = pointIndexIn(c, b, a.start);
  return {
    ...a.path,
    points: c.map((b, c) => c === d ? pointOf(a.at) : pointOf(b))
  };
}
// PathPointHandle's default onRemove: the path without the matching point
export function removePathPoint(a, b) {
  let c = routablePathPointsOf(a.path);
  if (!c?.length) return null;
  let d = pointIndexIn(c, b, a.at);
  return {
    ...a.path,
    points: c.filter((a, b) => b !== d).map(pointOf)
  };
}
// Copies a path config with new points
function pathWithPoints(a, b) {
  return {
    ...a,
    points: b
  };
}
// Strips the edge end keys (fromAnchor, toAnchor, fromGap, toGap) the edge merges into its path, giving the public PathConfig
export function pathWithoutEnds(a) {
  let {
    fromAnchor: b,
    toAnchor: c,
    fromGap: d,
    toGap: e,
    ...f
  } = a;
  return f;
}
// True when point a lies on the axis-aligned segment b-c (same x or same y, within tolerance) and between its ends
function pointOnAxisSegment(a, b, c, d) {
  let e = Math.abs(a.x - b.x) <= d && Math.abs(a.x - c.x) <= d,
    f = Math.abs(a.y - b.y) <= d && Math.abs(a.y - c.y) <= d;
  return e ? withinRange(a.y, b.y, c.y, d) : !!f && withinRange(a.x, b.x, c.x, d);
}
// True when a is between b and c, widened by tolerance
function withinRange(a, b, c, d) {
  return a >= Math.min(b, c) - d && a <= Math.max(b, c) + d;
}
// The public diagram-ui/paths `simplifyWaypoints(request, { tolerance })`: drops points within tolerance of the previous point or the ends and collinear points (smoothStep: only when all three share an x or y); other path types return unchanged
export function simplifyWaypoints(a, b = {}) {
  let {
    path: c,
    ends: d
  } = a;
  if ("polyline" !== c.type && "smoothStep" !== c.type) return c;
  let e = Math.max(0, b.tolerance ?? 1),
    f = "smoothStep" === c.type,
    g = c.points ?? [],
    h = f ? Math.max(0, c.offset ?? 16) : 0,
    i = (a, b, c) => !!a && !!b && pointDistance(a, c) < h && (1e-6 > Math.abs(a.x - b.x) || 1e-6 > Math.abs(a.y - b.y)),
    j = i(g[0], g[1], d.from),
    k = i(g.at(-1), g.at(-2), d.to),
    l = a => j && a === g[0] || k && a === g.at(-1),
    m = [],
    n = d.from;
  for (let a of g) (!(pointDistance(a, n) <= e) || j && a === g[0]) && (m.push(a), n = a);
  for (; m.length > 0 && !(k && m.at(-1) === g.at(-1)) && pointDistance(m[m.length - 1], d.to) <= e;) m.pop();
  let o = [];
  for (let a = 0; a < m.length; a++) {
    let b = m[a],
      c = o[o.length - 1] ?? d.from,
      g = m[a + 1] ?? d.to;
    (!(f ? pointOnAxisSegment(b, c, g, e) : function (a, b, c, d) {
      let e = pointDistance(b, c);
      if (e < 1e-6) return pointDistance(a, b) <= d;
      let f = ((a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)) / (e * e);
      return !(f < 0) && !(f > 1) && Math.abs((c.x - b.x) * (b.y - a.y) - (b.x - a.x) * (c.y - b.y)) / e <= d;
    }(b, c, g, e)) || l(b)) && o.push(pointOf(b));
  }
  if (f && 0 === o.length) {
    let {
      points: a,
      ...b
    } = c;
    return b;
  }
  return {
    ...c,
    points: o
  };
}

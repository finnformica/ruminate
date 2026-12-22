// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import { appendRoundedPolyline, pointDistance } from "../motion/path-geometry"
import { isFreeEndGeometry } from "./path-config"

// Points -> [M, L/Q...] with rounded corners of a radius
export function pointsToSegments(a, b) {
  let c = a[0];
  if (!c) return [];
  let d = [{
    type: "M",
    x: c.x,
    y: c.y
  }];
  return appendRoundedPolyline(d, c, a.slice(1), b), d;
}
// The end point of a segment
export function segmentEndPoint(a) {
  return {
    x: a.x,
    y: a.y
  };
}
// Calls a custom path's route with its PathContext (from, to, fromNode, toNode, points, params)
export function runCustomRoute(a, b, c) {
  return a.route({
    from: resolvedEndOf(b),
    to: resolvedEndOf(c),
    fromNode: isFreeEndGeometry(b.node) ? null : b.node,
    toNode: isFreeEndGeometry(c.node) ? null : c.node,
    points: a.points ?? [],
    ...(a.params ? {
      params: a.params
    } : {})
  });
}
// ResolvedEnd for a custom route: the origin point with the border normal when cut, else the end
export function resolvedEndOf({
  cut: a,
  point: b,
  end: c
}) {
  return a ? {
    point: b,
    normal: c.normal
  } : c;
}
// { h, v }: a line between two points is horizontal / vertical (0.01 px)
function axisFlagsOf(a, b) {
  return {
    h: 0.01 >= Math.abs(a.y - b.y),
    v: 0.01 >= Math.abs(a.x - b.x)
  };
}
// Cost of matching two lines when a points transition pairs old and new points: 0 same, 1e6 one differs, 1e9 horizontal <-> vertical
export function orientationMismatchCost(a, b, c, d) {
  let e = axisFlagsOf(a, b),
    f = axisFlagsOf(c, d);
  return e.h && e.v || f.h && f.v ? 0 : e.h && f.v || e.v && f.h ? 1e9 : 1e6 * (e.h !== f.h || e.v !== f.v);
}
// Points between from and to at t (new points grow out of the last known), dropping near-duplicates unless told not to
export function interpolatePoints(a, b, c, d = true) {
  let e = [];
  for (let f = 0; f < b.length; f++) {
    let g = a[f] ?? b[f],
      h = b[f],
      i = 1 === c ? {
        ...h
      } : {
        x: g.x + (h.x - g.x) * c,
        y: g.y + (h.y - g.y) * c
      },
      j = e[e.length - 1];
    (!d || !j || pointDistance(j, i) > 1e-6) && e.push(i);
  }
  return e;
}
// Number to 3 decimals for path data, no -0
function formatPathNumber(a) {
  let b = Math.round(1e3 * a) / 1e3;
  return String(0 === b ? 0 : b);
}
// Segments -> SVG path `d` string
export function segmentsToPathData(a) {
  let b = "";
  for (let c of a) switch (c.type) {
    case "M":
    case "L":
      b += `${c.type}${formatPathNumber(c.x)} ${formatPathNumber(c.y)}`;
      break;
    case "Q":
      b += `Q${formatPathNumber(c.x1)} ${formatPathNumber(c.y1)} ${formatPathNumber(c.x)} ${formatPathNumber(c.y)}`;
      break;
    case "C":
      b += `C${formatPathNumber(c.x1)} ${formatPathNumber(c.y1)} ${formatPathNumber(c.x2)} ${formatPathNumber(c.y2)} ${formatPathNumber(c.x)} ${formatPathNumber(c.y)}`;
      break;
    case "A":
      b += `A${formatPathNumber(c.rx)} ${formatPathNumber(c.ry)} ${formatPathNumber(c.rotation)} ${+!!c.largeArc} ${+!!c.sweep} ${formatPathNumber(c.x)} ${formatPathNumber(c.y)}`;
  }
  return b;
}
// console.warn for an invalid path option (dev warning)
export function warnInvalidPath(a) {
  console.warn(a);
}
// edgeEndProps('from' | 'to', anchor, gap, point) -> { fromPoint, fromAnchor, fromGap } style object for the edge's snapshot/handles
export function edgeEndProps(a, b, c, d) {
  let e = {};
  return d && (e[`${a}Point`] = {
    x: d.x,
    y: d.y
  }), b && (e[`${a}Anchor`] = {
    ...b
  }), undefined !== c && (e[`${a}Gap`] = c), e;
}
// An edge end given as an object (a free point) rather than an id
export function isPointEnd(a) {
  return "object" == typeof a && null !== a;
}
// x and y are finite
export function isFinitePoint(a) {
  return Number.isFinite(a.x) && Number.isFinite(a.y);
}

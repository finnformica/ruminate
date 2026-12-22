// Ported from diagram-ui's docs-site bundle (module 40663). See README.md.
import { pointNormalize } from "../motion/path-geometry"
import { outlineSegmentsOf } from "./shape-outlines"
import { diamondGeometry, ellipseGeometry, pillGeometry, rectGeometry, roundedRectGeometry } from "./shape-primitives"

// { x: 1, y: 0 }: the outward normal returned when none can be computed
export let DEFAULT_NORMAL = {
  x: 1,
  y: 0
};
// shapeGeometryOf(spec: ShapeSpec): the CustomShape-like geometry for the spec's kind; an unknown kind (triangle, star, cylinder, heart) builds one from its outline polygon (export j)
export function shapeGeometryOf(a) {
  switch (a.kind) {
    case "rect":
      return rectGeometry;
    case "roundedRect":
      return roundedRectGeometry(a.radius);
    case "ellipse":
      return ellipseGeometry;
    case "diamond":
      return diamondGeometry;
    case "pill":
      return pillGeometry;
    case "custom":
      return a.shape;
    default:
      var b;
      return b = a.kind, {
        intersect(a, c, d) {
          let e = {
            x: d.x - c.x,
            y: d.y - c.y
          };
          if (!pointNormalize(e)) return null;
          if (a.width <= 0 || a.height <= 0) return rectGeometry.intersect(a, c, d);
          let f = (c.x - a.x) / a.width,
            g = (c.y - a.y) / a.height,
            h = e.x / a.width,
            i = e.y / a.height,
            j = 1 / 0,
            k = 0,
            l = false;
          for (let {
            a,
            b: c
          } of outlineSegmentsOf(b)) {
            let b = c.x - a.x,
              d = c.y - a.y,
              e = h * d - i * b;
            if (0 === e) continue;
            let m = ((a.x - f) * d - (a.y - g) * b) / e,
              n = ((a.x - f) * i - (a.y - g) * h) / e;
            m < 0 || n < -1e-9 || n > 1 + 1e-9 || (m < j && (j = m, l = e > 0), k = Math.max(k, m));
          }
          if (1 / 0 === j) return null;
          let m = l ? k : j;
          return {
            x: c.x + e.x * m,
            y: c.y + e.y * m
          };
        },
        normal: (a, c) => a.width > 0 && a.height > 0 ? function (a, b, c) {
          let {
            cx: d,
            cy: e,
            a: f,
            h: g
          } = halfExtentsOf(b);
          if ("triangle" === a) return nearestSidesNormal(outlineSegmentsOf(a).map(a => {
            let d = pointNormalize({
                x: (a.b.y - a.a.y) * b.height,
                y: (a.a.x - a.b.x) * b.width
              }),
              e = c.x - b.x - a.a.x * b.width,
              f = c.y - b.y - a.a.y * b.height;
            return {
              d: Math.abs(e * d.x + f * d.y),
              n: d
            };
          }));
          if ("cylinder" === a) {
            let a = 2 * g * 0.12,
              b = Math.sign(c.y - e) * Math.max(0, Math.abs(c.y - e) - (g - a));
            return 0 === b ? {
              x: c.x < d ? -1 : 1,
              y: 0
            } : pointNormalize({
              x: (c.x - d) / (f * f),
              y: b / (a * a)
            }) ?? DEFAULT_NORMAL;
          }
          return pointNormalize({
            x: c.x - d,
            y: c.y - e
          }) ?? DEFAULT_NORMAL;
        }(b, a, c) : rectNormalAt(a, c),
        pointAt(a, c) {
          let d = outlineSegmentsOf(b).map(({
              a: b,
              b: c
            }) => ({
              a: b,
              end: c,
              length: Math.hypot((c.x - b.x) * a.width, (c.y - b.y) * a.height)
            })),
            e = wrapUnit(c) * d.reduce((a, b) => a + b.length, 0),
            {
              a: f,
              end: g,
              length: h
            } = d.find(({
              length: a
            }) => e <= a || (e -= a, false)) ?? {
              ...d[0],
              length: 0
            },
            i = h > 0 ? e / h : 0;
          return {
            x: a.x + (f.x + (g.x - f.x) * i) * a.width,
            y: a.y + (f.y + (g.y - f.y) * i) * a.height
          };
        }
      };
  }
}
// halfExtentsOf(rect): { cx, cy, a: width/2, h: height/2 }
export function halfExtentsOf(a) {
  return {
    cx: a.x + a.width / 2,
    cy: a.y + a.height / 2,
    a: a.width / 2,
    h: a.height / 2
  };
}
// rayHitParam(tEnter, tLeave): the ray parameter to use, tEnter when >= 0 (from outside) else tLeave when >= 0 (from inside), null when the ray misses
export function rayHitParam(a, b) {
  return a <= b ? a >= 0 ? a : b >= 0 ? b : null : null;
}
// wrapUnit(t): t modulo 1 in [0, 1), with 1 mapping to 0 (outline parameter)
export function wrapUnit(a) {
  let b = a - Math.floor(a);
  return 1 === b ? 0 : b;
}
// nearestSidesNormal([{ d, n }]): sums the normals of every side tied for the smallest distance, normalised (so a corner gets the diagonal)
export function nearestSidesNormal(a) {
  let b = 1 / 0;
  for (let c of a) b = Math.min(b, c.d);
  let c = 0,
    d = 0;
  for (let e of a) e.d - b <= 1e-9 * Math.max(1, Math.abs(b)) && (c += e.n.x, d += e.n.y);
  return pointNormalize({
    x: c,
    y: d
  }) ?? DEFAULT_NORMAL;
}
// rayRectParams(rect, origin, dir): slab test, [tEnter, tLeave] of the ray against the rect; [1, 0] when it misses on a flat axis
export function rayRectParams(a, b, c) {
  let d = -1 / 0,
    e = 1 / 0;
  for (let [f, g, h, i] of [[b.x, c.x, a.x, a.x + a.width], [b.y, c.y, a.y, a.y + a.height]]) {
    if (1e-15 > Math.abs(g)) {
      if (f < h || f > i) return [1, 0];
      continue;
    }
    let a = (h - f) / g,
      b = (i - f) / g;
    a > b && ([a, b] = [b, a]), d = Math.max(d, a), e = Math.min(e, b);
  }
  return [d, e];
}
// rectNormalAt(rect, point): outward normal of a rect at a point (towards the point when it is outside, nearest side(s) when on/inside)
export function rectNormalAt(a, b) {
  let c = a.x + a.width,
    d = a.y + a.height,
    e = 1e-9 * Math.max(1, a.width, a.height);
  if (b.x < a.x - e || b.x > c + e || b.y < a.y - e || b.y > d + e) {
    let e = {
      x: Math.min(Math.max(b.x, a.x), c),
      y: Math.min(Math.max(b.y, a.y), d)
    };
    return pointNormalize({
      x: b.x - e.x,
      y: b.y - e.y
    }) ?? DEFAULT_NORMAL;
  }
  return nearestSidesNormal([{
    d: Math.abs(b.x - a.x),
    n: {
      x: -1,
      y: 0
    }
  }, {
    d: Math.abs(c - b.x),
    n: {
      x: 1,
      y: 0
    }
  }, {
    d: Math.abs(b.y - a.y),
    n: {
      x: 0,
      y: -1
    }
  }, {
    d: Math.abs(d - b.y),
    n: {
      x: 0,
      y: 1
    }
  }]);
}

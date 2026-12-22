// Ported from diagram-ui's docs-site bundle (module 40663). See README.md.
import { pointNormalize } from "../motion/path-geometry"
import { DEFAULT_NORMAL, halfExtentsOf, nearestSidesNormal, rayHitParam, rayRectParams, rectNormalAt, wrapUnit } from "./shape-geometry"
import { numberOrDefault } from "../util/number-guards"

// the rect() shape's geometry: slab intersection, rectNormalAt, pointAt via roundedRectPointAt with radius 0
export let rectGeometry = {
  intersect(a, b, c) {
    let d = {
      x: c.x - b.x,
      y: c.y - b.y
    };
    if (!pointNormalize(d)) return null;
    let e = rayHitParam(...rayRectParams(a, b, d));
    return null === e ? null : {
      x: b.x + d.x * e,
      y: b.y + d.y * e
    };
  },
  normal: rectNormalAt,
  pointAt: (a, b) => roundedRectPointAt(a, 0, b)
};
// clampCornerRadius(rect, radius): the radius as a finite number, at most half the width and height
function clampCornerRadius(a, b) {
  return Math.max(0, Math.min(numberOrDefault(b, "finite", 0, ""), a.width / 2, a.height / 2));
}
// cornerArcCentreOf(rect, radius, point): the centre of the corner arc the point lies in, null when the point is in a straight-side zone or radius <= 0
function cornerArcCentreOf(a, b, c) {
  if (b <= 0) return null;
  let {
      cx: d,
      cy: e,
      a: f,
      h: g
    } = halfExtentsOf(a),
    h = c.x - d,
    i = c.y - e;
  return Math.abs(h) <= f - b || Math.abs(i) <= g - b ? null : {
    x: d + Math.sign(h) * (f - b),
    y: e + Math.sign(i) * (g - b)
  };
}
// roundedRectGeometry(radius): the roundedRect(radius) shape's geometry; intersects the box then re-solves against the corner circle when the hit is in a corner
export function roundedRectGeometry(a) {
  return {
    intersect(b, c, d) {
      let e = {
        x: d.x - c.x,
        y: d.y - c.y
      };
      if (!pointNormalize(e)) return null;
      let [f, g] = rayRectParams(b, c, e),
        h = rayHitParam(f, g);
      if (null === h) return null;
      let i = {
          x: c.x + e.x * h,
          y: c.y + e.y * h
        },
        j = clampCornerRadius(b, a),
        k = cornerArcCentreOf(b, j, i);
      if (!k) return i;
      let l = c.x - k.x,
        m = c.y - k.y,
        n = e.x * e.x + e.y * e.y,
        o = 2 * (l * e.x + m * e.y),
        p = o * o - 4 * n * (l * l + m * m - j * j);
      if (p < 0) return null;
      let q = Math.sqrt(p),
        r = h === f ? (-o - q) / (2 * n) : (-o + q) / (2 * n);
      return {
        x: c.x + e.x * r,
        y: c.y + e.y * r
      };
    },
    normal(b, c) {
      let d = clampCornerRadius(b, a),
        e = cornerArcCentreOf(b, d, c);
      return e ? pointNormalize({
        x: c.x - e.x,
        y: c.y - e.y
      }) ?? rectNormalAt(b, c) : rectNormalAt(b, c);
    },
    pointAt: (b, c) => roundedRectPointAt(b, clampCornerRadius(b, a), c)
  };
}
// the pill() shape: roundedRectGeometry(Number.MAX_VALUE), so the radius clamps to half the smaller side
export let pillGeometry = roundedRectGeometry(Number.MAX_VALUE);
// roundedRectPointAt(rect, radius, t): the point t (0-1) of the way round a rounded rect, starting at the top middle going clockwise, by arc length over its 9 segments
function roundedRectPointAt(a, b, c) {
  let {
      cx: d,
      cy: e,
      a: f,
      h: g
    } = halfExtentsOf(a),
    h = 2 * (f - b),
    i = 2 * (g - b),
    j = Math.PI / 2 * b,
    k = [{
      len: h / 2,
      at: a => ({
        x: d + h / 2 * a,
        y: e - g
      })
    }, {
      len: j,
      at: a => l(d + f - b, e - g + b, -Math.PI / 2 + a * Math.PI / 2)
    }, {
      len: i,
      at: a => ({
        x: d + f,
        y: e - g + b + a * i
      })
    }, {
      len: j,
      at: a => l(d + f - b, e + g - b, a * Math.PI / 2)
    }, {
      len: h,
      at: a => ({
        x: d + f - b - a * h,
        y: e + g
      })
    }, {
      len: j,
      at: a => l(d - f + b, e + g - b, Math.PI / 2 + a * Math.PI / 2)
    }, {
      len: i,
      at: a => ({
        x: d - f,
        y: e + g - b - a * i
      })
    }, {
      len: j,
      at: a => l(d - f + b, e - g + b, Math.PI + a * Math.PI / 2)
    }, {
      len: h / 2,
      at: a => ({
        x: d - f + b + h / 2 * a,
        y: e - g
      })
    }];
  function l(a, c, d) {
    return {
      x: a + b * Math.cos(d),
      y: c + b * Math.sin(d)
    };
  }
  let m = k.reduce((a, b) => a + b.len, 0);
  if (m <= 0) return {
    x: d,
    y: e
  };
  let n = wrapUnit(c) * m;
  for (let a of k) {
    if (n <= a.len && a.len > 0) return a.at(n / a.len);
    n -= a.len;
  }
  return {
    x: d,
    y: e - g
  };
}
// memo of the last ellipse's cumulative arc-length table (257 entries) keyed by its half axes
export let ellipseArcTableCache = null,
  ellipseGeometry = {
    intersect(a, b, c) {
      let {
          cx: d,
          cy: e,
          a: f,
          h: g
        } = halfExtentsOf(a),
        h = {
          x: c.x - b.x,
          y: c.y - b.y
        };
      if (!pointNormalize(h)) return null;
      if (f <= 0 || g <= 0) return rectGeometry.intersect(a, b, c);
      let i = (b.x - d) / f,
        j = (b.y - e) / g,
        k = h.x / f,
        l = h.y / g,
        m = k * k + l * l,
        n = 2 * (i * k + j * l),
        o = n * n - 4 * m * (i * i + j * j - 1);
      if (o < 0) return null;
      let p = Math.sqrt(o),
        q = rayHitParam((-n - p) / (2 * m), (-n + p) / (2 * m));
      return null === q ? null : {
        x: b.x + h.x * q,
        y: b.y + h.y * q
      };
    },
    normal(a, b) {
      let {
        cx: c,
        cy: d,
        a: e,
        h: f
      } = halfExtentsOf(a);
      return e <= 0 || f <= 0 ? rectNormalAt(a, b) : pointNormalize({
        x: (b.x - c) / (e * e),
        y: (b.y - d) / (f * f)
      }) ?? DEFAULT_NORMAL;
    },
    pointAt(a, b) {
      let {
          cx: c,
          cy: d,
          a: e,
          h: f
        } = halfExtentsOf(a),
        g = function (a, b) {
          if (ellipseArcTableCache && ellipseArcTableCache.a === a && ellipseArcTableCache.h === b) return ellipseArcTableCache.table;
          let c = new Float64Array(257),
            d = {
              x: 0,
              y: -b
            };
          for (let e = 1; e <= 256; e++) {
            let f = e / 256 * 2 * Math.PI,
              g = {
                x: a * Math.sin(f),
                y: -b * Math.cos(f)
              };
            c[e] = (c[e - 1] ?? 0) + Math.hypot(g.x - d.x, g.y - d.y), d = g;
          }
          return ellipseArcTableCache = {
            a,
            h: b,
            table: c
          }, c;
        }(e, f),
        h = g[256] ?? 0,
        i = wrapUnit(b) * h,
        j = 0,
        k = 256;
      for (; k - j > 1;) {
        let a = j + k >> 1;
        (g[a] ?? 0) <= i ? j = a : k = a;
      }
      let l = g[j] ?? 0,
        m = (g[k] ?? 0) - l,
        n = (j + (m > 0 ? (i - l) / m : 0)) / 256 * 2 * Math.PI;
      return {
        x: c + e * Math.sin(n),
        y: d - f * Math.cos(n)
      };
    }
  };
// diamondHalfPlanesOf(a, h): the four sides of a diamond with half axes a, h as { n: unit normal, k: offset } half-planes
function diamondHalfPlanesOf(a, b) {
  let c = Math.hypot(a, b);
  return [{
    n: {
      x: b / c,
      y: -a / c
    },
    k: a * b / c
  }, {
    n: {
      x: b / c,
      y: a / c
    },
    k: a * b / c
  }, {
    n: {
      x: -b / c,
      y: a / c
    },
    k: a * b / c
  }, {
    n: {
      x: -b / c,
      y: -a / c
    },
    k: a * b / c
  }];
}
// the diamond() shape's geometry: half-plane clipping for intersect, nearest side normal, pointAt linear between its four corners
export let diamondGeometry = {
    intersect(a, b, c) {
      let {
          cx: d,
          cy: e,
          a: f,
          h: g
        } = halfExtentsOf(a),
        h = {
          x: c.x - b.x,
          y: c.y - b.y
        };
      if (!pointNormalize(h)) return null;
      if (f <= 0 || g <= 0) return rectGeometry.intersect(a, b, c);
      let i = {
          x: b.x - d,
          y: b.y - e
        },
        j = -1 / 0,
        k = 1 / 0;
      for (let {
        n: a,
        k: b
      } of diamondHalfPlanesOf(f, g)) {
        let c = a.x * h.x + a.y * h.y,
          d = b - (a.x * i.x + a.y * i.y);
        if (1e-15 > Math.abs(c)) {
          if (d < 0) return null;
          continue;
        }
        let e = d / c;
        c > 0 ? k = Math.min(k, e) : j = Math.max(j, e);
      }
      let l = rayHitParam(j, k);
      return null === l ? null : {
        x: b.x + h.x * l,
        y: b.y + h.y * l
      };
    },
    normal(a, b) {
      let {
        cx: c,
        cy: d,
        a: e,
        h: f
      } = halfExtentsOf(a);
      if (e <= 0 || f <= 0) return rectNormalAt(a, b);
      let g = {
        x: b.x - c,
        y: b.y - d
      };
      return nearestSidesNormal(diamondHalfPlanesOf(e, f).map(({
        n: a,
        k: b
      }) => ({
        d: Math.abs(b - (a.x * g.x + a.y * g.y)),
        n: a
      })));
    },
    pointAt(a, b) {
      let {
          cx: c,
          cy: d,
          a: e,
          h: f
        } = halfExtentsOf(a),
        g = [{
          x: c,
          y: d - f
        }, {
          x: c + e,
          y: d
        }, {
          x: c,
          y: d + f
        }, {
          x: c - e,
          y: d
        }],
        h = 4 * wrapUnit(b),
        i = Math.min(3, Math.floor(h)),
        j = h - i,
        k = g[i] ?? g[0],
        l = g[(i + 1) % 4] ?? g[0];
      return k && l ? {
        x: k.x + (l.x - k.x) * j,
        y: k.y + (l.y - k.y) * j
      } : {
        x: c,
        y: d
      };
    }
  },
  SHAPE_OUTLINES = {
    triangle: [[50, 0], [100, 100], [0, 100]],
    star: [[50, 0], [65.45, 32.92], [100, 38.2], [75, 63.82], [80.9, 100], [50, 82.92], [19.1, 100], [25, 63.82], [0, 38.2], [34.55, 32.92]],
    cylinder: [[50, 0], [77.61, 0, 100, 5.37, 100, 12], [100, 88], [100, 94.63, 77.61, 100, 50, 100], [22.39, 100, 0, 94.63, 0, 88], [0, 12], [0, 5.37, 22.39, 0, 50, 0]],
    heart: [[50, 18], [57, 4, 66, 0, 74, 0], [89, 0, 100, 12, 100, 30], [100, 55, 72, 80, 50, 100], [28, 80, 0, 55, 0, 30], [0, 12, 11, 0, 26, 0], [34, 0, 43, 4, 50, 18]]
  },
  outlineSegmentsCache = new Map();

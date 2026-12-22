// Ported from diagram-ui's docs-site bundle (module 19156). See README.md.
// SVG arc (endpoint form) to centre form: cx, cy, rx, ry, cos, sin, start angle, sweep angle; null when degenerate
export function arcCenterOf(a, b) {
  let c = Math.abs(b.rx),
    d = Math.abs(b.ry);
  if (0 === c || 0 === d || a.x === b.x && a.y === b.y) return null;
  let e = b.rotation * Math.PI / 180,
    f = Math.cos(e),
    g = Math.sin(e),
    h = (a.x - b.x) / 2,
    i = (a.y - b.y) / 2,
    j = f * h + g * i,
    k = -g * h + f * i,
    l = j * j / (c * c) + k * k / (d * d);
  l > 1 && (c *= Math.sqrt(l), d *= Math.sqrt(l));
  let m = c * c * d * d - c * c * k * k - d * d * j * j,
    n = c * c * k * k + d * d * j * j,
    o = (b.largeArc === b.sweep ? -1 : 1) * Math.sqrt(Math.max(0, m / n)),
    p = o * c * k / d,
    q = -o * d * j / c,
    r = (a, b, c, d) => Math.atan2(a * d - b * c, a * c + b * d),
    s = r(1, 0, (j - p) / c, (k - q) / d),
    t = r((j - p) / c, (k - q) / d, (-j - p) / c, (-k - q) / d);
  return !b.sweep && t > 0 && (t -= 2 * Math.PI), b.sweep && t < 0 && (t += 2 * Math.PI), {
    cx: f * p - g * q + (a.x + b.x) / 2,
    cy: g * p + f * q + (a.y + b.y) / 2,
    rx: c,
    ry: d,
    cos: f,
    sin: g,
    start: s,
    sweep: t
  };
}
// Point on a centre-form arc at an angle
export function arcPointAt(a, b) {
  let c = a.rx * Math.cos(b),
    d = a.ry * Math.sin(b);
  return {
    x: a.cos * c - a.sin * d + a.cx,
    y: a.sin * c + a.cos * d + a.cy
  };
}
// Tangent direction of a centre-form arc at an angle, following its sweep
export function arcTangentAt(a, b) {
  let c = a.sweep < 0 ? -1 : 1,
    d = -a.rx * Math.sin(b) * c,
    e = a.ry * Math.cos(b) * c;
  return {
    x: a.cos * d - a.sin * e,
    y: a.sin * d + a.cos * e
  };
}
// a + b
export let pointAdd = (a, b) => ({
    x: a.x + b.x,
    y: a.y + b.y
  }),
  pointSub = (a, b) => ({
    x: a.x - b.x,
    y: a.y - b.y
  }),
  pointScale = (a, b) => ({
    x: a.x * b,
    y: a.y * b
  }),
  pointDot = (a, b) => a.x * b.x + a.y * b.y,
  pointDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// Unit vector, null for a zero vector
export function pointNormalize(a) {
  let b = Math.hypot(a.x, a.y);
  return b > 1e-12 ? {
    x: a.x / b,
    y: a.y / b
  } : null;
}
// Path segments to a polyline (Q/C/A sampled at 24 steps)
export function flattenSegments(a) {
  let b,
    c = [];
  for (let d of a) {
    let a = {
      x: d.x,
      y: d.y
    };
    if ("M" !== d.type && "L" !== d.type && b) {
      if ("Q" === d.type) {
        let a = b;
        for (let b = 1; b <= 24; b++) {
          let e = b / 24,
            f = 1 - e;
          c.push({
            x: f * f * a.x + 2 * f * e * d.x1 + e * e * d.x,
            y: f * f * a.y + 2 * f * e * d.y1 + e * e * d.y
          });
        }
      } else if ("C" === d.type) {
        let a = b;
        for (let b = 1; b <= 24; b++) {
          let e = b / 24,
            f = 1 - e,
            g = f * f * f,
            h = 3 * f * f * e,
            i = 3 * f * e * e,
            j = e * e * e;
          c.push({
            x: g * a.x + h * d.x1 + i * d.x2 + j * d.x,
            y: g * a.y + h * d.y1 + i * d.y2 + j * d.y
          });
        }
      } else c.push(...function (a, b) {
        let c = {
            x: b.x,
            y: b.y
          },
          d = arcCenterOf(a, b);
        if (!d) return [c];
        let e = [];
        for (let a = 1; a < 24; a++) e.push(arcPointAt(d, d.start + d.sweep * a / 24));
        return e.push(c), e;
      }(b, d));
    } else c.push(a);
    b = a;
  }
  return c;
}
// Unit direction of a path at a fraction of its length (for content/labels along the line)
export function pathDirectionAt(a, b) {
  let c = flattenSegments(a),
    d = [];
  for (let a = 1; a < c.length; a++) {
    let b = c[a - 1],
      e = c[a],
      f = pointDistance(b, e);
    f > 0 && d.push({
      a: b,
      b: e,
      length: f
    });
  }
  let e = d.reduce((a, b) => a + b.length, 0);
  if (0 === e) return;
  let f = Math.min(1, Math.max(0, b)) * e,
    g = d[0];
  for (let a of d) {
    if (g = a, f <= a.length) break;
    f -= a.length;
  }
  return {
    x: (g.b.x - g.a.x) / g.length,
    y: (g.b.y - g.a.y) / g.length
  };
}
// Nearest point of a path to a point: { at (fraction of length), point, distance }
export function closestPointOnPath(a, b) {
  let c = flattenSegments(a),
    d = c[0];
  if (!d) return;
  let e = {
      at: 0,
      point: {
        ...d
      },
      distance: pointDistance(d, b)
    },
    f = 0,
    g = 0;
  for (let a = 1; a < c.length; a++) {
    let d = c[a - 1],
      h = c[a],
      i = h.x - d.x,
      j = h.y - d.y,
      k = Math.hypot(i, j),
      l = k > 0 ? Math.min(1, Math.max(0, ((b.x - d.x) * i + (b.y - d.y) * j) / (k * k))) : 0,
      m = {
        x: d.x + i * l,
        y: d.y + j * l
      },
      n = pointDistance(m, b);
    n < e.distance && (e = {
      at: 0,
      point: m,
      distance: n
    }, f = g + k * l), g += k;
  }
  return e.at = g > 0 ? f / g : 0, e;
}
// Bounding rect of path segments including control points (arcs by radius)
export function segmentsBounds(a) {
  let b = 1 / 0,
    c = 1 / 0,
    d = -1 / 0,
    e = -1 / 0,
    f = (a, f, g = 0, h = g) => {
      b = Math.min(b, a - g), c = Math.min(c, f - h), d = Math.max(d, a + g), e = Math.max(e, f + h);
    };
  for (let b of a) "Q" === b.type && f(b.x1, b.y1), "C" === b.type && (f(b.x1, b.y1), f(b.x2, b.y2)), "A" === b.type ? f(b.x, b.y, 2 * Math.max(b.rx, b.ry)) : f(b.x, b.y);
  if (1 / 0 !== b) return {
    x: b,
    y: c,
    width: d - b,
    height: e - c
  };
}
// n points evenly spaced along a path's length (for morphing between paths)
export function samplePathPoints(a, b) {
  let c = flattenSegments(a),
    d = c[0];
  if (!d) return [];
  let e = [0];
  for (let a = 1; a < c.length; a++) e.push(e[a - 1] + pointDistance(c[a - 1], c[a]));
  let f = e[e.length - 1],
    g = [],
    h = 1;
  for (let a = 0; a < b; a++) {
    if (0 === f) {
      g.push({
        ...d
      });
      continue;
    }
    if (a === b - 1) {
      g.push({
        ...c[c.length - 1]
      });
      continue;
    }
    let i = f * a / (b - 1);
    for (; h < c.length - 1 && e[h] < i;) h++;
    let j = e[h - 1],
      k = e[h],
      l = c[h - 1],
      m = c[h],
      n = k > j ? (i - j) / (k - j) : 0;
    g.push({
      x: l.x + (m.x - l.x) * n,
      y: l.y + (m.y - l.y) * n
    });
  }
  return g;
}
// Total length of a list of points
export function polylineLength(a) {
  let b = 0;
  for (let c = 1; c < a.length; c++) b += pointDistance(a[c - 1], a[c]);
  return b;
}
// Appends L (and Q for rounded corners of a radius) segments through points onto a segment list; exported as the path builder's lineThrough core
export function appendRoundedPolyline(a, b, c, d) {
  let e = b;
  for (let b = 0; b < c.length; b++) {
    var f, g;
    let h = c[b],
      i = c[b + 1],
      j = i ? Math.max(0, Math.min(d, pointDistance(e, h) / 2, pointDistance(h, i) / 2)) : 0,
      k = pointNormalize(pointSub(h, e)),
      l = i ? pointNormalize(pointSub(i, h)) : null;
    if (j < 1e-6 || !k || !l || (f = k, g = l, 1e-6 > Math.abs(f.x * g.y - f.y * g.x) && f.x * g.x + f.y * g.y > 0)) a.push({
      type: "L",
      x: h.x,
      y: h.y
    });else {
      let b = pointSub(h, pointScale(k, j)),
        c = pointAdd(h, pointScale(l, j));
      a.push({
        type: "L",
        x: b.x,
        y: b.y
      }, {
        type: "Q",
        x1: h.x,
        y1: h.y,
        x: c.x,
        y: c.y
      });
    }
    e = h;
  }
}

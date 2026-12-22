// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
import { pointAdd, pointDistance, pointDot, pointNormalize, pointScale, pointSub } from "../motion/path-geometry"

// 1e-6
export let ROUTE_EPSILON = 1e-6;
// Snaps a vector to the nearest axis unit vector
export function axisDirection(a) {
  return Math.abs(a.x) >= Math.abs(a.y) ? {
    x: a.x < 0 ? -1 : 1,
    y: 0
  } : {
    x: 0,
    y: a.y < 0 ? -1 : 1
  };
}
// The stub out of an end for a smoothStep with points: { line, end, back } (back when the first point is behind the end)
export function smoothStepStub(a, b, c, d, e, f, g = false) {
  let h = pointAdd(a, pointScale(b, c)),
    i = g && function (a, b, c, d) {
      if (!d) return false;
      let e = pointSub(d, a);
      return Math.abs(e.x * b.y - e.y * b.x) < ROUTE_EPSILON && e.x * b.x + e.y * b.y < c + ROUTE_EPSILON;
    }(h, b, d, f);
  if (i && f && pointDot(pointSub(f, a), b) < -(c + d) - ROUTE_EPSILON) {
    let d = pointAdd(a, pointScale(b, -c));
    return {
      line: d,
      end: d,
      back: i
    };
  }
  let j = i ? pointAdd(h, pointScale(b, d + Math.max(1, e))) : function (a, b, c, d) {
    if (d) {
      let e = pointSub(d, a),
        f = e.x * b.x + e.y * b.y;
      if (Math.abs(e.x * b.y - e.y * b.x) < ROUTE_EPSILON && f > ROUTE_EPSILON && f < c) return {
        x: d.x,
        y: d.y
      };
    }
    return pointAdd(a, pointScale(b, c));
  }(pointAdd(h, pointScale(b, d)), b, e, f);
  return {
    line: h,
    end: j,
    back: i
  };
}
// Cost of a leg of a route: turns, length and 1e9 per box crossed; returns the final direction
export function orthogonalRouteCost(a, b, c, d, e, f) {
  let g = 0,
    h = a,
    i = b;
  for (let b of c) {
    let c = pointDistance(h, b);
    if (c < ROUTE_EPSILON) continue;
    let j = pointScale(pointSub(b, h), 1 / c);
    for (let k of (g += turnCost(i, j, h === a ? d : e) + c, f)) lineCrossesRect(h, b, k) && (g += 1e9);
    i = j, h = b;
  }
  return {
    cost: g,
    dir: i
  };
}
// 0 straight on, bend cost for a turn, 1e15 for a reversal
export function turnCost(a, b, c) {
  let d = a.x * b.x + a.y * b.y;
  return d < -0.5 ? 1e15 : d < 1 - ROUTE_EPSILON ? c : 0;
}
// Best candidate corridor for an automatic smoothStep: valid (axis-aligned, no reversals, stubs long enough), least crossings, bends, length
export function pickOrthogonalRoute(a, b, c, d, e, f, g, h, i) {
  let j = null;
  for (let k of a) {
    let a = simplifyRoute([b, c, ...k, d, e]);
    if (!function (a, b, c, d) {
      if (a.length < 2) return false;
      for (let b = 1; b < a.length; b++) {
        let c = a[b - 1],
          d = a[b];
        if (Math.abs(c.x - d.x) > ROUTE_EPSILON && Math.abs(c.y - d.y) > ROUTE_EPSILON) return false;
        if (b >= 2) {
          let e = pointNormalize(pointSub(c, a[b - 2])),
            f = pointNormalize(pointSub(d, c));
          if (e && f && e.x * f.x + e.y * f.y < -0.5) return false;
        }
      }
      let e = pointSub(a[1], a[0]),
        f = pointSub(a[a.length - 1], a[a.length - 2]);
      return !!sameDirection(e, b) && !!sameDirection(f, pointScale(c, -1)) && Math.hypot(e.x, e.y) >= d - ROUTE_EPSILON && Math.hypot(f.x, f.y) >= d - ROUTE_EPSILON;
    }(a, f, g, h)) continue;
    let l = function (a, b) {
        let c = 0;
        for (let d = 1; d < a.length; d++) for (let e of b) lineCrossesRect(a[d - 1], a[d], e) && c++;
        return c;
      }([c, ...k, d], i),
      m = 1e9 * l + (a.length - 2) * Math.max(1, h) + function (a) {
        let b = 0;
        for (let c = 1; c < a.length; c++) b += pointDistance(a[c - 1], a[c]);
        return b;
      }(a);
    (!j || m < j.score - ROUTE_EPSILON) && (j = {
      route: a,
      score: m,
      crossings: l
    });
  }
  return j;
}
// Numbers without near-duplicates
export function uniqueCoords(a) {
  let b = [];
  for (let c of a) b.some(a => Math.abs(a - c) < ROUTE_EPSILON) || b.push(c);
  return b;
}
// Rect inset by a margin on every side
export function shrinkRect(a, b) {
  return {
    x: a.x + b,
    y: a.y + b,
    width: Math.max(0, a.width - 2 * b),
    height: Math.max(0, a.height - 2 * b)
  };
}
// Drops repeated and collinear points of a route
export function simplifyRoute(a) {
  let b = [];
  for (let c of a) {
    let a = b[b.length - 1];
    if (a && pointDistance(a, c) < ROUTE_EPSILON) continue;
    let d = b[b.length - 2];
    a && d && sameDirection(pointSub(a, d), pointSub(c, a)) ? b[b.length - 1] = c : b.push(c);
  }
  return b;
}
// Two vectors point the same way
function sameDirection(a, b) {
  let c = pointNormalize(a),
    d = pointNormalize(b);
  return !!c && !!d && Math.abs(c.x - d.x) < ROUTE_EPSILON && Math.abs(c.y - d.y) < ROUTE_EPSILON;
}
// An axis-aligned line's bounding box overlaps a rect
function lineCrossesRect(a, b, c) {
  let d = Math.min(a.x, b.x),
    e = Math.max(a.x, b.x),
    f = Math.min(a.y, b.y),
    g = Math.max(a.y, b.y);
  return e > c.x && d < c.x + c.width && g > c.y && f < c.y + c.height;
}

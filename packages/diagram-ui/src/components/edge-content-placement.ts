// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { flattenSegments, pathDirectionAt, pointDistance } from "../motion/path-geometry"

// Point at a fraction of a path's length plus a unit perpendicular shift for side left/right/on
export function pointAlongPathWithSide(a, b, c) {
  let d = function (a, b) {
    let c = flattenSegments(a),
      d = c[0];
    if (!d) return;
    let e = [0];
    for (let a = 1; a < c.length; a++) e.push(e[a - 1] + pointDistance(c[a - 1], c[a]));
    let f = e[e.length - 1];
    if (0 === f) return {
      ...d
    };
    let g = Math.min(1, Math.max(0, b)) * f;
    for (let a = 1; a < c.length; a++) {
      let b = e[a];
      if (g <= b) {
        let d = e[a - 1],
          f = c[a - 1],
          h = c[a],
          i = b > d ? (g - d) / (b - d) : 0;
        return {
          x: f.x + (h.x - f.x) * i,
          y: f.y + (h.y - f.y) * i
        };
      }
    }
    return {
      ...c[c.length - 1]
    };
  }(a, b);
  if (!d) return;
  let e = "on" === c ? undefined : pathDirectionAt(a, b);
  if (!e) return {
    point: d,
    shift: {
      x: 0,
      y: 0
    }
  };
  let f = "left" === c ? 1 : -1,
    g = {
      x: f * e.y,
      y: -f * e.x
    },
    h = Math.max(Math.abs(g.x), Math.abs(g.y));
  return {
    point: d,
    shift: {
      x: g.x / h,
      y: g.y / h
    }
  };
}
// Distance of a point from the path at `at`, signed by which side of the tangent it is on
export function signedSideDistance(a, b, c) {
  let d = pathDirectionAt(a, c.at);
  return d ? d.x * (b.y - c.point.y) - d.y * (b.x - c.point.x) < 0 ? c.distance : -c.distance : 0;
}
// EdgeContent side to sign: left 1, on 0, right -1
export let CONTENT_SIDE_SIGN = {
  left: 1,
  on: 0,
  right: -1
};

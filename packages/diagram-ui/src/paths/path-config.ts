// Ported from diagram-ui's docs-site bundle (module 80391). See README.md.
// Path options that must be finite numbers: radius, offset, curvature
let FINITE_PATH_OPTIONS = new Set(["radius", "offset", "curvature"]);
// { x, y } copy of a point
export function clonePoint(a) {
  return {
    x: a.x,
    y: a.y
  };
}
// NodeGeometry for a free end (a point, not a node): id '', zero-size rect bounds
export function freeEndGeometry(a) {
  return {
    id: "",
    bounds: {
      x: a.x,
      y: a.y,
      width: 0,
      height: 0
    },
    shape: {
      kind: "rect"
    }
  };
}
// A NodeGeometry stands for a free end (id === '')
export function isFreeEndGeometry(a) {
  return "" === a.id;
}
// PathConfig prop (string or object) to a normalised object: drops undefined keys, non-finite radius/offset/curvature and invalid params (reporting each through onInvalid), copies points and hop
export function normalizePathConfig(a, b) {
  if ("string" == typeof a) return {
    type: a
  };
  let c = {};
  for (let [d, e] of Object.entries(a)) if (undefined !== e) {
    if (FINITE_PATH_OPTIONS.has(d) && "number" == typeof e && !Number.isFinite(e)) {
      b?.(d, e);
      continue;
    }
    if ("points" === d) c[d] = e.map(clonePoint);else if ("params" === d) {
      let a = function (a, b) {
        if ("object" != typeof a || null === a) return void b?.("params", a);
        let c = {},
          d = false;
        for (let [e, f] of Object.entries(a)) if (undefined !== f) {
          if (!("string" == typeof f || "boolean" == typeof f || "number" == typeof f && Number.isFinite(f))) {
            b?.(`params.${e}`, f);
            continue;
          }
          c[e] = f, d = true;
        }
        return d ? c : undefined;
      }(e, b);
      a && (c[d] = a);
    } else if ("hop" === d && "object" == typeof e) {
      let a = {};
      for (let [b, c] of Object.entries(e)) undefined !== c && (a[b] = c);
      c[d] = a;
    } else c[d] = e;
  }
  return c;
}

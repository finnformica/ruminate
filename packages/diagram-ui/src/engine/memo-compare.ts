// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { isValidElement } from "react"
import { plainValueEqual } from "../motion/edge-compare"

// True when two differing prop values are both functions or deep-equal objects (a re-render caused only by identity)
function isIdentityOnlyChange(a, b) {
  return "function" == typeof a && "function" == typeof b || "object" == typeof a && null !== a && "object" == typeof b && null !== b && plainValueEqual(a, b);
}
// Structural props comparison for memo: deep-compares listed keys, walks `children` elements (64 steps); returns {path, identity} of the first difference or null
export function findChangedProp(a, b, d) {
  let e = Object.keys(a);
  if (e.length !== Object.keys(b).length) return {
    path: "props",
    identity: false
  };
  for (let f of e) {
    if (!(f in b)) return {
      path: "props",
      identity: false
    };
    if ("children" === f) {
      let d = function a(b, d, e, f) {
        if (Object.is(b, d)) return null;
        if (--e.n < 0) return {
          path: f,
          identity: false
        };
        if (Array.isArray(b) && Array.isArray(d)) {
          if (b.length !== d.length) return {
            path: f,
            identity: false
          };
          for (let c = 0; c < b.length; c++) {
            let g = a(b[c], d[c], e, `${f}[${c}]`);
            if (g) return g;
          }
          return null;
        }
        if (isValidElement(b) && isValidElement(d)) {
          if (b.type !== d.type || b.key !== d.key) return {
            path: f,
            identity: false
          };
          let c = b.props,
            g = d.props,
            h = Object.keys(c);
          if (h.length !== Object.keys(g).length) return {
            path: f,
            identity: false
          };
          let i = "string" == typeof b.type ? b.type : b.type.displayName ?? b.type.name ?? "Component";
          for (let b of h) if ("children" === b) {
            let d = a(c[b], g[b], e, `${f} <${i}>`);
            if (d) return d;
          } else if (!Object.is(c[b], g[b])) return {
            path: `prop \`${b}\` of <${i}>`,
            identity: isIdentityOnlyChange(c[b], g[b])
          };
          return null;
        }
        return {
          path: f,
          identity: false
        };
      }(a[f], b[f], {
        n: 64
      }, "children");
      if (d) return d;
    } else if (d.includes(f)) {
      if (!plainValueEqual(a[f], b[f])) return {
        path: `prop \`${f}\``,
        identity: false
      };
    } else if (!Object.is(a[f], b[f])) return {
      path: `prop \`${f}\``,
      identity: isIdentityOnlyChange(a[f], b[f])
    };
  }
  return null;
}
// (displayName, deepKeys) => React.memo arePropsEqual built on findChangedProp
export function memoComparator(a, b) {
  return (a, c) => !findChangedProp(a, c, b);
}

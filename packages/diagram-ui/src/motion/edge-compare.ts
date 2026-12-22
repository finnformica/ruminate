// Ported from diagram-ui's docs-site bundle (module 19156). See README.md.
// Deep equality by value for plain objects/arrays (path, shape and transition descriptions compare by value)
export function plainValueEqual(a, b) {
  if (Object.is(a, b)) return true;
  if ("object" != typeof a || "object" != typeof b || null === a || null === b) return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((a, c) => plainValueEqual(a, b[c]));
  if (Array.isArray(b) || !isPlainObject(a) || !isPlainObject(b)) return false;
  let c = Object.keys(a);
  return c.length === Object.keys(b).length && c.every(c => Object.hasOwn(b, c) && plainValueEqual(a[c], b[c]));
}
// Prototype is Object.prototype or null
function isPlainObject(a) {
  let b = Object.getPrototypeOf(a);
  return b === Object.prototype || null === b;
}
// Path config without its hop option (hops are purely visual, so they don't count as a route change)
export function pathWithoutHop(a) {
  if (!("hop" in a)) return a;
  let {
    hop: b,
    ...c
  } = a;
  return c;
}
// The straight (L) segments of a path as { index, a, b } pairs, for line hops
export function lineSegmentsOf(a) {
  let b = [],
    c = null;
  return a.forEach((a, d) => {
    "L" === a.type && c && b.push({
      index: d,
      a: c,
      b: {
        x: a.x,
        y: a.y
      }
    }), c = {
      x: a.x,
      y: a.y
    };
  }), b;
}
// 'horizontal' | 'vertical' | 'other' for a line segment pair
export function lineOrientation(a) {
  return 1e-6 > Math.abs(a.a.y - a.b.y) ? "horizontal" : 1e-6 > Math.abs(a.a.x - a.b.x) ? "vertical" : "other";
}

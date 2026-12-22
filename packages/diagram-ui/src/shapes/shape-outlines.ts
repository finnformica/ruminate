// Ported from diagram-ui's docs-site bundle (module 40663). See README.md.
import { shapeGeometryOf } from "./shape-geometry"
import { SHAPE_OUTLINES, outlineSegmentsCache } from "./shape-primitives"

// outlineSegmentsOf(kind): the shape's outline as closed line segments [{ a, b }] in unit coordinates, each cubic flattened into 24 pieces, zero-length segments dropped; cached
export function outlineSegmentsOf(a) {
  let b = outlineSegmentsCache.get(a);
  if (b) return b;
  let c = [];
  for (let b of SHAPE_OUTLINES[a]) {
    let [a = 0, d = 0, e = 0, f = 0, g = 0, h = 0] = b.map(a => a / 100),
      i = c.at(-1);
    if (2 === b.length || !i) {
      c.push({
        x: a,
        y: d
      });
      continue;
    }
    for (let b = 1; b <= 24; b++) {
      let j = b / 24,
        k = 1 - j,
        [l, m, n, o] = [k * k * k, 3 * k * k * j, 3 * k * j * j, j * j * j];
      c.push({
        x: l * i.x + m * a + n * e + o * g,
        y: l * i.y + m * d + n * f + o * h
      });
    }
  }
  let d = c.map((a, b) => ({
    a,
    b: c[(b + 1) % c.length] ?? a
  })).filter(({
    a,
    b
  }) => a.x !== b.x || a.y !== b.y);
  return outlineSegmentsCache.set(a, d), d;
}

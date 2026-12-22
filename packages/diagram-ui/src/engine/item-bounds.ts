// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { unionOfRects } from "../motion/geometry"
import { flattenSegments } from "../motion/path-geometry"

// A port's absolute point from the edge store's live node geometry, or from the settled store bounds when `settled`
export function portPointOf(a, b, c, d) {
  let e = c.getPort(a);
  if (!e) return;
  let f = d ? c.getAbsoluteBounds(e.node) : b.nodeGeometry(e.node)?.bounds;
  if (!f) return;
  let {
    x: g,
    y: h,
    offsetX: i = 0,
    offsetY: j = 0
  } = e.anchor;
  return {
    x: f.x + g * f.width + i,
    y: f.y + h * f.height + j
  };
}
// Union bounds of item ids (node geometry, edge segment points or draft points, port points); `settled` reads the store's settled positions instead of animating ones
export function boundsOfItems(a, b, c, d = {}) {
  let e = d.settled ?? false,
    f = a => e ? c.getAbsoluteBounds(a) : b.nodeGeometry(a)?.bounds,
    g = [];
  for (let d of a) {
    let a = f(d) ?? function (a) {
      let d = b.get(a)?.segments,
        f = d ? h(flattenSegments(d)) ?? undefined : undefined,
        g = c.getEdge(a);
      if (!e || !f || !g || i(g.from) && i(g.to)) return f;
      let j = b.points(a, true);
      return j ? h(j) ?? f : f;
    }(d) ?? function (a) {
      let d = portPointOf(a, b, c, e);
      return d && {
        ...d,
        width: 0,
        height: 0
      };
    }(d);
    a && g.push(a);
  }
  return unionOfRects(g);
  function h(a) {
    return unionOfRects(a.map(a => ({
      ...a,
      width: 0,
      height: 0
    })));
  }
  function i(a) {
    if (null === a) return true;
    let d = c.getAbsoluteBounds(a),
      e = b.nodeGeometry(a)?.bounds;
    return !!d && !!e && d.x === e.x && d.y === e.y && d.width === e.width && d.height === e.height;
  }
}

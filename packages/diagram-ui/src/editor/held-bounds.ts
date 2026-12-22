// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { groupMembersOf, nonGroupParentOf, unionBoundsWithPadding } from "../geometry/node-tree-geometry"
import { ZERO_INSETS } from "../motion/geometry"

// A group's bounds computed from its children with held (in-flight) changes applied, padded
export function heldGroupBounds(a, b, c, d = 0) {
  let e = a.getNode(b);
  if (!e?.group || !c || d > 64) return a.getAbsoluteBounds(b);
  let f = [];
  for (let e of a.childrenOf(b)) {
    let b = heldGroupBounds(a, e, c, d + 1),
      g = a.getNode(e),
      h = c(e);
    b && f.push(g && h ? {
      x: b.x + h.x - g.x,
      y: b.y + h.y - g.y,
      width: h.width ?? b.width,
      height: h.height ?? b.height
    } : b);
  }
  return unionBoundsWithPadding(f, e.padding ?? ZERO_INSETS);
}
// Reader over the store with held changes: nodesIn, bounds, parent, shape, children, insets (for drop and group logic)
export function nodeGeometryReader(a, b) {
  return {
    nodesIn: b => a.queryNodes(b),
    bounds(c) {
      let d = a.getNode(c)?.group ? heldGroupBounds(a, c, b) : a.getAbsoluteBounds(c);
      if (!d || !b) return d;
      let {
          x: e,
          y: f
        } = d,
        g = c;
      for (let c = 0; undefined !== g && c <= 64; c++) {
        let c = a.getNode(g),
          d = b(g);
        c && d && (e += d.x - c.x, f += d.y - c.y), g = c?.parentId;
      }
      let h = b(c);
      return {
        x: e,
        y: f,
        width: h?.width ?? d.width,
        height: h?.height ?? d.height
      };
    },
    parent: b => nonGroupParentOf(a, b),
    shape: b => a.getNode(b)?.shape ?? {
      kind: "rect"
    },
    children: b => groupMembersOf(a, b),
    insets: b => ({
      ...(a.getNode(b)?.insets ?? ZERO_INSETS)
    })
  };
}

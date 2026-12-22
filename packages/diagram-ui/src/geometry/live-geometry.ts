// Ported from diagram-ui's docs-site bundle (module 43809). See README.md.
import { insetsOriginOf, unionBoundsWithPadding } from "./node-tree-geometry"
import { ZERO_INSETS, rectsEqual } from "../motion/geometry"

// liveOverridesStoreCreate(): store of per-node live geometry overrides ({ x, y, width?, height? }) applied during a drag or resize: set(id, override|undefined), get, subscribe(id), subscribeAll, active() (export v)
export function liveOverridesStoreCreate() {
  let a = new Map(),
    b = new Map(),
    c = new Set();
  return {
    set(d, e) {
      if (e) a.set(d, e);else if (!a.delete(d)) return;
      let f = b.get(d);
      if (f) for (let a of f) a(e);
      for (let a of c) a(d, e);
    },
    subscribeAll: a => (c.add(a), () => {
      c.delete(a);
    }),
    active: () => a.size > 0,
    get: b => a.get(b),
    subscribe(a, c) {
      let d = b.get(a);
      return d || (d = new Set(), b.set(a, d)), d.add(c), () => {
        d.delete(c), 0 === d.size && b.delete(a);
      };
    }
  };
}
// liveAbsolutePositionOf(graph, live, id, depth = 0): the node's absolute position with live overrides applied up the parent chain (export x)
export function liveAbsolutePositionOf(a, b, c, d = 0) {
  let e = a.getNode(c);
  if (!e || d > 64) return;
  let f = b.get(c),
    g = f ? {
      x: f.x,
      y: f.y
    } : {
      x: e.x,
      y: e.y
    };
  if (undefined === e.parentId) return g;
  let h = liveContentOriginOf(a, b, e.parentId, d + 1);
  return h && {
    x: h.x + g.x,
    y: h.y + g.y
  };
}
// liveContentOriginOf(graph, live, parentId, depth = 0): where a child's coordinates start inside parentId (live position plus insets); { x: 0, y: 0 } for the top level (export s)
export function liveContentOriginOf(a, b, c, d = 0) {
  if (undefined === c) return {
    x: 0,
    y: 0
  };
  let e = liveAbsolutePositionOf(a, b, c, d),
    f = insetsOriginOf(a.getNode(c));
  return e && {
    x: e.x + f.x,
    y: e.y + f.y
  };
}
// isSelfOrDescendantOf(graph, ancestorId, id): id equals ancestorId or is inside it (walks parentId, max 64 levels) (export Y)
export function isSelfOrDescendantOf(a, b, c) {
  let d = c;
  for (let c = 0; undefined !== d && c <= 64; c++) {
    if (d === b) return true;
    d = a.getNode(d)?.parentId;
  }
  return false;
}
// liveAbsoluteBoundsOf(graph, live, id, depth = 0): absolute bounds with live overrides; a group's are the padded union of its children's live bounds; falls back to graph.getAbsoluteBounds when no overrides are active (export i)
export function liveAbsoluteBoundsOf(a, b, c, d = 0) {
  let e = a.getNode(c);
  if (!e || d > 64) return;
  if (!b.active()) return a.getAbsoluteBounds(c);
  if (e.group) {
    let f = [];
    for (let e of a.childrenOf(c)) {
      let c = liveAbsoluteBoundsOf(a, b, e, d + 1);
      c && f.push(c);
    }
    return unionBoundsWithPadding(f, e.padding ?? ZERO_INSETS);
  }
  let f = a.getAbsoluteBounds(c),
    g = f && liveAbsolutePositionOf(a, b, c);
  if (!f || !g) return;
  let h = b.get(c);
  return {
    x: g.x,
    y: g.y,
    width: h?.width ?? f.width,
    height: h?.height ?? f.height
  };
}
// groupLiveBoundsStoreCreate(graph, live): tracks each group's live bounds relative to its own live position (so a group follows its dragged members), recomputed on live changes up the parent chain and on graph geometry changes; get(id) / subscribe(id, fn) (export R)
export function groupLiveBoundsStoreCreate(a, b) {
  let c = new Map(),
    d = new Map(),
    e = (e, f = false) => {
      let g,
        h,
        i = a.getNode(e)?.group ? (h = (g = liveAbsoluteBoundsOf(a, b, e)) && liveAbsolutePositionOf(a, b, e)) && g && {
          x: g.x - h.x,
          y: g.y - h.y,
          width: g.width,
          height: g.height
        } : undefined;
      if (!(!f && rectsEqual(i, c.get(e)))) for (let a of (i ? c.set(e, i) : c.delete(e), d.get(e) ?? [])) a(i);
    };
  return b.subscribeAll(b => {
    let c = a.getNode(b)?.parentId;
    for (let b = 0; undefined !== c && b <= 64; b++) {
      let b = a.getNode(c);
      if (!b?.group) return;
      e(c), c = b.parentId;
    }
  }), a.subscribe(b => {
    for (let c of b.geometryChanged) a.getNode(c)?.group && e(c);
    for (let c of b.nodes.added) a.getNode(c)?.group && e(c, true);
    for (let a of b.nodes.removed) c.has(a) && e(a);
  }), {
    get: a => c.get(a),
    subscribe(a, b) {
      let c = d.get(a);
      return c || (c = new Set(), d.set(a, c)), c.add(b), () => {
        c.delete(b), 0 === c.size && d.delete(a);
      };
    }
  };
}

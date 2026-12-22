// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { liveContentOriginOf } from "../geometry/live-geometry"
import { groupMembersOf } from "../geometry/node-tree-geometry"

// ResizeHandlePosition to its unit direction { x, y }
export let RESIZE_HANDLE_VECTORS = {
  top: {
    x: 0,
    y: -1
  },
  right: {
    x: 1,
    y: 0
  },
  bottom: {
    x: 0,
    y: 1
  },
  left: {
    x: -1,
    y: 0
  },
  "top-left": {
    x: -1,
    y: -1
  },
  "top-right": {
    x: 1,
    y: -1
  },
  "bottom-right": {
    x: 1,
    y: 1
  },
  "bottom-left": {
    x: -1,
    y: 1
  }
};
// Which axes a resize handle moves: { x, y } booleans
export function resizeAxesOf(a) {
  let b = RESIZE_HANDLE_VECTORS[a];
  return {
    x: 0 !== b.x,
    y: 0 !== b.y
  };
}
// Which auto-sized dimensions a resize leaves alone
export function autoSizeKept(a, b) {
  return {
    width: !!a?.width && !b.x,
    height: !!a?.height && !b.y
  };
}
// Takes x/width or y/height from the new box only on the resized axes
export function boxKeepingAxes(a, b, c) {
  return {
    x: c.width ? b.x : a.x,
    y: c.height ? b.y : a.y,
    width: c.width ? b.width : a.width,
    height: c.height ? b.height : a.height
  };
}
// Handle direction sign to the fixed-side pivot fraction (-1: 1, 0: 0.5, 1: 0)
let PIVOT_FRACTION_BY_SIGN = {
  [-1]: 1,
  0: 0.5,
  1: 0
};
// Pivot fraction of a resize: opposite the handle, or the centre when resizing from the centre
function resizePivotOf(a, b = false) {
  if (b) return {
    x: 0.5,
    y: 0.5
  };
  let c = RESIZE_HANDLE_VECTORS[a];
  return {
    x: PIVOT_FRACTION_BY_SIGN[c.x],
    y: PIVOT_FRACTION_BY_SIGN[c.y]
  };
}
// Box of a new size keeping the pivot point fixed
function boxWithSizeAtPivot(a, b, c, d = false) {
  let e = resizePivotOf(b, d);
  return {
    x: a.x + e.x * (a.width - c.width),
    y: a.y + e.y * (a.height - c.height),
    width: c.width,
    height: c.height
  };
}
// A finite size clamped to a minimum, else the fallback
function sizeOrFallback(a, b, c) {
  return Number.isFinite(a) ? Math.max(c, a) : b;
}
// Box resized to a size (clamped to min) about the handle's pivot
function resizedBoxClamped(a, b, c, d, e = false) {
  return boxWithSizeAtPivot(a, b, {
    width: sizeOrFallback(c.width, a.width, d),
    height: sizeOrFallback(c.height, a.height, d)
  }, e);
}
// Box grown by a handle's drag delta (doubled from the centre), clamped and pivoted
export function boxFromHandleDelta(a, b, c, d, e = false) {
  return resizedBoxClamped(a, b, function (a, b, c, d = false) {
    let e = RESIZE_HANDLE_VECTORS[b],
      f = d ? 2 : 1;
    return {
      width: a.width + f * e.x * c.x,
      height: a.height + f * e.y * c.y
    };
  }(a, b, c, e), d, e);
}
// Runs the resize modifiers in order, each result re-clamped, collecting extra changes
export function applyResizeModifiers(a, b, c, d, e, f, g = () => {}, h = false) {
  let i = c;
  for (let c of e) {
    let e = c(i, f);
    "changes" in e && g(e.changes), i = resizedBoxClamped(a, b, "changes" in e ? e.box : e, d, h);
  }
  return i;
}
// A node's box with held changes applied, undefined without a size
export function heldNodeBox(a, b, c) {
  let d = a.getNode(c);
  if (!d) return;
  let e = b.get(c),
    f = e?.width ?? d.width,
    g = e?.height ?? d.height;
  if (undefined !== f && undefined !== g) return {
    x: e?.x ?? d.x,
    y: e?.y ?? d.y,
    width: f,
    height: g
  };
}
// Child positions compensating a group's origin move so they stay put
export function childrenShiftedByOrigin(a, b, c, d, e = () => undefined) {
  let f = d.x - c.x,
    g = d.y - c.y;
  if (0 === f && 0 === g) return [];
  let h = [];
  for (let c of groupMembersOf(a, b)) {
    let b = e(c) ?? a.getNode(c);
    b && h.push({
      id: c,
      x: b.x - f,
      y: b.y - g
    });
  }
  return h;
}
// The start box of a group member if resizable with a size
function resizableStartBox(a) {
  let {
    width: b,
    height: c
  } = a.start;
  if (a.resizable && undefined !== b && undefined !== c) return {
    x: a.start.x,
    y: a.start.y,
    width: b,
    height: c
  };
}
// Sizes of group members scaled by factors, clamped, respecting kept auto sizes
function scaledMemberSizes(a, b, c, d, e) {
  let f = new Map();
  for (let g of a) {
    let a = resizableStartBox(g);
    if (!a) continue;
    let h = autoSizeKept(g.auto, e);
    f.set(g.id, {
      width: h.width ? a.width : sizeOrFallback(a.width * b, a.width, d),
      height: h.height ? a.height : sizeOrFallback(a.height * c, a.height, d)
    });
  }
  return f;
}
// The candidate scale farthest from the base (the member that clamped most)
function scaleFarthestFrom(a, b) {
  let c = a,
    d = 1e-9;
  for (let e of b) {
    let b = Math.abs(e - a);
    b > d && (d = b, c = e);
  }
  return c;
}
// Scales a group's box and every member about the pivot, returning { box, changes }
export function groupResizeChanges(a, b, c, d, e, f = resizeAxesOf(b), g = false) {
  let h = (a, b) => b > 0 && Number.isFinite(a) ? Math.max(1e-6, a / b) : 1,
    i = RESIZE_HANDLE_VECTORS[b],
    j = {
      x: h(c.width, a.width),
      y: h(c.height, a.height)
    },
    {
      x: k,
      y: l
    } = function (a, b, c, d, e) {
      let f = [],
        g = [],
        h = (a, b, c) => a || Math.abs(b - c) > 1;
      for (let i of a) {
        let a = b.get(i.id),
          j = resizableStartBox(i);
        if (!a || !j) continue;
        let k = autoSizeKept(i.auto, e);
        !k.width && j.width > 0 && h(0 !== c.x, a.width, j.width * d.x) && f.push(a.width / j.width), !k.height && j.height > 0 && h(0 !== c.y, a.height, j.height * d.y) && g.push(a.height / j.height);
      }
      return {
        x: scaleFarthestFrom(d.x, f),
        y: scaleFarthestFrom(d.y, g)
      };
    }(d, scaledMemberSizes(d, j.x, j.y, e, f), i, j, f),
    m = scaledMemberSizes(d, k, l, e, f),
    n = boxWithSizeAtPivot(a, b, {
      width: a.width * k,
      height: a.height * l
    }, g),
    {
      x: o,
      y: p
    } = resizePivotOf(b, g),
    q = [],
    r = new Map();
  for (let b of d) {
    let {
        start: c,
        origin: d
      } = b,
      e = m.get(b.id);
    r.set(b.id, {
      x: e && c.width ? e.width / c.width : 1,
      y: e && c.height ? e.height / c.height : 1
    });
    let g = undefined === b.parent ? undefined : r.get(b.parent),
      h = d ? {
        x: k,
        y: l
      } : g ?? {
        x: k,
        y: l
      },
      i = d ? {
        x: n.x - d.x,
        y: n.y - d.y
      } : {
        x: 0,
        y: 0
      },
      j = d ? {
        x: d.x + c.x - a.x,
        y: d.y + c.y - a.y
      } : {
        x: c.x,
        y: c.y
      },
      s = {
        id: b.id,
        x: scaledCoordinate(i.x, j.x, h.x, c.width, e?.width, o),
        y: scaledCoordinate(i.y, j.y, h.y, c.height, e?.height, p)
      };
    if (e) {
      let a = autoSizeKept(b.auto, f);
      a.width || (s.width = e.width), a.height || (s.height = e.height);
    }
    q.push(s);
  }
  return {
    box: n,
    changes: q
  };
}
// One coordinate of a scaled member, correcting for a clamped size
function scaledCoordinate(a, b, c, d, e, f) {
  let g = (d ?? 0) * c;
  return a + b * c + f * (g - (e ?? g));
}
// Node ids from a set that have no ancestor in the set
export function withoutDescendants(a, b) {
  let c = [...b].filter(b => a.getNode(b)),
    d = new Set(c);
  return c.filter(b => {
    let c = a.getNode(b)?.parentId;
    for (let b = 0; undefined !== c && b <= 64; b++) {
      if (d.has(c)) return false;
      c = a.getNode(c)?.parentId;
    }
    return true;
  });
}
// Start state for resizing groups: the union box and every member (recursively) with start, origin, parent and auto flags
export function collectGroupResize(a, b, c, d, e, f = () => undefined) {
  let g = [],
    h = 1 / 0,
    i = 1 / 0,
    j = -1 / 0,
    k = -1 / 0;
  for (let d of c) {
    let c = a.getNode(d);
    if (!c) continue;
    let l = b.get(d),
      m = e(d),
      n = l?.width ?? c.width ?? m?.width,
      o = l?.height ?? c.height ?? m?.height;
    if (undefined === n || undefined === o) return null;
    let p = {
        x: l?.x ?? c.x,
        y: l?.y ?? c.y,
        width: n,
        height: o
      },
      q = liveContentOriginOf(a, b, c.parentId);
    if (!q) return null;
    let r = f(d);
    g.push({
      id: d,
      start: p,
      origin: q,
      resizable: true,
      ...(r ? {
        auto: r
      } : {})
    }), h = Math.min(h, q.x + p.x), i = Math.min(i, q.y + p.y), j = Math.max(j, q.x + p.x + n), k = Math.max(k, q.y + p.y + o);
  }
  if (0 === g.length) return null;
  let l = (c, e, h = c) => {
    if (!(e > 64)) for (let i of a.childrenOf(c)) {
      let c = a.getNode(i);
      if (!c) continue;
      if (c.group) {
        l(i, e + 1, h);
        continue;
      }
      let j = b.get(i),
        k = j?.width ?? c.width,
        m = j?.height ?? c.height,
        n = f(i);
      g.push({
        id: i,
        start: {
          x: j?.x ?? c.x,
          y: j?.y ?? c.y,
          width: k,
          height: m
        },
        resizable: d(i),
        parent: h,
        ...(n ? {
          auto: n
        } : {})
      }), l(i, e + 1);
    }
  };
  for (let a of c) l(a, 0);
  return {
    box: {
      x: h,
      y: i,
      width: j - h,
      height: k - i
    },
    nodes: g
  };
}

// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { portAbsolutePoint } from "../engine/spatial-navigation"
import { anchorsEqual } from "../geometry/anchor"
import { anchorPoint, nodeCenter } from "../motion/path-builder"
import { pointInsideNode } from "../paths/edge-ends"
import { routeEdge } from "../paths/edge-route"
import { freeEndGeometry } from "../paths/path-config"
import { isPointEnd } from "../paths/path-data"
import { shapeGeometryOf } from "../shapes/shape-geometry"

// Empty default for the connect-target resolve options ({ points?: boolean; own?: NodeId })
export let DEFAULT_CONNECT_RESOLVE_OPTIONS = {},
  roundTo4 = a => Math.round(1e4 * a) / 1e4 + 0;
// { id, bounds, shape } of a node from the store, for shape intersection
function nodeGeometryOf(a, b) {
  let c = a.getNode(b),
    d = a.getAbsoluteBounds(b);
  return c && d ? {
    id: b,
    bounds: d,
    shape: c.shape
  } : undefined;
}
// Turns an absolute point into an anchor fraction (x, y in 0..1) of a bounds
function anchorFromPoint(a, b) {
  return {
    x: roundTo4((b.x - a.x) / a.width),
    y: roundTo4((b.y - a.y) / a.height)
  };
}
// Where the node's shape outline meets the ray from its centre to a point
function outlinePointToward(a, b) {
  return shapeGeometryOf(a.shape).intersect(a.bounds, nodeCenter(a), b);
}
// Signed distance of a point past the node outline (negative inside) plus the outline point
function outlineDepthOf(a, b) {
  let c = outlinePointToward(a, b);
  if (!c) return {
    depth: -1 / 0,
    on: c
  };
  let d = nodeCenter(a);
  return {
    depth: Math.hypot(b.x - d.x, b.y - d.y) - Math.hypot(c.x - d.x, c.y - d.y),
    on: c
  };
}
// Anchor on a node's outline at the point if it is within tolerance of the outline
export function outlineAnchorNear(a, b, c, d) {
  let e = nodeGeometryOf(a, b);
  if (!e || e.bounds.width <= 0 || e.bounds.height <= 0) return;
  let {
    depth: f,
    on: g
  } = outlineDepthOf(e, c);
  if (!(!g || Math.abs(f) > d)) return anchorFromPoint(e.bounds, g);
}
// Wraps an accept(end) function into one returning { end, fixed, accepted: true, proposed? }
let acceptedTargetOf = a => b => {
  let c = a(b);
  if (!c) return null;
  let d = {
    end: c.end,
    fixed: c.fixed,
    accepted: true
  };
  return c.end !== b && (d.proposed = b), d;
};
// Rounds a point's coordinates to 4 decimals
export function roundPoint(a) {
  return {
    x: roundTo4(a.x),
    y: roundTo4(a.y)
  };
}
// Builds the ConnectRequest ({ from, to, end, target, anchors, pointer, over, edgeId, reason }) for canConnect/onConnect
export function connectRequestOf(a, b, c, d) {
  let e = a => isPointEnd(a) ? {
      x: a.x,
      y: a.y
    } : a,
    f = e(a.id),
    g = e(c.id),
    h = "to" === b ? {
      from: f,
      to: g,
      end: b,
      target: g,
      reason: d.reason
    } : {
      from: g,
      to: f,
      end: b,
      target: g,
      reason: d.reason
    },
    i = a.anchor && {
      ...a.anchor
    },
    j = c.anchor && {
      ...c.anchor
    };
  return i && (h["to" === b ? "fromAnchor" : "toAnchor"] = i), j && (h["to" === b ? "toAnchor" : "fromAnchor"] = j, h.anchor = j), d.pointer && (h.pointer = d.pointer), undefined !== c.over && (h.over = c.over), undefined !== d.edgeId && (h.edgeId = d.edgeId), h;
}
// Hit-tests the pointer against nearby ports and nodes (radius 8 screen px) and returns the first accepted connect target, a rejected over state, or a free end
export function resolveConnectTarget(a, b, c, d, e = b, f = DEFAULT_CONNECT_RESOLVE_OPTIONS) {
  let g = false !== f.points,
    h = 8 / (c > 0 ? c : 1),
    {
      ports: i,
      node: j
    } = function (a, b, c) {
      let d = a.queryNodes({
          x: b.x - c,
          y: b.y - c,
          width: 2 * c,
          height: 2 * c
        }),
        e = [];
      for (let f of d) for (let d of a.portsOf(f)) {
        let f = portAbsolutePoint(a, d),
          g = f ? Math.hypot(f.x - b.x, f.y - b.y) : 1 / 0;
        g <= c && e.push({
          id: d,
          d: g
        });
      }
      e.sort((a, b) => a.d - b.d);
      let f = null;
      d.forEach((d, e) => {
        let g,
          h = nodeGeometryOf(a, d);
        if (!h || outlineDepthOf(h, b).depth > c) return;
        let i = (g = h.bounds).width * g.height;
        (!f || i < f.area || i === f.area && e > f.index) && (f = {
          id: d,
          area: i,
          index: e
        });
      });
      let g = f;
      return {
        ports: e.map(a => a.id),
        node: g ? g.id : null
      };
    }(a, b, h),
    k = acceptedTargetOf(d);
  for (let a of i) {
    let b = k({
      id: a
    });
    if (b) return b;
  }
  let l = c => {
    let d = j ?? (isPointEnd(c.id) ? undefined : a.getPort(c.id)?.node);
    return undefined === d || d === f.own ? {
      end: c,
      accepted: false
    } : g && k({
      id: roundPoint(b),
      over: d
    }) || {
      end: c,
      accepted: false,
      over: d
    };
  };
  if (null === j) {
    let a = i[0];
    return undefined !== a ? l({
      id: a
    }) : g ? k({
      id: roundPoint(e)
    }) : null;
  }
  let m = outlineAnchorNear(a, j, b, h),
    n = function (a, b, c, d) {
      let e = nodeGeometryOf(a, b);
      if (!e || e.bounds.width <= 0 || e.bounds.height <= 0 || outlineDepthOf(e, c).depth > 0) return;
      let f = nodeCenter(e);
      return Math.hypot(c.x - f.x, c.y - f.y) <= d ? {
        x: 0.5,
        y: 0.5
      } : anchorFromPoint(e.bounds, c);
    }(a, j, b, h),
    o = m && k({
      id: j,
      anchor: m
    }) || k({
      id: j
    }) || n && k({
      id: j,
      anchor: n
    }) || function (a, b, c, d) {
      let e = [];
      for (let d of a.portsOf(b)) {
        let b = portAbsolutePoint(a, d);
        b && e.push({
          id: d,
          d: Math.hypot(b.x - c.x, b.y - c.y)
        });
      }
      for (let {
        id: a
      } of (e.sort((a, b) => a.d - b.d), e)) {
        let b = d({
          id: a
        });
        if (b) return b;
      }
      return null;
    }(a, j, b, k);
  if (o) return o;
  let p = i[0];
  return l(undefined === p ? m ? {
    id: j,
    anchor: m
  } : {
    id: j
  } : {
    id: p
  });
}
// Accepted target for a node or port id: the item itself, then each of the 16 outline anchors
export function connectTargetOnItem(a, b, c) {
  let d = acceptedTargetOf(c),
    e = d({
      id: b
    });
  if (e || !a.getNode(b)) return e;
  for (let c = 0; c < ANCHOR_STEPS; c++) {
    let e = outlineAnchorAtStep(a, b, c),
      f = e && d({
        id: b,
        anchor: e
      });
    if (f) return f;
  }
  return null;
}
// Every node and port id in the store that the accept function allows
export function validConnectTargetIds(a, b) {
  return function (a) {
    let b = [];
    for (let c of a.itemIds()) if (a.getNode(c)) for (let d of (b.push(c), a.portsOf(c))) b.push(d);
    return b;
  }(a).filter(c => null !== connectTargetOnItem(a, c, b));
}
// Bounds of a connect candidate: a port as a zero-size rect at its point, else the node's absolute bounds
export function connectItemBounds(a, b) {
  if (a.getPort(b)) {
    let c = portAbsolutePoint(a, b);
    return c ? {
      ...c,
      width: 0,
      height: 0
    } : undefined;
  }
  return a.getAbsoluteBounds(b);
}
// 16: anchor positions around the outline, one per sixteenth of a turn
let ANCHOR_STEPS = 16,
  ARROW_ANCHOR_STEP = {
    ArrowUp: 0,
    ArrowRight: 4,
    ArrowDown: 8,
    ArrowLeft: 12
  };
// Anchor where step k of 16 around the node (clockwise from the top) meets its outline
function outlineAnchorAtStep(a, b, c) {
  let d = a.getNode(b) ? nodeGeometryOf(a, b) : undefined;
  if (!d || d.bounds.width <= 0 || d.bounds.height <= 0) return;
  let e = c / ANCHOR_STEPS * 2 * Math.PI,
    f = nodeCenter(d),
    g = outlinePointToward(d, {
      x: f.x + Math.sin(e),
      y: f.y - Math.cos(e)
    });
  return g ? anchorFromPoint(d.bounds, g) : undefined;
}
// Keyboard anchor choice: arrow jumps to a side, Shift+arrow walks the outline; first accepted step, preferring one that differs from the current anchor
export function nextAnchorStep(a, b, c, d, e, f, g) {
  let h,
    i = undefined === (h = ARROW_ANCHOR_STEP[d]) ? null : e && null !== c ? (c + ("ArrowRight" === d || "ArrowDown" === d ? 1 : -1) + ANCHOR_STEPS) % ANCHOR_STEPS : h;
  if (null === i) return null;
  let j = "ArrowRight" === d || "ArrowDown" === d ? 1 : -1,
    k = null;
  for (let c = 0; c < ANCHOR_STEPS; c++) {
    let d = c * j;
    e || (d = c % 2 == 1 ? (c + 1) / 2 : -c / 2);
    let h = (i + d + ANCHOR_STEPS) % ANCHOR_STEPS,
      l = outlineAnchorAtStep(a, b, h),
      m = l && acceptedTargetOf(f)({
        id: b,
        anchor: l
      });
    if (m) {
      if (e && g && anchorsEqual(m.end.anchor, g)) {
        k ??= {
          step: h,
          target: m
        };
        continue;
      }
      return {
        step: h,
        target: m
      };
    }
  }
  return k;
}
// An edge end as an end ref { id, anchor? }: its port, its node with path anchor, or its free point
export function edgeEndRef(a, b) {
  let c = "from" === b ? a.fromPort : a.toPort;
  if (undefined !== c) return {
    id: c
  };
  let d = "from" === b ? a.path.fromAnchor : a.path.toAnchor,
    e = "from" === b ? a.from : a.to;
  if (null === e) {
    let c = ("from" === b ? a.path.fromPoint : a.path.toPoint) ?? {
      x: 0,
      y: 0
    };
    return {
      id: {
        x: c.x,
        y: c.y
      }
    };
  }
  return d ? {
    id: e,
    anchor: {
      ...d
    }
  } : {
    id: e
  };
}
// Two end ids are the same item, or points within 0.5 units
export function endIdsMatch(a, b) {
  return isPointEnd(a) || isPointEnd(b) ? isPointEnd(a) && isPointEnd(b) && 0.5 >= Math.hypot(a.x - b.x, a.y - b.y) : a === b;
}
// Whether an edge's end already is the given id and anchor
export function edgeEndMatches(a, b, c, d) {
  let e = edgeEndRef(a, b);
  return endIdsMatch(e.id, c) && anchorsEqual(e.anchor, d);
}
// { node geometry, anchor } for an end ref: a point as a zero-size node, a port via its node and anchor
function endGeometryOf(a, b) {
  if (isPointEnd(b.id)) return {
    node: freeEndGeometry(b.id)
  };
  let c = a.getPort(b.id),
    d = nodeGeometryOf(a, c ? c.node : b.id);
  if (!d) return;
  let e = c ? c.anchor : b.anchor;
  return e ? {
    node: d,
    anchor: e
  } : {
    node: d
  };
}
// Routes the connection preview between a fixed end and a moving end with the given path config and marker lengths
export function routePreviewPath(a, b, c, d, e, f = {}) {
  let g = endGeometryOf(a, b);
  if (!g) return null;
  let h = "x" in c ? {
    node: freeEndGeometry(c)
  } : endGeometryOf(a, c);
  if (!h) return null;
  let i = h.anchor,
    [j, k] = "to" === d ? [g, h] : [h, g],
    l = "to" === d ? g.anchor : i,
    m = "to" === d ? i : g.anchor,
    {
      fromAnchor: n,
      toAnchor: o,
      fromPoint: p,
      toPoint: q,
      ...r
    } = e,
    s = {
      ...r,
      ...(l ? {
        fromAnchor: l
      } : {}),
      ...(m ? {
        toAnchor: m
      } : {})
    },
    t = b => isPointEnd(b) || undefined !== a.getPort(b),
    u = t(b.id),
    v = "x" in c || t(c.id);
  return routeEdge(s, j.node, k.node, f, undefined, "to" === d ? {
    from: u,
    to: v
  } : {
    from: v,
    to: u
  });
}
// Where an end attaches: { point, exact, free? }, exact when on the outline or a port, else the node's centre
export function endAttachPoint(a, b) {
  if (isPointEnd(b.id)) return {
    point: {
      x: b.id.x,
      y: b.id.y
    },
    exact: true,
    free: true
  };
  let c = endGeometryOf(a, b);
  if (!c) return null;
  if (!c.anchor) return {
    point: nodeCenter(c.node),
    exact: false
  };
  let d = anchorPoint(c.node, c.anchor);
  return {
    point: d,
    exact: undefined !== a.getPort(b.id) || !pointInsideNode(c.node, d)
  };
}
// Where F puts a free end: the proposed point, or 4 grid units right of the fixed end's node
export function defaultFreeEndPoint(a, b, c, d) {
  if (c && isPointEnd(c.id)) return roundPoint(c.id);
  if (c && !endIdsMatch(c.id, b.id)) {
    let b = endAttachPoint(a, c);
    return b ? roundPoint(b.point) : null;
  }
  let e = endAttachPoint(a, b);
  if (!e) return null;
  let f = 4 * d;
  if (isPointEnd(b.id)) return roundPoint({
    x: e.point.x + f,
    y: e.point.y
  });
  let g = a.getPort(b.id)?.node ?? b.id,
    h = a.getAbsoluteBounds(g);
  return roundPoint({
    x: (h ? Math.max(h.x + h.width, e.point.x) : e.point.x) + f,
    y: e.point.y
  });
}
// Id among candidates whose bounds centre is nearest a point
export function nearestConnectCandidate(a, b, c) {
  let d = null;
  for (let e of c) {
    let c = connectItemBounds(a, e);
    if (!c) continue;
    let f = Math.hypot(c.x + c.width / 2 - b.x, c.y + c.height / 2 - b.y);
    (!d || f < d.d) && (d = {
      id: e,
      d: f
    });
  }
  return d?.id ?? null;
}

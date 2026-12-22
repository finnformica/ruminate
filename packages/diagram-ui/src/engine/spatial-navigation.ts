// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// Unit vectors for left/right/up/down
export let DIRECTION_VECTORS = {
    left: {
      x: -1,
      y: 0
    },
    right: {
      x: 1,
      y: 0
    },
    up: {
      x: 0,
      y: -1
    },
    down: {
      x: 0,
      y: 1
    }
  },
  rectCentre = a => ({
    x: a.x + a.width / 2,
    y: a.y + a.height / 2
  }),
  ARROW_KEY_DIRECTIONS = {
    ArrowLeft: "left",
    ArrowRight: "right",
    ArrowUp: "up",
    ArrowDown: "down"
  };
// Spatial navigation: among {id, rect} candidates, the best one in a direction from a rect (in-cone first, then forward distance + 2x lateral, then id); null when none
export function nearestInDirection(a, b, c) {
  let d = rectCentre(a),
    e = DIRECTION_VECTORS[c],
    f = null;
  for (let a of b) {
    var g, h;
    let b = rectCentre(a.rect),
      c = b.x - d.x,
      i = b.y - d.y,
      j = c * e.x + i * e.y;
    if (j <= 0) continue;
    let k = Math.abs(c * e.y - i * e.x),
      l = {
        id: a.id,
        inCone: k <= j,
        score: j + 2 * k,
        side: k
      };
    (!f || (g = l, h = f, g.inCone !== h.inCone ? g.inCone : g.score !== h.score ? g.score < h.score : g.side !== h.side ? g.side < h.side : g.id < h.id)) && (f = l);
  }
  return f?.id ?? null;
}
// Three-way string comparison for stable id ordering
export function compareIds(a, b) {
  return a === b ? 0 : a < b ? -1 : 1;
}
// Of {id, point} entries, the id with the smallest y, then x, then id (the first item to enter)
export function topLeftmostId(a) {
  let b = null;
  for (let c of a) (!b || c.point.y < b.point.y || c.point.y === b.point.y && (c.point.x < b.point.x || c.point.x === b.point.x && c.id < b.id)) && (b = c);
  return b?.id ?? null;
}
// A port's absolute position from the store: node bounds plus anchor fraction and offset
export function portAbsolutePoint(a, b) {
  let c = a.getPort(b),
    d = c ? a.getAbsoluteBounds(c.node) : undefined;
  if (!c || !d) return;
  let {
    anchor: e
  } = c;
  return {
    x: d.x + e.x * d.width + (e.offsetX ?? 0),
    y: d.y + e.y * d.height + (e.offsetY ?? 0)
  };
}
// The rect spatial navigation uses for an item: a zero-size rect at a port's point or a free edge's midpoint, else the node's absolute bounds
export function navigationRectOf(a, b) {
  let c = a.getPort(b) ? portAbsolutePoint(a, b) : freeEdgeMidpoint(a, b);
  return c ? {
    ...c,
    width: 0,
    height: 0
  } : a.getAbsoluteBounds(b);
}
// Midpoint of an edge whose both ends are free points (undefined otherwise or when unresolved)
export function freeEdgeMidpoint(a, b) {
  let c = a.getEdge(b),
    d = c?.path.fromPoint,
    e = c?.path.toPoint;
  if (c && null === c.from && null === c.to && d && e && a.isEdgeResolved(b)) return {
    x: (d.x + e.x) / 2,
    y: (d.y + e.y) / 2
  };
}
// Centre of an item id for navigation (a non-string argument is already a point and is returned as is)
export function navigationCentreOf(a, b) {
  if ("string" != typeof b) return b;
  let c = navigationRectOf(a, b);
  return c ? rectCentre(c) : undefined;
}
// The resolved edges at a node or port as {id, outgoing, incoming, other}, `other` being the far end (port, node or point)
export function connectionsOf(a, b) {
  let c = a.getPort(b),
    d = [],
    e = (a, b) => "from" === b ? a.fromPort ?? a.from ?? a.path.fromPoint : a.toPort ?? a.to ?? a.path.toPoint;
  for (let f of a.edgesOf(c ? c.node : b)) {
    let g = a.getEdge(f);
    if (g && a.isEdgeResolved(f)) if (c) {
      let a = g.fromPort === b,
        c = g.toPort === b;
      if (!a && !c) continue;
      d.push({
        id: f,
        outgoing: a,
        incoming: c,
        other: e(g, a ? "to" : "from")
      });
    } else {
      let a = g.from === b,
        c = a ? g.to ?? e(g, "to") : g.from ?? e(g, "from");
      d.push({
        id: f,
        outgoing: a,
        incoming: g.to === b,
        other: c
      });
    }
  }
  return d;
}
// Sorts item ids into reading order: rows by vertical overlap, left to right within a row (Enter into a node's ports and children)
export function readingOrderOf(a, b) {
  let c = [];
  for (let d of b) {
    let b = navigationRectOf(a, d);
    b && c.push({
      id: d,
      rect: b
    });
  }
  return function (a) {
    let b = [...a].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x || compareIds(a.id, b.id)),
      c = [],
      d = [],
      e = () => {
        for (let a of (d.sort((a, b) => a.rect.x - b.rect.x || compareIds(a.id, b.id)), d)) c.push(a.id);
        d = [];
      };
    for (let a of b) {
      let b = d[0],
        c = a.rect.y + a.rect.height / 2;
      b && (c < b.rect.y || c > b.rect.y + b.rect.height) && e(), d.push(a);
    }
    return e(), c;
  }(c);
}

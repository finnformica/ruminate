// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { heldGroupOffset } from "../components/drag-handle"
import { edgeEndName, itemNameOf } from "../engine/messages"
import { ARROW_KEY_DIRECTIONS, DIRECTION_VECTORS } from "../engine/spatial-navigation"
import { nonGroupParentOf } from "../geometry/node-tree-geometry"

// { x: 0, y: 0 }
export let NO_OFFSET = {
  x: 0,
  y: 0
};
// Where a node drag starts: a group's held offset, else the node's x/y
export function dragStartPosition(a, b, c) {
  let d = a.getNode(b);
  if (d) return d.group ? heldGroupOffset(a, b, c) : {
    x: d.x,
    y: d.y
  };
}
// Start positions map plus a delta, as NodeChange-like { id, x, y } list
export function positionsShiftedBy(a, b) {
  return [...a].map(([a, c]) => ({
    id: a,
    x: c.x + b.x,
    y: c.y + b.y
  }));
}
// Splits reported changes into dragged nodes, their ancestors/frames (others) and ignored ids
export function splitDragChanges(a, b, c) {
  let d = new Set(b),
    e = new Set();
  for (let c of b) {
    let b = a.getNode(c)?.parentId;
    for (let c = 0; undefined !== b && c <= 64; c++) e.add(b), b = a.getNode(b)?.parentId;
  }
  let f = [],
    g = [],
    h = [];
  for (let b of c) {
    let {
        id: c,
        x: i,
        y: j
      } = b,
      k = nonGroupParentOf(a, c);
    d.has(c) ? f.push({
      id: c,
      x: i,
      y: j
    }) : e.has(c) ? g.push({
      ...b
    }) : undefined !== k && e.has(k) ? g.push({
      id: c,
      x: i,
      y: j
    }) : h.push(c);
  }
  return {
    dragged: f,
    others: g,
    ignored: h
  };
}
// Sum of the displacement of a node's ancestors in a change list (zero if an excluded ancestor is met)
export function ancestorsShift(a, b, c, d = () => undefined, e = new Set()) {
  let f = new Map(c.map(a => [a.id, a])),
    g = 0,
    h = 0,
    i = a.getNode(b)?.parentId;
  for (let b = 0; undefined !== i && b <= 64; b++) {
    if (e.has(i)) return {
      x: 0,
      y: 0
    };
    let b = a.getNode(i),
      c = f.get(i),
      j = d(i) ?? b;
    j && c && (g += c.x - j.x, h += c.y - j.y), i = b?.parentId;
  }
  return {
    x: g,
    y: h
  };
}
// Returns a closure that, after changes, yields the ' X grew' message for groups whose size changed
export function groupGrowthSuffix(a, b, c) {
  let d = b => {
      let c = a.getNode(b);
      return `${c?.width},${c?.height}`;
    },
    e = b.filter(a => undefined !== a.width || undefined !== a.height),
    f = e.map(a => d(a.id));
  return () => {
    let b = e.filter((a, b) => d(a.id) !== f[b]),
      g = b[0];
    return g ? ` ${c()(a.getNode(g.id)?.label ?? g.id, b.length)}` : "";
  };
}
// Arrow key to a nudge delta of one grid step (four with Shift)
export function nudgeDeltaForKey(a, b, c) {
  let d = ARROW_KEY_DIRECTIONS[a];
  if (!d) return null;
  let e = b ? 4 * c : c,
    f = DIRECTION_VECTORS[d];
  return {
    x: f.x * e,
    y: f.y * e
  };
}
// setTimeout returning its clear function (default setTimer)
export let timerAfter = (a, b) => {
    let c = setTimeout(a, b);
    return () => clearTimeout(c);
  },
  onNextFrame = a => {
    "function" == typeof requestAnimationFrame ? requestAnimationFrame(() => a()) : setTimeout(a, 16);
  };
// A node's label, an edge's label or generated edge name, or a port's spoken name
export function itemAccessibleName(a, b) {
  let {
      store: c,
      messages: d
    } = a,
    e = c.getNode(b);
  if (e) return e.label;
  let f = c.getEdge(b);
  return f ? f.label ? f.label : d.current.edgeName(edgeEndName(c, d.current, f, "from"), edgeEndName(c, d.current, f, "to")) : itemNameOf(c, d.current, b);
}

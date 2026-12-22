// Ported from diagram-ui's docs-site bundle (module 81244). See README.md.
import { isSelfOrDescendantOf } from "../geometry/live-geometry"
import { absoluteContentOriginOf } from "../geometry/node-tree-geometry"
import { closestPointOnPath } from "../motion/path-geometry"
import { shapeGeometryOf } from "../shapes/shape-geometry"

// sizesEqual(a, b): same width and height
export let sizesEqual = (a, b) => a.width === b.width && a.height === b.height,
  RESIZE_HANDLE_POSITIONS = new Set(["top", "right", "bottom", "left", "top-left", "top-right", "bottom-right", "bottom-left"]),
  pointerWithin = ({
    pointer: a,
    candidates: b
  }) => b.filter(({
    bounds: b
  }) => a.x >= b.x && a.x <= b.x + b.width && a.y >= b.y && a.y <= b.y + b.height).sort((a, b) => {
    let c, d;
    return (c = a.bounds).width * c.height - (d = b.bounds).width * d.height;
  }).map(a => a.id);
// dropCandidatesOf(graph, draggedIds, queryRect, zOrder?): nodes from the spatial index inside queryRect that are not the dragged nodes or their descendants, as { id, bounds, shape }, sorted by descending zOrder.get(id) when a zOrder map is given (export F)
export function dropCandidatesOf(a, b, c, d) {
  let e = [];
  for (let d of a.queryNodes(c)) {
    if (b.some(b => isSelfOrDescendantOf(a, b, d))) continue;
    let c = a.getAbsoluteBounds(d),
      f = a.getNode(d)?.shape;
    c && f && e.push({
      id: d,
      bounds: c,
      shape: f
    });
  }
  return d && e.sort((a, b) => (d.get(b.id) ?? 0) - (d.get(a.id) ?? 0)), e;
}
// edgeDropCandidatesOf(graph, edgeGeometryStore, draggedIds, queryRect, pointer): edges near the drag whose ends are not on a dragged node, each with its nearest point to the pointer { id, point, at, distance } (export f)
export function edgeDropCandidatesOf(a, b, c, d, e) {
  let f = [];
  for (let g of b.queryEdges(d)) {
    let d = a.getEdge(g);
    if (!d) continue;
    let h = b => null !== b && c.some(c => isSelfOrDescendantOf(a, c, b));
    if (h(d.from) || h(d.to)) continue;
    let i = b.get(g)?.segments,
      j = i && closestPointOnPath(i, e);
    j && f.push({
      id: g,
      point: j.point,
      at: j.at,
      distance: j.distance
    });
  }
  return f;
}
// pickDropTarget(ids, dragged, canDrop, kindOf = () => 'node'): the first collision canDrop({ dragged, target, kind }) accepts as { id, kind, accepted: true }; with none accepted the first id with accepted: false (shown as data-drag-over='rejected'); null with no ids (export E)
export function pickDropTarget(a, b, c, d = () => "node") {
  let e = a[0];
  if (undefined === e) return null;
  if (!c) return {
    id: e,
    kind: d(e),
    accepted: true
  };
  for (let e of a) {
    let a = d(e);
    if (c({
      dragged: b,
      target: e,
      kind: a
    })) return {
      id: e,
      kind: a,
      accepted: true
    };
  }
  return {
    id: e,
    kind: d(e),
    accepted: false
  };
}
// relativeChangesOf(graph, changes, targetId): each { id, x, y } change (in its parent's coordinates) re-expressed relative to targetId's content origin: DropTarget.relativeChanges (export _)
export function relativeChangesOf(a, b, c) {
  let d = absoluteContentOriginOf(a, c) ?? {
    x: 0,
    y: 0
  };
  return b.map(({
    id: b,
    x: c,
    y: e
  }) => {
    let f = a.getNode(b)?.parentId,
      g = undefined !== f && absoluteContentOriginOf(a, f) || {
        x: 0,
        y: 0
      };
    return {
      id: b,
      x: g.x + c - d.x,
      y: g.y + e - d.y
    };
  });
}
// pointerOnEdge({ threshold = 12 }) from diagram-ui/collisions: a CollisionDetection returning edges whose nearest point is within threshold screen px (threshold / zoom) of the pointer, nearest first
export function pointerOnEdge(a = {}) {
  let b = a.threshold ?? 12;
  return ({
    edges: a,
    zoom: c
  }) => a.filter(a => a.distance <= b / c).sort((a, b) => a.distance - b.distance).map(a => a.id);
}
// CollisionDetection shapeIntersection({ pointer, candidates }) from diagram-ui/collisions: candidates whose shape outline contains the pointer (pointer no farther from the centre than the outline crossing in that direction), smallest area first
export const shapeIntersection = ({
  pointer: a,
  candidates: b
}) => b.filter(({
  bounds: b,
  shape: c
}) => {
  let d = {
      x: b.x + b.width / 2,
      y: b.y + b.height / 2
    },
    e = a.x - d.x,
    f = a.y - d.y;
  if (0 === e && 0 === f) return b.width > 0 && b.height > 0;
  let g = shapeGeometryOf(c).intersect(b, d, a);
  return null !== g && Math.hypot(e, f) <= Math.hypot(g.x - d.x, g.y - d.y) + 1e-9;
}).sort((a, b) => {
  let c, d;
  return (c = a.bounds).width * c.height - (d = b.bounds).width * d.height;
}).map(a => a.id);

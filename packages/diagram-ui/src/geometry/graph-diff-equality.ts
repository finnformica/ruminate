// Ported from diagram-ui's docs-site bundle (module 43809). See README.md.
import { anchorsEqual } from "./anchor"
import { plainValueEqual } from "../motion/edge-compare"
import { ZERO_INSETS, insetsEqual } from "../motion/geometry"

// shared empty Set returned by childrenOf / portsOf for ids with no entries
export let EMPTY_ID_SET = new Set();
// nodeGeometryEquals(a, b): same x, y, width, height, parentId, insets, group flag and padding
export function nodeGeometryEquals(a, b) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.parentId === b.parentId && insetsEqual(a.insets ?? ZERO_INSETS, b.insets ?? ZERO_INSETS) && a.group === b.group && insetsEqual(a.padding ?? ZERO_INSETS, b.padding ?? ZERO_INSETS);
}
// nodeEntriesEqual(a, b): nodeGeometryEquals plus label and deep-equal shape; the equality the graph diff uses for nodes
export function nodeEntriesEqual(a, b) {
  return nodeGeometryEquals(a, b) && a.label === b.label && plainValueEqual(a.shape, b.shape);
}
// portPlacementEquals(a, b): same node and anchorsEqual
export function portPlacementEquals(a, b) {
  return a.node === b.node && anchorsEqual(a.anchor, b.anchor);
}
// portPlacementEquals plus label; the graph diff's port equality
export function portEntriesEqual(a, b) {
  return portPlacementEquals(a, b) && a.label === b.label;
}
// edgeEntriesEqual(a, b): same from, to, fromPort, toPort, label and deep-equal path
export function edgeEntriesEqual(a, b) {
  return a.from === b.from && a.to === b.to && a.fromPort === b.fromPort && a.toPort === b.toPort && a.label === b.label && plainValueEqual(a.path, b.path);
}
// recordEntryChange(changes, id, prev, next, equals): pushes id onto changes.added / removed / updated as appropriate; returns whether anything changed
export function recordEntryChange(a, b, c, d, e) {
  if (!c && !d) return false;
  if (c) {
    if (d) {
      if (e(c, d)) return false;
      a.updated.push(b);
    } else a.removed.push(b);
  } else a.added.push(b);
  return true;
}
// multiMapAdd(map, key, value): add value to the Set under key, creating it
export function multiMapAdd(a, b, c) {
  let d = a.get(b);
  d || (d = new Set(), a.set(b, d)), d.add(c);
}
// multiMapDelete(map, key, value): remove value from the Set under key, dropping the key when empty
export function multiMapDelete(a, b, c) {
  let d = a.get(b);
  d && (d.delete(c), 0 === d.size && a.delete(b));
}

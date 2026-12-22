// Ported from diagram-ui's docs-site bundle (module 43809). See README.md.
// unionBoundsWithPadding(rects, padding: Insets): the box around every rect grown by the padding; undefined for an empty list (a group's bounds from its members)
export function unionBoundsWithPadding(a, b) {
  let c = 1 / 0,
    d = 1 / 0,
    e = -1 / 0,
    f = -1 / 0;
  for (let b of a) c = Math.min(c, b.x), d = Math.min(d, b.y), e = Math.max(e, b.x + b.width), f = Math.max(f, b.y + b.height);
  if (!(c > e)) return {
    x: c - b.left,
    y: d - b.top,
    width: e - c + b.left + b.right,
    height: f - d + b.top + b.bottom
  };
}
// nonGroupParentOf(graph, id): the nearest ancestor that is not a group (groups are transparent containers); undefined at the top level
export function nonGroupParentOf(a, b) {
  let c = a.getNode(b)?.parentId;
  for (let b = 0; undefined !== c && b < 1e3; b++) {
    let b = a.getNode(c);
    if (!b?.group) break;
    c = b.parentId;
  }
  return c;
}
// groupMembersOf(graph, groupId): the group's non-group descendants, nested groups flattened (depth-limited to 1000)
export function groupMembersOf(a, b) {
  let c = [],
    d = (b, e) => {
      for (let f of a.childrenOf(b)) a.getNode(f)?.group ? e < 1e3 && d(f, e + 1) : c.push(f);
    };
  return d(b, 0), c;
}
// isGroupId(graph, id): id is defined and its node has group === true
export function isGroupId(a, b) {
  return undefined !== b && a.getNode(b)?.group === true;
}
// { x: 0, y: 0 } shared constant
let ZERO_POINT = {
  x: 0,
  y: 0
};
// insetsOriginOf(node): the node's content origin offset { x: insets.left, y: insets.top }, ZERO_POINT without insets
export function insetsOriginOf(a) {
  let b = a?.insets;
  return b ? {
    x: b.left,
    y: b.top
  } : ZERO_POINT;
}
// absoluteContentOriginOf(graph, id): the node's absolute position plus its insets, i.e. where its children's coordinates start
export function absoluteContentOriginOf(a, b) {
  let c = a.getAbsolutePosition(b),
    d = insetsOriginOf(a.getNode(b));
  return c && {
    x: c.x + d.x,
    y: c.y + d.y
  };
}

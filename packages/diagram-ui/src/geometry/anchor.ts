// Ported from diagram-ui's docs-site bundle (module 64000). See README.md.
// { start: 0, center: 0.5, end: 1 }: AnchorValue keywords as fractions
let ANCHOR_KEYWORD_VALUES = {
  start: 0,
  center: 0.5,
  end: 1
};
// anchorValueOf(value: AnchorValue): the number itself or the keyword's fraction (0 for an unknown keyword)
function anchorValueOf(a) {
  return "number" == typeof a ? a : ANCHOR_KEYWORD_VALUES[a] ?? 0;
}
// resolveAnchor(anchor): { x, y } as numbers, keeping offsetX / offsetY only when set (export v)
export function resolveAnchor(a) {
  let b = {
    x: anchorValueOf(a.x),
    y: anchorValueOf(a.y)
  };
  return a.offsetX && (b.offsetX = a.offsetX), a.offsetY && (b.offsetY = a.offsetY), b;
}
// anchorsEqual(a, b): same x, y and offsets (missing offsets count as 0); identity when either is missing (export u)
export function anchorsEqual(a, b) {
  return a && b ? a.x === b.x && a.y === b.y && (a.offsetX ?? 0) === (b.offsetX ?? 0) && (a.offsetY ?? 0) === (b.offsetY ?? 0) : a === b;
}

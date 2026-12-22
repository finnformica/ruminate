// Ported from diagram-ui's docs-site bundle (module 25715). See README.md.
// isNumberKind(value, kind): finite number, and for 'positive' > 0, for 'nonNegative' >= 0 ('finite' accepts any finite)
export function isNumberKind(a, b) {
  return !!Number.isFinite(a) && ("finite" === b || ("positive" === b ? a > 0 : a >= 0));
}
// numberOrDefault(value, kind, fallback, label): value when defined and isNumberKind, else fallback; 4th arg (a prop label) is unused in this build
export function numberOrDefault(a, b, c, d) {
  return undefined === a ? c : isNumberKind(a, b) ? a : c;
}

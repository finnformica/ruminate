// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// Deduplicates an id array preserving order
export let uniqueIds = a => [...new Set(a)];
// {added, removed} between two id arrays
export function diffIds(a, b) {
  let c = new Set(a),
    d = new Set(b);
  return {
    added: [...d].filter(a => !c.has(a)),
    removed: [...c].filter(a => !d.has(a))
  };
}
// Next selection for a pointer press: unchanged in mode 'none', toggled with a modifier key, else just the pressed id
export function selectionAfterClick(a, b, c, d) {
  return "none" === d ? a : c ? toggleInSelection(a, b, d) : [b];
}
// Toggles an id in the selection per mode ('none' leaves it, 'single' replaces, 'multiple' adds/removes)
export function toggleInSelection(a, b, c) {
  if ("none" === c) return a;
  let d = a.includes(b);
  return "single" === c ? d ? [] : [b] : d ? a.filter(a => a !== b) : [...a, b];
}

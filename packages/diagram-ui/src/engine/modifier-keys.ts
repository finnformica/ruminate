// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// Equality of a focus-store state {tabStop, focused}
export let sameFocusState = (a, b) => a.tabStop === b.tabStop && a.focused === b.focused,
  MODIFIER_KEYS = ["Alt", "Shift", "Meta", "Control"];
// Resolves a boolean | (event) => boolean option (e.g. resizeFromCenter) against an event; undefined means altKey
export function modifierHeld(a, b) {
  return undefined === a ? b.altKey : "function" == typeof a ? a(b) : a;
}
// Capturing window keydown/keyup listener for non-repeated modifier keys; returns the unsubscribe
export function listenModifierKeys(a) {
  let b = b => {
    !b.repeat && MODIFIER_KEYS.includes(b.key) && a(b);
  };
  return window.addEventListener("keydown", b, true), window.addEventListener("keyup", b, true), () => {
    window.removeEventListener("keydown", b, true), window.removeEventListener("keyup", b, true);
  };
}

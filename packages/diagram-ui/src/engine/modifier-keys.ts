// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import type { FocusState } from "./focus-store"

// Equality of a focus-store state {tabStop, focused}
export const sameFocusState = (a: FocusState, b: FocusState): boolean =>
  a.tabStop === b.tabStop && a.focused === b.focused

// Alt, Shift, Meta, Control: the keys whose press/release re-runs drag modifiers
const MODIFIER_KEYS: readonly string[] = ["Alt", "Shift", "Meta", "Control"]

// Resolves a boolean | (event) => boolean option (e.g. resizeFromCenter) against an event; undefined means altKey
export function modifierHeld<E extends { altKey: boolean }>(
  option: boolean | ((event: E) => boolean) | undefined,
  event: E,
): boolean {
  if (option === undefined) return event.altKey
  return typeof option === "function" ? option(event) : option
}

// Capturing window keydown/keyup listener for non-repeated modifier keys; returns the unsubscribe
export function listenModifierKeys(listener: (event: KeyboardEvent) => void): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (!event.repeat && MODIFIER_KEYS.includes(event.key)) listener(event)
  }
  window.addEventListener("keydown", onKey, true)
  window.addEventListener("keyup", onKey, true)
  return () => {
    window.removeEventListener("keydown", onKey, true)
    window.removeEventListener("keyup", onKey, true)
  }
}

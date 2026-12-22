// Ported from diagram-ui's docs-site bundle (module 44572). See README.md.
import { useEffectEvent, useId, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { useDiagramContext } from "../hooks"

// Frozen-by-convention empty array returned as the server snapshot
let EMPTY_SHORTCUT_LINES = [],
  getEmptyShortcutLines = () => EMPTY_SHORTCUT_LINES;
// useSyncExternalStore(store.subscribe, store.get, empty server snapshot) over a { subscribe, get } store
export function useStoreValue(a) {
  return useSyncExternalStore(a.subscribe, a.get, getEmptyShortcutLines);
}
// The modal <dialog data-diagram-help> opened by `?`: title, a <dl> of ShortcutLine kbd rows (data-shortcut / data-app-shortcut), a close button; restores focus and calls onClose on close
export function ShortcutHelpDialog({
  messages: a,
  store: d,
  onClose: e
}) {
  let f,
    g = useRef(null),
    h = `diagram-help${useId().replace(/[^\w-]/g, "")}`;
  f = useEffectEvent(e), useLayoutEffect(() => {
    let a = g.current;
    if (!a) return;
    let b = document.activeElement,
      c = () => {
        b?.focus?.({
          preventScroll: true
        }), f();
      };
    return a.addEventListener("close", c), a.open || a.showModal?.(), () => a.removeEventListener("close", c);
  }, [g]);
  let i = useStoreValue(d);
  return <dialog ref={g} aria-labelledby={h} data-diagram-help=""><h2 id={h}>{a.helpTitle}</h2><dl>{i.map(({
        id: a,
        keys: c,
        description: d
      }, e) => <div key={a ?? e} data-shortcut={a} data-app-shortcut={a ? undefined : ""}><dt>{c.map((a, c) => <span key={c}>{c > 0 ? " " : null}<kbd>{a}</kbd></span>)}</dt><dd>{d}</dd></div>)}</dl><button type="button" onClick={() => g.current?.close()}>{a.helpClose}</button></dialog>;
}
// True for an element with tabIndex >= 0 that is not :disabled and not a hidden input; used by the Viewport module (L15173, L15375, L15410)
export function isFocusableElement(a) {
  return !(a.tabIndex < 0 || a.matches(":disabled")) && !(a instanceof HTMLInputElement && "hidden" === a.type);
}
// Public hook: the ShortcutLine[] the help lists, read from context.shortcuts through useStoreValue
export function useShortcuts() {
  return useStoreValue(useDiagramContext("useShortcuts").shortcuts);
}

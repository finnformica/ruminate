// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useLayoutEffect } from "react"
import { useEngine } from "../engine/contexts"

// tabIndex, data-focused and aria-describedby for an item's roving-focus state
function focusAttrsOf(a, b, c) {
  let d = b;
  return a.focused && c && (d = b ? `${b} ${c}` : c), {
    tabIndex: a.tabStop ? 0 : -1,
    "data-focused": a.focused ? "" : undefined,
    "aria-describedby": d
  };
}
// Writes the roving-focus attributes onto an element
function applyFocusAttrs(a, b) {
  if (!a) return;
  a.setAttribute("tabindex", String(b.tabIndex)), undefined === b["data-focused"] ? a.removeAttribute("data-focused") : a.setAttribute("data-focused", "");
  let c = b["aria-describedby"];
  undefined === c ? a.removeAttribute("aria-describedby") : a.setAttribute("aria-describedby", c);
}
// Hook: registers the item element, mirrors focus state to the DOM, returns the initial focus attributes
export function useItemFocusAttrs(a, b, d, e, f, g) {
  let {
      focus: h,
      items: i,
      summaryId: j
    } = useEngine(a),
    k = g ? j : null;
  return useLayoutEffect(() => {
    let a = d.current;
    if (!e || !a) return;
    applyFocusAttrs(a, focusAttrsOf(h.getState(b), f, k));
    let c = h.subscribe(b, b => applyFocusAttrs(a, focusAttrsOf(b, f, k))),
      g = i.register(b, a);
    return () => {
      c(), g();
    };
  }, [h, i, b, d, e, k, f]), focusAttrsOf(h.getState(b), f, k);
}
// Selects an item from the keyboard, extending in multi mode (shift), never a port
export function selectByKeyboard(a, b, c, d) {
  var e, f;
  let {
    selection: g,
    store: h
  } = a;
  if (h.getPort(b) || !g.isSelectable(b) || d && g.get().length > 0) return;
  let i = (e = g.get(), f = g.getMode(), "none" === f ? e : c && "single" !== f ? e.includes(b) ? e : [...e, b] : [b]);
  g.request(i, "keyboard", true);
}
// The node itself if selectable, else its nearest selectable ancestor (up to 64 levels)
export function selectableAncestorOf(a, b) {
  let {
    store: c,
    selection: d
  } = a;
  if (c.getNode(b)) return function (a, b, c) {
    if (c(a)) return;
    let d = b(a);
    for (let a = 0; undefined !== d && a <= 64; a++) {
      if (c(d)) return d;
      d = b(d);
    }
  }(b, a => c.getNode(a)?.parentId, d.isSelectable);
}
// Curried predicate: a node has a selectable self or ancestor
export let isSelectableOrInSelectable = a => b => undefined !== selectableAncestorOf(a, b);
// Appends the 'selected' message to an aria-description when selected
function joinSelectedDescription(a, b, c) {
  return a ? b ? `${b}, ${c}` : c : b;
}
// Writes data-selected and aria-description onto an element
function applySelectionAttrs(a, b, c, d) {
  if (!a) return;
  b ? a.setAttribute("data-selected", "") : a.removeAttribute("data-selected");
  let e = joinSelectedDescription(b, c, d);
  undefined === e ? a.removeAttribute("aria-description") : a.setAttribute("aria-description", e);
}
// Writes data-end-selected and data-end-focused from the edge ends store state
export function applyEndStateAttrs(a, b) {
  let c = (b, c) => null === c ? a?.removeAttribute(b) : a?.setAttribute(b, c);
  c("data-end-selected", b.selected), c("data-end-focused", b.focused);
}
// Hook: registers selectability, mirrors selected/preview/end state to the DOM, returns initial attributes
export function useItemSelectionAttrs(a, b, d, e, f, g, h, i) {
  let {
    selection: j,
    messages: k
  } = useEngine(a);
  useLayoutEffect(() => j.setSelectable(b, d), [j, b, d]), useLayoutEffect(() => {
    if (!f) return;
    applySelectionAttrs(e.current, j.isSelected(b), g, k.current.selected);
    let a = a => e.current?.toggleAttribute("data-selection-preview", a);
    a(j.isPreviewed(b));
    let c = j.subscribe(b, a => applySelectionAttrs(e.current, a, g, k.current.selected)),
      d = j.subscribePreview(b, a);
    h && applyEndStateAttrs(e.current, h.getState(b));
    let i = h?.subscribe(b, a => applyEndStateAttrs(e.current, a));
    return () => {
      c(), d(), i?.();
    };
  }, [j, k, b, e, f, g, h, i]);
  let l = j.isSelected(b);
  return {
    "data-selected": l ? "" : undefined,
    "aria-description": joinSelectedDescription(l, g, k.current.selected)
  };
}

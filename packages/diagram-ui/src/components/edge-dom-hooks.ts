// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useLayoutEffect } from "react"
import { applyEndStateAttrs } from "./item-state-attrs"

// Reads --diagram-transition-duration/easing from an element's computed style
export function transitionVarsOf(a) {
  if (!a) return {};
  let b = getComputedStyle(a);
  return {
    duration: b.getPropertyValue("--diagram-transition-duration"),
    easing: b.getPropertyValue("--diagram-transition-easing")
  };
}
// Hook: subscribes to an edge's geometry in the edges store while enabled
export function useEdgeGeometrySubscription(a, b, d, e, f) {
  useLayoutEffect(() => {
    if (d) return a.subscribe(b, a => {
      a && e(a);
    });
  }, [a, b, d, f]);
}
// Sets an empty attribute or removes it
function toggleBooleanAttr(a, b, c) {
  c ? a.setAttribute(b, "") : a.removeAttribute(b);
}
// Hook: mirrors an edge's selected, focused, selection-preview and end state attributes onto a detached element
export function useMirroredEdgeState(a, b, d, e, f, g) {
  useLayoutEffect(() => {
    let c = f.current;
    if (!g || !c) return;
    let h = a => toggleBooleanAttr(c, "data-selected", a),
      i = a => toggleBooleanAttr(c, "data-selection-preview", a);
    h(a.isSelected(e)), toggleBooleanAttr(c, "data-focused", b.getState(e).focused), i(a.isPreviewed(e)), applyEndStateAttrs(c, d.getState(e));
    let j = a.subscribe(e, h),
      k = b.subscribe(e, a => toggleBooleanAttr(c, "data-focused", a.focused)),
      l = a.subscribePreview(e, i),
      m = d.subscribe(e, a => applyEndStateAttrs(c, a));
    return () => {
      j(), k(), l(), m();
    };
  }, [a, b, d, e, f, g]);
}

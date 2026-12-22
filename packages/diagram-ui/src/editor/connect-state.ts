// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useLayoutEffect, useRef } from "react"
import { endIdsMatch } from "./connect-targets"
import { anchorsEqual } from "../geometry/anchor"
import { isPointEnd } from "../paths/path-data"

// WeakMap from a ConnectHandle element to its fromAnchor
export let connectHandleAnchors = new WeakMap(),
  overStateOfTarget = a => ({
    id: a.end.id,
    anchor: a.end.anchor,
    accepted: a.accepted,
    fixed: a.fixed,
    over: a.end.over,
    proposed: a.proposed
  });
// Merges an end with the accept result into an over state (rejected when null)
export function endWithResolution(a, b) {
  if (!b) return {
    ...a,
    accepted: false
  };
  let c = b.end === a ? undefined : a;
  return {
    ...b.end,
    accepted: true,
    fixed: b.fixed,
    proposed: c
  };
}
// Alt, Shift, Meta, Control
export let CONNECT_MODIFIER_KEYS = new Set(["Alt", "Shift", "Meta", "Control"]);
// The end to try from an over state: its proposed end or { id, anchor, over }
export function proposedEndOf(a) {
  if (a.proposed) return a.proposed;
  let b = {
    id: a.id
  };
  return a.anchor && (b.anchor = a.anchor), undefined !== a.over && (b.over = a.over), b;
}
// from <-> to
export let oppositeEnd = a => "from" === a ? "to" : "from",
  copyPointEnd = a => isPointEnd(a) ? {
    x: a.x,
    y: a.y
  } : a;
// Two end refs have matching ids and equal anchors
export function endRefsEqual(a, b) {
  return a === b || !!a && !!b && endIdsMatch(a.id, b.id) && anchorsEqual(a.anchor, b.anchor);
}
// End ref { id, anchor? } of an accepted over state, else null
export function acceptedEndRefOf(a) {
  return a?.accepted ? a.anchor ? {
    id: a.id,
    anchor: a.anchor
  } : {
    id: a.id
  } : null;
}
// data-id of an element if it is inside the container
export function dataIdWithin(a, b) {
  return a && b.contains(a) ? a.getAttribute("data-id") : null;
}
// Hook: registers a (element, previewState) callback in the editor's previews set
export function useConnectionPreviewState(a, b, d) {
  let e = useRef(d);
  e.current = d, useLayoutEffect(() => {
    if (!a) return;
    let c = a => {
      b.current && e.current(b.current, a);
    };
    return a.previews.add(c), () => {
      a.previews.delete(c);
    };
  }, [a, b]);
}

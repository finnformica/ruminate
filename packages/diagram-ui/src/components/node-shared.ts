// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
import { useLayoutEffect } from "react"

// A point to a CSS `translate` value ("Xpx Ypx"), used by Node and Group.
export function translateOf(a) {
  return `${a.x}px ${a.y}px`;
}
// Linear interpolation a + (b - a) * t, used by Node's transition.
export let lerpNumber = (a, b, c) => a + (b - a) * c;
// Layout effect that calls store.sweepPorts(id) while the node/group is visible.
export function useSweepPorts(a, b, d) {
  useLayoutEffect(() => {
    d && a.sweepPorts(b);
  }, [a, b, d]);
}
// { kind: "rect" }: the shape a Group registers in the store.
export let GROUP_RECT_SHAPE = {
  kind: "rect"
};
// True when the node is in the store but has no box yet (an empty group): its element is hidden.
export function isRegisteredWithoutBounds(a, b, c) {
  return !c && undefined !== a.getNode(b);
}

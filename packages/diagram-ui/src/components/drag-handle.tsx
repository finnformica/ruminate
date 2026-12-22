// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useLayoutEffect } from "react"
import { Slot } from "./slot"
import { heldGroupBounds } from "../editor/held-bounds"
import { NO_OFFSET } from "../editor/node-drag-helpers"
import { EditorContext, ParentNodeContext } from "../engine/contexts"

// Diagram.DragHandle: div that counts itself in the editor's handles map for its node
export let DragHandle = function ({
  asChild: a = false,
  ref: d,
  ...e
}) {
  var f;
  let g = useContext(EditorContext),
    h = useContext(ParentNodeContext);
  f = g?.handles, useLayoutEffect(() => {
    if (f && undefined !== h) return f.set(h, (f.get(h) ?? 0) + 1), () => {
      let a = (f.get(h) ?? 1) - 1;
      a > 0 ? f.set(h, a) : f.delete(h);
    };
  }, [f, h]);
  let Component = a ? Slot : "div";
  return <Component ref={d} data-diagram-drag-handle="" {...e} />;
};
// Offset of a group's held bounds from its absolute position (zero for non-groups)
export function heldGroupOffset(a, b, c) {
  let d = heldGroupBounds(a, b, c),
    e = a.getAbsolutePosition(b);
  return d && e && a.getNode(b)?.group ? {
    x: d.x - e.x,
    y: d.y - e.y
  } : NO_OFFSET;
}
DragHandle.displayName = "Diagram.DragHandle";

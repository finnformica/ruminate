// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useLayoutEffect, type ElementType } from "react"
import { Slot, type AsChild } from "./slot"
import { withRef } from "../compat/with-ref"
import { heldGroupBounds, type HeldChangeOf } from "../editor/held-bounds"
import { NO_OFFSET } from "../editor/node-drag-helpers"
import { EditorContext, ParentNodeContext } from "../engine/contexts"
import type { Engine } from "../engine/types"
import type { NodeId, Point, Rect } from "../types"

/**
 * Narrows where a drag starts: a draggable node with a handle inside it moves only when pressed
 * inside a handle. Other props are passed to the `<div>`. With `asChild`, your element is the handle.
 */
export interface DragHandleProps extends React.ComponentPropsWithoutRef<"div">, AsChild {}

// Diagram.DragHandle: div that counts itself in the editor's handles map for its node
export const DragHandle = withRef<HTMLDivElement, DragHandleProps>(
  "Diagram.DragHandle",
  function DragHandle({ asChild = false, ref, ...props }) {
    const editor = useContext(EditorContext)
    const nodeId: NodeId | undefined = useContext(ParentNodeContext)
    const handles = editor?.handles
    useLayoutEffect(() => {
      if (handles && nodeId !== undefined) {
        handles.set(nodeId, (handles.get(nodeId) ?? 0) + 1)
        return () => {
          const remaining = (handles.get(nodeId) ?? 1) - 1
          if (remaining > 0) handles.set(nodeId, remaining)
          else handles.delete(nodeId)
        }
      }
    }, [handles, nodeId])
    const Component: ElementType = asChild ? Slot : "div"
    return <Component ref={ref} data-diagram-drag-handle="" {...props} />
  },
)

// Offset of a group's held bounds from its absolute position (zero for non-groups)
// TODO(port): belongs with `editor/node-drag-helpers.ts`, which imports it from here.
export function heldGroupOffset(
  store: Engine["store"],
  id: NodeId,
  held: HeldChangeOf | undefined,
): Point {
  const bounds: Rect | undefined = heldGroupBounds(store, id, held)
  const position: Point | undefined = store.getAbsolutePosition(id)
  if (bounds && position && store.getNode(id)?.group) {
    return { x: bounds.x - position.x, y: bounds.y - position.y }
  }
  return NO_OFFSET
}

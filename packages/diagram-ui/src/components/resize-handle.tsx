// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { createContext, useContext, type ComponentPropsWithoutRef, type CSSProperties } from "react"
import { withRef } from "../compat/with-ref"
import { EditorContext, ParentNodeContext } from "../engine/contexts"
import type { ResizeHandlePosition } from "../types"
import { Slot } from "./slot"

/**
 * Where a pointer resize starts, inside a `resizable` node: dragging it resizes the node from its
 * side or corner (inside `Diagram.SelectionBounds`, the selection's). A corner handle is centred
 * on its corner, and a side handle spans its side, centred on it. Your `style` wins. It's
 * `aria-hidden`: the keyboard path is `R`.
 */
export interface ResizeHandleProps extends ComponentPropsWithoutRef<"div"> {
  position: ResizeHandlePosition
  asChild?: boolean
}

// Boolean context set by SelectionBounds so ResizeHandles inside it get pointerEvents: auto
export const InsideSelectionBoundsContext = createContext(false)

// Shared style of the four corner handles: centred translate and zIndex 1
const CORNER_RESIZE_HANDLE_STYLE: CSSProperties = {
  translate: "-50% -50%",
  zIndex: 1,
}

// Absolute-position style per ResizeHandle position (top, bottom, left, right and the four corners)
const RESIZE_HANDLE_POSITION_STYLES: Record<ResizeHandlePosition, CSSProperties> = {
  top: { left: 0, right: 0, top: 0, translate: "0 -50%" },
  bottom: { left: 0, right: 0, top: "100%", translate: "0 -50%" },
  left: { top: 0, bottom: 0, left: 0, translate: "-50% 0" },
  right: { top: 0, bottom: 0, left: "100%", translate: "-50% 0" },
  "top-left": { left: 0, top: 0, ...CORNER_RESIZE_HANDLE_STYLE },
  "top-right": { left: "100%", top: 0, ...CORNER_RESIZE_HANDLE_STYLE },
  "bottom-right": { left: "100%", top: "100%", ...CORNER_RESIZE_HANDLE_STYLE },
  "bottom-left": { left: 0, top: "100%", ...CORNER_RESIZE_HANDLE_STYLE },
}

// The Diagram.ResizeHandle component: an aria-hidden div with data-diagram-resize-handle and data-position, placed by RESIZE_HANDLE_POSITION_STYLES
export const ResizeHandle = withRef<HTMLDivElement, ResizeHandleProps>(
  "Diagram.ResizeHandle",
  function ResizeHandle({ position, asChild = false, style, ref, ...rest }) {
    // TODO(port): the bundle reads both contexts and discards the results; probably development-only checks whose bodies were stripped
    useContext(EditorContext)
    useContext(ParentNodeContext)
    const insideSelectionBounds = useContext(InsideSelectionBoundsContext)
    const Component = asChild ? Slot : "div"
    return (
      <Component
        ref={ref}
        aria-hidden
        data-diagram-resize-handle=""
        data-position={position}
        {...rest}
        style={{
          position: "absolute",
          ...RESIZE_HANDLE_POSITION_STYLES[position],
          ...(insideSelectionBounds ? { pointerEvents: "auto" } : undefined),
          ...style,
        }}
      />
    )
  },
)

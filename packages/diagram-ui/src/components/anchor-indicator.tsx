// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useRef, type CSSProperties, type ElementType } from "react"
import { centeredTranslate } from "./edge"
import { Slot, type AsChild } from "./slot"
import { withRef } from "../compat/with-ref"
import { useConnectionPreviewState, type ConnectionPreviewRegistry } from "../editor/connect-state"
import { endAttachPoint } from "../editor/connect-targets"
import {
  EditorContext,
  InsideViewportContext,
  ParentNodeContext,
  useEngine,
} from "../engine/contexts"
import { useMergedRefs } from "../engine/react-utils"
import type { Engine } from "../engine/types"

/**
 * Marks where the end being connected will attach, while it's over a target: on the outline point
 * or port with `data-state="exact"`, or at the node's centre with `"center"` when the end has no
 * anchor, as on `Diagram.EdgeHandle`; over empty canvas where `canConnect` accepts a free end, at
 * that point with `"free"`. Hidden otherwise.
 */
export interface AnchorIndicatorProps extends React.ComponentPropsWithoutRef<"div">, AsChild {}

// 'Diagram.AnchorIndicator'
const ANCHOR_INDICATOR_NAME = "Diagram.AnchorIndicator"

// Diagram.AnchorIndicator: div centred where the moving end will attach, data-state exact/center/free/closed
export const AnchorIndicator = withRef<HTMLDivElement, AnchorIndicatorProps>(
  ANCHOR_INDICATOR_NAME,
  function AnchorIndicator({ asChild = false, style, ref, ...props }) {
    const { store }: Engine = useEngine(ANCHOR_INDICATOR_NAME)
    if (!useContext(InsideViewportContext)) {
      throw Error(`[diagram-ui] ${ANCHOR_INDICATOR_NAME} must be rendered inside Diagram.Viewport.`)
    }
    const editor = useContext(EditorContext)
    useContext(ParentNodeContext) // read for its subscription only; the value is unused
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    // TODO(port): EditorState.previews is Set<unknown> in engine/contexts.ts; the registry wants the listener type
    useConnectionPreviewState(
      editor as ConnectionPreviewRegistry | null,
      elementRef,
      (element, state) => {
        const attach = !state || "x" in state.moving ? null : endAttachPoint(store, state.moving)
        element.style.display = attach ? "" : "none"
        if (!attach) {
          element.setAttribute("data-state", "closed")
          return
        }
        let dataState = attach.exact ? "exact" : "center"
        if (attach.free) dataState = "free"
        element.setAttribute("data-state", dataState)
        element.style.translate = centeredTranslate(attach.point)
      },
    )
    const indicatorStyle: CSSProperties = {
      ...style,
      position: "absolute",
      left: 0,
      top: 0,
      pointerEvents: "none",
      display: "none",
    }
    const Component: ElementType = asChild ? Slot : "div"
    return (
      <Component
        ref={mergedRef}
        data-diagram-anchor-indicator=""
        data-state="closed"
        aria-hidden
        {...props}
        style={indicatorStyle}
      />
    )
  },
)

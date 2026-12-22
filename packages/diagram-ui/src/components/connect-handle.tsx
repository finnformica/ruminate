// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useLayoutEffect, useRef, type ElementType } from "react"
import { Slot, type AsChild } from "./slot"
import { withRef } from "../compat/with-ref"
import { connectHandleAnchors } from "../editor/connect-state"
import { EditorContext, ParentNodeContext } from "../engine/contexts"
import { useMergedRefs } from "../engine/react-utils"
import { resolveAnchor } from "../geometry/anchor"
import type { Anchor, AnchorValue, ResolvedAnchor } from "../types"

/**
 * Where a pointer connect can start, inside a `Diagram.Node` or a `Diagram.Port`: drag from it to
 * a target, or click it and then the target. Without a `fromAnchor`, the new edge's start
 * attaches where the handle is pressed on the node's border, and inside the node it aims at the
 * centre. `preventDefault()` in `onPointerDown` starts nothing.
 */
export interface ConnectHandleProps extends React.ComponentPropsWithoutRef<"div">, AsChild {
  /**
   * Where on its node a connection started from this handle attaches, as the new edge's
   * `fromAnchor`, wherever the handle is pressed. It doesn't place the handle, whose position
   * stays your CSS. Ignored inside a `Diagram.Port`, whose start is the port.
   */
  fromAnchor?: Anchor
}

// start, center, end
const ANCHOR_KEYWORDS = new Set<string>(["start", "center", "end"])

// Finite number check
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value)

// A number or an anchor keyword
const isAnchorValue = (value: unknown): value is AnchorValue =>
  isFiniteNumber(value) || (ANCHOR_KEYWORDS as Set<unknown>).has(value)

// undefined or a finite number (anchor offsets)
const isOptionalFiniteNumber = (value: unknown): value is number | undefined =>
  value === undefined || isFiniteNumber(value)

// The resolved anchor of a valid `fromAnchor` prop, undefined for anything else
function validFromAnchorOf(anchor: Anchor | undefined): ResolvedAnchor | undefined {
  if (
    anchor &&
    isAnchorValue(anchor.x) &&
    isAnchorValue(anchor.y) &&
    isOptionalFiniteNumber(anchor.offsetX) &&
    isOptionalFiniteNumber(anchor.offsetY)
  ) {
    return resolveAnchor(anchor)
  }
}

// Diagram.ConnectHandle: div where a connect starts; records a validated fromAnchor per element in connectHandleAnchors
export const ConnectHandle = withRef<HTMLDivElement, ConnectHandleProps>(
  "Diagram.ConnectHandle",
  function ConnectHandle({ asChild = false, fromAnchor, ref, ...props }) {
    useContext(EditorContext) // read for its subscription only; the value is unused
    useContext(ParentNodeContext) // read for its subscription only; the value is unused
    const anchor = validFromAnchorOf(fromAnchor)
    const x = anchor?.x
    const y = anchor?.y
    const offsetX = anchor?.offsetX
    const offsetY = anchor?.offsetY
    // React 19 had this as a callback ref returning its cleanup; React 18 ignores a callback
    // ref's return value, so the element is held in a ref and the anchor recorded in a layout effect.
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    useLayoutEffect(() => {
      const element = elementRef.current
      if (!element || x === undefined || y === undefined) return
      const recorded: ResolvedAnchor = { x, y }
      if (offsetX !== undefined) recorded.offsetX = offsetX
      if (offsetY !== undefined) recorded.offsetY = offsetY
      connectHandleAnchors.set(element, recorded)
      return () => {
        connectHandleAnchors.delete(element)
      }
    }, [x, y, offsetX, offsetY])
    const Component: ElementType = asChild ? Slot : "div"
    return <Component ref={mergedRef} data-diagram-connect-handle="" {...props} />
  },
)

// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import {
  memo,
  useContext,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithoutRef,
  type CSSProperties,
} from "react"
import { withRef } from "../compat/with-ref"
import { ParentNodeContext, useEngine } from "../engine/contexts"
import { memoComparator } from "../engine/memo-compare"
import { useMergedRefs } from "../engine/react-utils"
import { resolveAnchor } from "../geometry/anchor"
import type { Anchor, NodeId, PortId } from "../types"
import { useItemFocusAttrs } from "./item-state-attrs"
import { anchorOffsetCss } from "./path-handles"
import { Slot } from "./slot"

/**
 * A connection point fixed in its node: rendered inside a `Diagram.Node`, placed at its
 * `anchor`, focusable, and announced as a port. Edges end on it by naming its id in `from` or `to`.
 * Ports take focus (`Enter` on a node goes to its ports) but are never selected.
 */
export interface PortProps extends Omit<ComponentPropsWithoutRef<"div">, "id"> {
  /** Unique across the diagram's nodes, edges and ports, e.g. `'battery.out'`. */
  id: PortId
  /**
   * The port's name, required: the element's accessible name, and how announcements and edge names
   * refer to it ("Power out on Battery").
   */
  label: string
  /**
   * Where the port sits on its node, like an edge anchor: fractions of the node's size or the
   * keywords `'start'`, `'center'`, `'end'`, plus optional pixel offsets. The library centres the
   * element on it with `left`/`top` (overriding `style`), so it follows the node's size.
   */
  anchor: Anchor
  asChild?: boolean
}

/** What the store keeps about a port: its node, its anchor and its label. */
interface PortRegistration {
  node: NodeId
  anchor: Anchor
  label: string
}

// The Diagram.Port component (memo, anchor-aware comparator): registers the port on its node, positions itself at the anchor, role=group aria-roledescription=port
export const Port = memo(
  withRef<HTMLDivElement, PortProps>("Diagram.Port", function Port({ ref, ...props }) {
    const { id, label, anchor, asChild = false, style, children, ...rest } = props
    const { store, culler } = useEngine("Diagram.Port")
    const nodeId = useContext(ParentNodeContext)
    if (nodeId === undefined) {
      throw Error("[diagram-ui] Diagram.Port must be rendered inside a Diagram.Node.")
    }
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    const registration = useRef<ReturnType<typeof store.registerPort> | null>(null)
    const registrationOf = (): PortRegistration => ({ node: nodeId, anchor, label })
    useLayoutEffect(() => {
      const registered = store.registerPort(id, registrationOf())
      registration.current = registered
      return () => {
        // A culled node's ports only detach, so the edges keep their geometry until it is back
        if (culler.isVisible(nodeId)) registered.unregister()
        else registered.detach()
        if (registration.current === registered) registration.current = null
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the bundle registers once per store/culler/id/node; the anchor and label are updated by the effect below
    }, [store, culler, id, nodeId])
    const resolvedForUpdate = resolveAnchor(anchor)
    useLayoutEffect(() => {
      registration.current?.update(registrationOf())
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the bundle keys the update on the anchor's resolved parts, not its identity
    }, [
      nodeId,
      resolvedForUpdate.x,
      resolvedForUpdate.y,
      resolvedForUpdate.offsetX,
      resolvedForUpdate.offsetY,
      label,
    ])
    const resolved = resolveAnchor(anchor)
    const focusAttrs = useItemFocusAttrs(
      "Diagram.Port",
      id,
      elementRef,
      true,
      rest["aria-describedby"],
      true,
    )
    const portStyle: CSSProperties = {
      ...style,
      position: "absolute",
      left: anchorOffsetCss(resolved.x, resolved.offsetX),
      top: anchorOffsetCss(resolved.y, resolved.offsetY),
      translate: "-50% -50%",
    }
    const Component = asChild ? Slot : "div"
    return (
      <Component
        ref={mergedRef}
        role="group"
        aria-roledescription="port"
        aria-label={rest["aria-labelledby"] ? undefined : label}
        data-id={id}
        data-diagram-port=""
        {...rest}
        {...focusAttrs}
        style={portStyle}
      >
        {children}
      </Component>
    )
  }),
  memoComparator("Diagram.Port", ["anchor"]),
)
Port.displayName = "Diagram.Port"

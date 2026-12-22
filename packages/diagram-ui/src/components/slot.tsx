// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { cloneElement, isValidElement, type ReactNode } from "react"
import { elementRef } from "../compat/element-ref"
import { withRef } from "../compat/with-ref"
import { useMergedRefs } from "../engine/react-utils"

/** The `asChild` prop: render the component's props onto its one child instead of its own element. */
export interface AsChild {
  asChild?: boolean
}

/** Anything a component passes to its element: the Slot merges it into the child's props. */
export interface SlotProps {
  children?: ReactNode
  [prop: string]: unknown
}

// Merges a slot's props under the child's own: both handlers run (child's first), styles and classNames combine
function mergeSlotProps(
  slotProps: Record<string, unknown>,
  childProps: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...slotProps, ...childProps }
  for (const name of Object.keys(slotProps)) {
    const slotValue = slotProps[name]
    const childValue = childProps[name]
    if (
      /^on[A-Z]/.test(name) &&
      typeof slotValue === "function" &&
      typeof childValue === "function"
    ) {
      merged[name] = (...args: unknown[]) => {
        childValue(...args)
        slotValue(...args)
      }
    } else if (name === "style" && slotValue && childValue) {
      merged[name] = { ...(slotValue as object), ...(childValue as object) }
    } else if (name === "className" && slotValue && childValue) {
      merged[name] = `${String(slotValue)} ${String(childValue)}`
    }
  }
  return merged
}

// asChild helper: clones the single child with merged handlers, style, className and ref
export const Slot = withRef<Element, SlotProps>("Slot", function Slot({ children, ref, ...props }) {
  const child = isValidElement<Record<string, unknown>>(children) ? children : undefined
  const mergedRef = useMergedRefs(ref, child ? elementRef<Element>(child) : undefined)
  if (!child) return null
  return cloneElement(child, { ...mergeSlotProps(props, child.props), ref: mergedRef })
})

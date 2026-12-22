// React 18 stand-in for reading an element's ref from `element.props.ref`.
//
// In React 19 a JSX element's ref is `element.props.ref`; in React 18 it is
// `element.ref` and `props.ref` is undefined. The bundle's asChild Slot reads
// `props.ref`; it goes through this helper so both work.
import type { ReactElement, Ref } from "react"

export function elementRef<T>(element: ReactElement): Ref<T> | undefined {
  const props = element.props as { ref?: Ref<T> }
  if (props.ref !== undefined) return props.ref
  return (element as ReactElement & { ref?: Ref<T> }).ref ?? undefined
}

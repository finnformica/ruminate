// React 18 stand-in for React 19's `ref` as a plain prop.
//
// Every component of the bundle is written as `function X({ ref, ...props })`:
// in React 19 `ref` arrives in props like any other. React 18 strips `ref`
// from props and only hands it to `forwardRef` render functions, so each
// component is wrapped once with `withRef`, which puts the forwarded ref back
// into the props the original body reads.
import {
  forwardRef,
  type ForwardRefExoticComponent,
  type PropsWithoutRef,
  type Ref,
  type RefAttributes,
} from "react"

export function withRef<E, P extends object>(
  displayName: string,
  render: (props: P & { ref?: Ref<E> }) => React.ReactNode,
): ForwardRefExoticComponent<PropsWithoutRef<P> & RefAttributes<E>> {
  const component = forwardRef<E, P>((props, ref) =>
    render({ ...(props as P), ref: ref ?? undefined }),
  )
  component.displayName = displayName
  return component
}

// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  type EffectCallback,
  type MutableRefObject,
  type Ref,
} from "react"

// useEffect with an empty dependency list
export function useMountEffect(effect: EffectCallback): void {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount by design
  useEffect(effect, [])
}

/** A callback ref that may return a cleanup (React 19's shape); React 18 ignores the return and calls it with null instead. */
type CleanupRefCallback<T> = (instance: T | null) => void | (() => void)

/** A ref `useMergedRefs` forwards to: an object ref, a callback ref, or nothing. */
type MergeableRef<T> = Ref<T> | CleanupRefCallback<T> | undefined

// Sets a callback or object ref; returns a callback ref's cleanup
function assignRef<T>(ref: MergeableRef<T>, value: T | null): (() => void) | undefined {
  if (typeof ref === "function") return ref(value) ?? undefined
  if (ref) (ref as MutableRefObject<T | null>).current = value
  return undefined
}

// Memoised callback ref that forwards to several refs and runs their cleanups.
// React 19 shape in the bundle: the callback returned a cleanup. React 18 does
// not accept a returned cleanup (it warns, and calls the ref with null on
// detach instead), so this port keeps the cleanups in a ref and runs them on
// the null call: the same assignments in the same order, see README.md.
export function useMergedRefs<T>(...refs: MergeableRef<T>[]): (instance: T | null) => void {
  const cleanups = useRef<((() => void) | undefined)[]>([])
  return useCallback(
    (instance: T | null) => {
      if (instance !== null) {
        cleanups.current = refs.map((ref) => assignRef(ref, instance))
        return
      }
      const pending = cleanups.current
      cleanups.current = []
      refs.forEach((ref, index) => {
        const cleanup = pending[index]
        if (typeof cleanup === "function") cleanup()
        else assignRef(ref, null)
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the refs are the dependencies, one per argument
    refs,
  )
}

// Calls the user's event handler first, then ours unless defaultPrevented
export function chainHandler<E extends { defaultPrevented: boolean }>(
  userHandler: ((event: E) => void) | undefined,
  ownHandler: (event: E) => void,
): (event: E) => void {
  return (event) => {
    userHandler?.(event)
    if (!event.defaultPrevented) ownHandler(event)
  }
}

// Subscribes to a store and re-renders when the getter's value changes (hand-rolled, layout-effect based)
export function useSubscription<T>(
  subscribe: (listener: () => void) => () => void,
  getValue: () => T,
): T {
  const [, rerender] = useReducer((count: number) => count + 1, 0)
  const value = getValue()
  const valueRef = useRef(value)
  valueRef.current = value
  const getValueRef = useRef(getValue)
  getValueRef.current = getValue
  useLayoutEffect(() => {
    const check = () => {
      if (!Object.is(getValueRef.current(), valueRef.current)) rerender()
    }
    check()
    return subscribe(check)
  }, [subscribe])
  return value
}

// (name, ref) no-op that only allocates a useRef(false); a development-only check whose body was stripped — TODO(port): name is a guess
export function useDevCheck(name: string, ref: unknown): void {
  useRef(false)
}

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

/** A callback ref that may return a cleanup, as React 19 allows. */
type CleanupRefCallback<T> = (instance: T | null) => void | (() => void)

/** A ref `useMergedRefs` forwards to: an object ref, a callback ref, or nothing. */
type MergeableRef<T> = Ref<T> | CleanupRefCallback<T> | undefined

// Sets a callback or object ref; returns a callback ref's cleanup
function assignRef<T>(ref: MergeableRef<T>, value: T | null): (() => void) | undefined {
  if (typeof ref === "function") return ref(value) ?? undefined
  if (ref) (ref as MutableRefObject<T | null>).current = value
  return undefined
}

// Memoised callback ref that forwards to several refs; returns the cleanup that runs their cleanups (a callback ref's own, else a null assignment), as React 19 callback refs may
export function useMergedRefs<T>(...refs: MergeableRef<T>[]): (instance: T | null) => () => void {
  return useCallback(
    (instance: T | null) => {
      const cleanups = refs.map((ref) => assignRef(ref, instance))
      return () => {
        refs.forEach((ref, index) => {
          const cleanup = cleanups[index]
          if (typeof cleanup === "function") cleanup()
          else assignRef(ref, null)
        })
      }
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

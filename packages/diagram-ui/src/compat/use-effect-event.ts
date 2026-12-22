// React 18 stand-in for React 19.2's `useEffectEvent`.
//
// The bundle calls `useEffectEvent(fn)` and reads the returned function from
// layout effects, subscriptions and a few cleanups. Ruminate is on React 18.3,
// which has no `useEffectEvent`, so this shim keeps the latest `fn` in a ref,
// updated in a layout effect, and returns one stable function that calls it.
// Difference from React 19: the ref is updated in `useLayoutEffect` rather
// than during commit, so a call during render (which React 19 forbids anyway)
// sees the previous `fn`.
import { useCallback, useLayoutEffect, useRef } from "react"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useEffectEvent<T extends (...args: any[]) => any>(fn: T): T {
  const ref = useRef<T>(fn)
  useLayoutEffect(() => {
    ref.current = fn
  })
  const stable = useCallback((...args: Parameters<T>) => ref.current(...args), [])
  return stable as T
}

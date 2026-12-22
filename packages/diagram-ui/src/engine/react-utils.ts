// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from "react"

// useEffect with an empty dependency list
export function useMountEffect(a) {
  useEffect(a, []);
}
// Sets a callback or object ref; returns a callback ref's cleanup
function assignRef(a, b) {
  if ("function" == typeof a) return a(b) ?? undefined;
  a && (a.current = b);
}
// Memoised callback ref that forwards to several refs and runs their cleanups
export function useMergedRefs(...a) {
  return useCallback(function (...a) {
    return b => {
      let c = a.map(a => assignRef(a, b));
      return () => {
        a.forEach((a, b) => {
          let d = c[b];
          "function" == typeof d ? d() : assignRef(a, null);
        });
      };
    };
  }(...a), a);
}
// Calls the user's event handler first, then ours unless defaultPrevented
export function chainHandler(a, b) {
  return c => {
    a?.(c), c.defaultPrevented || b(c);
  };
}
// Subscribes to a store and re-renders when the getter's value changes (hand-rolled, layout-effect based)
export function useSubscription(a, b) {
  let [, d] = useReducer(a => a + 1, 0),
    e = b(),
    f = useRef(e);
  f.current = e;
  let g = useRef(b);
  return g.current = b, useLayoutEffect(() => {
    let b = () => {
      Object.is(g.current(), f.current) || d();
    };
    return b(), a(b);
  }, [a]), e;
}
// (name, ref) no-op that only allocates a useRef(false); a development-only check whose body was stripped — TODO(port): name is a guess
export function useDevCheck(a, b) {
  useRef(false);
}

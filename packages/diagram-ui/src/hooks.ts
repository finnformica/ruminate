// Ported from diagram-ui's docs-site bundle (module 18700). See README.md.
import { useCallback, useContext, useEffectEvent, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { EngineContext } from "./engine/contexts"

// `translate(xpx, ypx) scale(zoom)` for a viewport state; used by the Viewport module (L14823, L15515)
export function viewportTransformCss(a) {
  return `translate(${a.x}px, ${a.y}px) scale(${a.zoom})`;
}
// Reads the Diagram.Root context (c5) and throws `${hookName}() must be called inside Diagram.Root` when absent; every public hook passes its own name
export function useDiagramContext(a) {
  let b = useContext(EngineContext);
  if (!b) throw Error(`[diagram-ui] ${a}() must be called inside Diagram.Root.`);
  return b;
}
// useSyncExternalStore over subscribe/get with an optional selector whose result is cached by input and selector identity
function useStoreSelector(a, b, d) {
  let e = useRef(null),
    f = () => {
      let a = b();
      if (!d) return a;
      let c = e.current;
      if (c && c.input === a && c.selector === d) return c.result;
      let f = d(a);
      return e.current = {
        input: a,
        selector: d,
        result: f
      }, f;
    };
  return useSyncExternalStore(a, f, f);
}
// Public hook: the viewport state (settled only when no selector; live when a selector is given), through useStoreSelector
export function useViewport(a) {
  let {
      viewport: b
    } = useDiagramContext("useViewport"),
    d = undefined !== a;
  return useStoreSelector(useCallback(a => d ? b.subscribe(a) : b.subscribeSettled(a), [b, d]), d ? b.get : b.getSettled, a);
}
// Public hook: calls the listener with the viewport now and on every change, via useEffectEvent
export function useViewportListener(a) {
  let {
      viewport: b
    } = useDiagramContext("useViewportListener"),
    d = useEffectEvent(a);
  useLayoutEffect(() => (d(b.get()), b.subscribe(a => d(a))), [b]);
}
// Public hook: whether an item id is selected, subscribed per id
export function useIsSelected(a) {
  let {
      selection: b
    } = useDiagramContext("useIsSelected"),
    d = useCallback(c => b.subscribe(a, c), [b, a]),
    e = () => b.isSelected(a);
  return useSyncExternalStore(d, e, e);
}
// Public hook: calls the listener with { from, to, d } of an edge now and whenever its geometry changes
export function useEdgeGeometry(a, b) {
  let {
      edges: d
    } = useDiagramContext("useEdgeGeometry"),
    e = useEffectEvent(b);
  useLayoutEffect(() => {
    let b = d.get(a);
    return b && e({
      from: b.from,
      to: b.to,
      d: b.d
    }), d.subscribe(a, a => {
      a && e({
        from: a.from,
        to: a.to,
        d: a.d
      });
    });
  }, [d, a]);
}
// Public hook: the imperative diagram api from the Root context
export function useDiagram() {
  return useDiagramContext("useDiagram").api;
}
// Public hook: { ids, nodes, edges } of the selection, memoised against the selection array and store version, with an optional selector
export function useSelection(a) {
  let {
      selection: b,
      store: d
    } = useDiagramContext("useSelection"),
    e = useRef(null);
  return useStoreSelector(useCallback(a => {
    let c = b.subscribeAll(a),
      e = d.subscribe(a);
    return () => {
      c(), e();
    };
  }, [b, d]), () => {
    let a = b.get(),
      c = d.getVersion(),
      f = e.current;
    if (f && f.ids === a && f.version === c) return f.value;
    let g = (a, b) => b && b.length === a.length && b.every((b, c) => b === a[c]) ? b : a,
      h = g(a.filter(a => undefined !== d.getNode(a)), f?.value.nodes),
      i = g(a.filter(a => undefined !== d.getEdge(a)), f?.value.edges);
    if (f && f.ids === a && f.value.nodes === h && f.value.edges === i) return e.current = {
      ids: a,
      version: c,
      value: f.value
    }, f.value;
    let j = {
      ids: [...a],
      nodes: h,
      edges: i
    };
    return e.current = {
      ids: a,
      version: c,
      value: j
    }, j;
  }, a);
}

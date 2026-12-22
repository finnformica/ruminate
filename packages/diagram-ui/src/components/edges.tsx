// Ported from diagram-ui's docs-site bundle (module 12344). See README.md.
import { useId, useLayoutEffect, useRef } from "react"
import { EdgeZLayers, ITEMS_CONTAINER_STYLE, useItemsContainerGuard } from "./items-containers"
import { EdgesLayerContext, InsideNodesContext, ParentNodeContext, useEngine } from "../engine/contexts"
import { isSelfOrDescendantOf, liveAbsoluteBoundsOf, liveAbsolutePositionOf } from "../geometry/live-geometry"

// Diagram.Edges, L15606-15647: the edge layer container (`data-diagram-edges`, absolute at 0,0). gr('Diagram.Edges') checks it is inside a Viewport and returns the enclosing node id when it sits inside a node/group; then a layout effect keeps `style.translate` at minus that parent's absolute position (ca for a group, b7 for a node; re-run on store geometryChanged, motion and group subscriptions) so nested edges are drawn in board coordinates, and it resets the node context (c6) and the 'inside Nodes' flag (da) for its children. Provides a `useId` layer id via c9 and renders gq (the per-zIndex SVG + content layer host) before its children.
export function Edges({
  children: a
}) {
  let d,
    e = useItemsContainerGuard("Diagram.Edges"),
    {
      store: f,
      motion: g,
      groups: h
    } = useEngine("Diagram.Edges"),
    i = (d = useRef(null), useLayoutEffect(() => {
      if (undefined === e) return;
      let a = () => {
        let a = f.getNode(e)?.group ? liveAbsoluteBoundsOf(f, g, e) : liveAbsolutePositionOf(f, g, e);
        a && d.current && (d.current.style.translate = `${-a.x}px ${-a.y}px`);
      };
      a();
      let b = f.subscribe(b => {
          b.geometryChanged.includes(e) && a();
        }),
        c = g.subscribeAll(b => {
          isSelfOrDescendantOf(f, b, e) && a();
        }),
        i = h.subscribe(e, a);
      return () => {
        b(), c(), i();
      };
    }, [f, g, h, e]), d),
    j = useId(),
    k = <EdgesLayerContext.Provider value={j}>{a}</EdgesLayerContext.Provider>;
  return <div data-diagram-edges="" ref={i} style={ITEMS_CONTAINER_STYLE}><EdgeZLayers layer={j} />{undefined === e ? k : <ParentNodeContext.Provider value={undefined}><InsideNodesContext.Provider value={false}>{k}</InsideNodesContext.Provider></ParentNodeContext.Provider>}</div>;
}

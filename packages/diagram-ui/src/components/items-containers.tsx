// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
import { Fragment, useContext, useRef } from "react"
import { EdgesLayerContext, InsideNodesContext, InsideViewportContext, ParentNodeContext, useEngine } from "../engine/contexts"
import { useSubscription } from "../engine/react-utils"

// Base style of the per-z-index <svg> an Edges container renders (1x1, overflow visible, no pointer events).
let EDGE_LAYER_SVG_STYLE = {
    position: "absolute",
    left: 0,
    top: 0,
    width: 1,
    height: 1,
    overflow: "visible",
    pointerEvents: "none"
  },
  EDGE_LAYER_LABELS_STYLE = {
    position: "absolute",
    left: 0,
    top: 0,
    width: 0,
    height: 0
  };
// Renders, for one Edges container (layer id), an <svg><g> plus an edge-contents div per z-value the layers store reports, handing their refs to layers.setGroup/setLabels.
export function EdgeZLayers({
  layer: a
}) {
  let {
      layers: d
    } = useEngine("Diagram.Edges"),
    e = useSubscription(d.subscribe, () => d.zValues(a)),
    f = useRef(new Map());
  return <Fragment>{e.map(e => {
      let g,
        h = ((g = f.current.get(e)) || (g = {
          group: b => d.setGroup(a, e, b),
          labels: b => d.setLabels(a, e, b),
          svgStyle: {
            ...EDGE_LAYER_SVG_STYLE,
            zIndex: e
          },
          labelsStyle: {
            ...EDGE_LAYER_LABELS_STYLE,
            zIndex: e
          }
        }, f.current.set(e, g)), g);
      return <Fragment key={e}><svg style={h.svgStyle}><g ref={h.group} tabIndex={-1} /></svg><div data-diagram-edge-contents="" ref={h.labels} style={h.labelsStyle} /></Fragment>;
    })}</Fragment>;
}
// Throws unless the Edges/Nodes container is inside Diagram.Viewport, not inside a node (for Nodes) and not nested in another container; returns the enclosing node id.
export function useItemsContainerGuard(a) {
  let b = useContext(InsideViewportContext),
    d = useContext(ParentNodeContext),
    e = useContext(InsideNodesContext),
    f = null !== useContext(EdgesLayerContext);
  if (!b) throw Error(`[diagram-ui] ${a} must be rendered inside Diagram.Viewport.`);
  if (undefined !== d && "Diagram.Nodes" === a) throw Error("[diagram-ui] Diagram.Nodes can't be rendered inside a Diagram.Node: nested nodes go directly inside their parent.");
  if (f || e && undefined === d) throw Error(`[diagram-ui] ${a} can't be rendered inside another Edges or Nodes container.`);
  return d;
}
// position absolute at 0,0: the style of the Edges and Nodes container divs.
export let ITEMS_CONTAINER_STYLE = {
  position: "absolute",
  left: 0,
  top: 0
};

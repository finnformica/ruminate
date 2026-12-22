// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useRef } from "react"
import { createPortal } from "react-dom"
import { insidePathD } from "./connection-preview"
import { useEdgeGeometrySubscription, useMirroredEdgeState } from "./edge-dom-hooks"
import { useEdgeContext } from "./edge"
import { Slot } from "./slot"
import { EditorContext, useEngine } from "../engine/contexts"
import { useMergedRefs, useSubscription } from "../engine/react-utils"

// 'Diagram.EdgeExtension'
export let EDGE_EXTENSION_NAME = "Diagram.EdgeExtension",
  EDGE_EXTENSION_LAYER_STYLE = {
    position: "absolute",
    left: 0,
    top: 0,
    width: 1,
    height: 1,
    overflow: "visible",
    pointerEvents: "none",
    zIndex: -1
  },
  EdgeExtension = function ({
    asChild: a = false,
    ref: e,
    ...f
  }) {
    let g = useEdgeContext(EDGE_EXTENSION_NAME),
      {
        edges: h,
        edgeHandles: i,
        selection: j,
        focus: k,
        ends: l
      } = useEngine(EDGE_EXTENSION_NAME);
    useContext(EditorContext);
    let m = useRef(null),
      n = useMergedRefs(e, m),
      o = useSubscription(i.subscribe, i.get);
    if (useEdgeGeometrySubscription(h, g.id, !!o, a => {
      m.current?.setAttribute("d", insidePathD(a.inside));
    }), useMirroredEdgeState(j, k, l, g.id, m, o), !o) return null;
    let p = {
        ref: n,
        d: insidePathD(h.get(g.id)?.inside),
        fill: "none",
        "data-diagram-edge-extension": g.id,
        "data-selected": j.isSelected(g.id) ? "" : undefined,
        "data-focused": k.getState(g.id).focused ? "" : undefined,
        ...f
      },
      Component = a ? Slot : "path";
    return createPortal(<svg aria-hidden stroke="currentColor" data-diagram-edge-extension-layer="" style={EDGE_EXTENSION_LAYER_STYLE}><Component {...p} /></svg>, o);
  };
EdgeExtension.displayName = EDGE_EXTENSION_NAME;

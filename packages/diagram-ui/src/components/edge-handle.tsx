// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useRef } from "react"
import { createPortal } from "react-dom"
import { useEdgeGeometrySubscription, useMirroredEdgeState } from "./edge-dom-hooks"
import { centeredTranslate, useEdgeContext } from "./edge"
import { Slot } from "./slot"
import { edgeEndRef } from "../editor/connect-targets"
import { EditorContext, useEngine } from "../engine/contexts"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import { liveAbsoluteBoundsOf } from "../geometry/live-geometry"
import { isPointEnd } from "../paths/path-data"

// 'Diagram.EdgeHandle'
let EDGE_HANDLE_NAME = "Diagram.EdgeHandle";
// { point, exact } for an EdgeHandle: its port, free point, anchor (via the inside segment) or node centre
function edgeHandlePlacement(a, b, c, d, e, f) {
  let g = b.shown(d);
  return g && e ? function (a, b, c, d, e, f) {
    let g = edgeEndRef(c, d);
    if (isPointEnd(g.id) || a.getPort(g.id)) return {
      point: e,
      exact: true
    };
    if (g.anchor) {
      let a = f?.[0];
      return a ? {
        point: {
          x: a.x,
          y: a.y
        },
        exact: false
      } : {
        point: e,
        exact: true
      };
    }
    let h = liveAbsoluteBoundsOf(a, b, g.id);
    return h ? {
      point: {
        x: h.x + h.width / 2,
        y: h.y + h.height / 2
      },
      exact: false
    } : null;
  }(a, c, g, f, e[f].point, e.inside?.[f]) : null;
}
// Diagram.EdgeHandle: div at one end of an edge for moving it, data-state exact/center
export let EdgeHandle = function ({
  end: a,
  asChild: e = false,
  style: f,
  ref: g,
  ...h
}) {
  let i = useEdgeContext(EDGE_HANDLE_NAME),
    {
      edges: j,
      edgeHandles: k,
      selection: l,
      focus: m,
      ends: n,
      store: o,
      motion: p
    } = useEngine(EDGE_HANDLE_NAME);
  useContext(EditorContext);
  let q = useRef(null),
    r = useMergedRefs(g, q),
    s = useSubscription(k.subscribe, k.get);
  if (useEdgeGeometrySubscription(j, i.id, !!s, b => {
    let c = edgeHandlePlacement(o, j, p, i.id, b, a);
    c && q.current && (q.current.style.translate = centeredTranslate(c.point), q.current.setAttribute("data-state", c.exact ? "exact" : "center"));
  }, a), useMirroredEdgeState(l, m, n, i.id, q, s), !s) return null;
  let t = edgeHandlePlacement(o, j, p, i.id, j.get(i.id), a),
    u = {
      position: "absolute",
      left: 0,
      top: 0,
      translate: t ? centeredTranslate(t.point) : undefined,
      ...f
    },
    Component = e ? Slot : "div";
  return createPortal(<Component ref={r} data-diagram-edge-handle={i.id} data-end={a} data-state={t?.exact === false ? "center" : "exact"} data-selected={l.isSelected(i.id) ? "" : undefined} data-focused={m.getState(i.id).focused ? "" : undefined} aria-hidden {...h} style={u} />, s);
};
EdgeHandle.displayName = EDGE_HANDLE_NAME;

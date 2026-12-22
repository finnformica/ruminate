// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useEdgeGeometrySubscription, useMirroredEdgeState } from "./edge-dom-hooks"
import { edgeContentTranslate, useEdgeContext } from "./edge"
import { Slot } from "./slot"
import { roundTo4 } from "../editor/connect-targets"
import { EditorContext, useEngine } from "../engine/contexts"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import { isPointEnd } from "../paths/path-data"

// Diagram.EdgeContent: HTML at a point along the edge, in the layer's label element via a portal; registers its box for the cutout
export let EdgeContent = function ({
  at: a = 0.5,
  side: e = "on",
  onPositionChange: f,
  cutout: g = true,
  asChild: h = false,
  style: i,
  ref: j,
  ...k
}) {
  var l, m, n, o;
  let p = useEdgeContext("Diagram.EdgeContent"),
    {
      edges: q,
      layers: r,
      selection: s,
      focus: t,
      ends: u,
      contents: v,
      contentChanged: w,
      shortcuts: x
    } = useEngine("Diagram.EdgeContent"),
    y = useContext(EditorContext),
    z = useRef(null),
    A = useMergedRefs(j, z),
    B = useSubscription(r.subscribe, () => r.labels(p.layer, p.zIndex)),
    [C] = useState(() => ({
      element: z,
      props: {
        current: {
          at: a,
          side: e,
          onPositionChange: f,
          cutout: g
        }
      },
      live: null,
      size: null,
      place: () => {}
    }));
  C.props.current = {
    at: a,
    side: e,
    onPositionChange: f,
    cutout: g
  }, C.place = () => {
    let a = z.current;
    if (!a) return;
    let b = C.live ?? C.props.current,
      c = edgeContentTranslate(q.get(p.id), b);
    c && (a.style.translate = c), a.setAttribute("data-side", b.side), C.size && C.props.current.cutout && p.cut();
  }, l = p.id, useLayoutEffect(() => {
    let a = v.get(l);
    a || (a = new Set(), v.set(l, a));
    let b = a;
    return b.add(C), () => {
      b.delete(C), 0 === b.size && v.get(l) === b && v.delete(l);
    };
  }, [v, l, C]);
  let {
      cut: D
    } = p,
    E = useCallback(() => {
      for (let a of (D(), w)) a();
    }, [D, w]);
  if (m = !!B, n = `${a} ${e} ${g}`, useLayoutEffect(() => {
    let a = z.current;
    if (!m || !a) return;
    let b = () => {
      C.size = {
        width: a.offsetWidth,
        height: a.offsetHeight
      }, E();
    };
    b();
    let c = "u" < typeof ResizeObserver ? null : new ResizeObserver(b);
    return c?.observe(a), () => {
      c?.disconnect(), C.size = null, E();
    };
  }, [C, z, m, E]), useLayoutEffect(() => E(), [E, n]), o = undefined !== f, useLayoutEffect(() => {
    if (o) return x.refreshSoon(), x.refreshSoon;
  }, [x, o]), useEdgeGeometrySubscription(q, p.id, !!B, () => C.place()), useMirroredEdgeState(s, t, u, p.id, z, B), !B) return null;
  let F = C.live ?? {
      at: a,
      side: e
    },
    G = {
      position: "absolute",
      left: 0,
      top: 0,
      width: "max-content",
      translate: edgeContentTranslate(q.get(p.id), F),
      ...i
    },
    H = h ? Slot : "div";
  return createPortal(<InsideEdgeContentContext.Provider value><H ref={A} data-diagram-edge-content={p.id} data-side={F.side} data-draggable={y?.enabled && f ? "" : undefined} data-selected={s.isSelected(p.id) ? "" : undefined} data-focused={t.getState(p.id).focused ? "" : undefined} {...k} style={G} /></InsideEdgeContentContext.Provider>, B);
};
EdgeContent.displayName = "Diagram.EdgeContent";
// Boolean context: true inside an EdgeContent
export let InsideEdgeContentContext = createContext(false),
  EdgeLabel = function ({
    asChild: a = false,
    ...d
  }) {
    if (!useContext(InsideEdgeContentContext)) throw Error("[diagram-ui] Diagram.EdgeLabel must be inside Diagram.EdgeContent.");
    let Component = a ? Slot : "span";
    return <Component data-diagram-edge-label="" aria-hidden {...d} />;
  };
// Describes an end ref for canConnect as { kind: point|port|node, target, anchor? } with offsets folded into the anchor
export function connectEndTargetSpec(a, b) {
  if (isPointEnd(b.id)) return {
    kind: "point",
    target: {
      x: b.id.x,
      y: b.id.y
    }
  };
  if (a.getPort(b.id)) return {
    kind: "port",
    target: b.id
  };
  let c = b.anchor;
  if (!c) return {
    kind: "node",
    target: b.id
  };
  let d = c.offsetX || c.offsetY ? a.getAbsoluteBounds(b.id) : undefined,
    e = (a, b, c) => b && c ? roundTo4(a + b / c) : a;
  return {
    kind: "node",
    target: b.id,
    anchor: {
      x: e(c.x, c.offsetX, d?.width),
      y: e(c.y, c.offsetY, d?.height)
    }
  };
}
EdgeLabel.displayName = "Diagram.EdgeLabel";

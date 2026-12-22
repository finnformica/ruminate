// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { Children, createContext, isValidElement, memo, useCallback, useContext, useId, useLayoutEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { pointAlongPathWithSide } from "./edge-content-placement"
import { createSvgElement, edgeContentBoxes, rectPathD } from "./edge-cutout"
import { transitionVarsOf, useEdgeGeometrySubscription } from "./edge-dom-hooks"
import { useItemFocusAttrs, useItemSelectionAttrs } from "./item-state-attrs"
import { MarkerDef } from "./marker-def"
import { Slot } from "./slot"
import { EdgesLayerContext, EditorContext, useEngine } from "../engine/contexts"
import { memoComparator } from "../engine/memo-compare"
import { itemNameOf } from "../engine/messages"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import { inflateRect, unionOfRects } from "../motion/geometry"
import { segmentsBounds } from "../motion/path-geometry"
import { isPointEnd } from "../paths/path-data"
import { numberOrDefault } from "../util/number-guards"

// Context an Edge provides to its children: id, layer, zIndex, marker ids, cut()
let EdgeContext = createContext(null);
// Reads EdgeContext or throws 'must be rendered inside Diagram.Edge'
export function useEdgeContext(a) {
  let b = useContext(EdgeContext);
  if (!b) throw Error(`[diagram-ui] ${a} must be rendered inside Diagram.Edge.`);
  return b;
}
// Diagram.Edge: registers the edge, renders markers, hit path and default EdgePath in the layer's SVG via a portal; cuts the path around on-line content with a clipPath
export let Edge = memo(function ({
  ref: a,
  ...e
}) {
  var g;
  let {
      id: h,
      from: i,
      to: j,
      fromAnchor: k,
      toAnchor: l,
      fromGap: m,
      toGap: n,
      path: o = "straight",
      label: p,
      markerStart: q,
      markerEnd: r,
      hitWidth: s,
      zIndex: t = 0,
      selectable: u = true,
      draggable: v = false,
      transition: w,
      children: x,
      ...y
    } = e,
    z = numberOrDefault(s, "positive", 24, ""),
    {
      store: A,
      edges: B,
      culler: C,
      layers: D,
      messages: E,
      ends: F,
      contents: G
    } = useEngine("Diagram.Edge"),
    H = useContext(EdgesLayerContext);
  if (null === H) throw Error("[diagram-ui] Diagram.Edge must be rendered inside Diagram.Edges.");
  let I = useRef(null),
    J = useContext(EditorContext);
  !function (a, b, d, e, f, g, h, i, j = false) {
    let {
        from: k,
        to: l,
        fromAnchor: m,
        toAnchor: n,
        fromGap: o,
        toGap: p,
        path: q,
        label: r
      } = e,
      {
        start: s,
        end: t
      } = f,
      u = useRef(null),
      v = () => ({
        from: k,
        to: l,
        fromAnchor: m,
        toAnchor: n,
        fromGap: o,
        toGap: p,
        path: q,
        label: r
      });
    useLayoutEffect(() => {
      b.setMarkerLengths(d, {
        start: s,
        end: t
      });
    }, [b, d, s, t]), useLayoutEffect(() => {
      b.setTransition(d, g ?? null, () => transitionVarsOf(h.current));
      let a = i && j ? i : null;
      return a?.add(d), () => {
        a?.delete(d);
      };
    }, [b, d, g, h, i, j]), useLayoutEffect(() => {
      let c = a.registerEdge(d, v());
      return u.current = c, () => {
        c.unregister(), u.current === c && (u.current = null), b.setMarkerLengths(d, null), b.setTransition(d, null);
      };
    }, [a, b, d]), useLayoutEffect(() => {
      u.current?.update(v());
    }, [k, l, m, n, o, p, q, r]);
  }(A, B, h, {
    from: i,
    to: j,
    fromAnchor: k,
    toAnchor: l,
    fromGap: m,
    toGap: n,
    path: o,
    label: p
  }, {
    start: q?.length ?? 0,
    end: r?.length ?? 0
  }, w, I, J?.draggableEdges, v);
  let K = `diagram-marker${useId().replace(/[^\w-]/g, "")}`,
    L = q ? `${K}-start` : undefined,
    M = r ? `${K}-end` : undefined,
    N = useCallback(() => function (a, b, c, d) {
      if (!a) return;
      let e = function (a) {
          let b = [];
          for (let e of a) {
            for (let a = b.length - 1; a >= 0; a--) {
              var c, d;
              let f = b[a];
              c = e, d = f, c.x < d.x + d.width && d.x < c.x + c.width && c.y < d.y + d.height && d.y < c.y + c.height && (e = unionOfRects([e, f]) ?? e, b.splice(a, 1), a = b.length);
            }
            b.push(e);
          }
          return b;
        }(edgeContentBoxes(c, d, true)),
        f = c && segmentsBounds(c.segments),
        g = a.querySelector(":scope > clipPath[data-diagram-edge-cut]"),
        h = e.length && f ? `url(#${b})` : null;
      for (let b of a.querySelectorAll("[data-diagram-edge-path]")) b.getAttribute("clip-path") !== h && (h ? b.setAttribute("clip-path", h) : b.removeAttribute("clip-path"));
      if (!h || !f) return void g?.remove();
      g || ((g = createSvgElement("clipPath", {
        id: b,
        "data-diagram-edge-cut": ""
      })).append(createSvgElement("path", {
        "clip-rule": "evenodd"
      })), a.prepend(g));
      let i = inflateRect(unionOfRects([f, ...e]) ?? f, 128, 128);
      g.firstElementChild?.setAttribute("d", [i, ...e].map(rectPathD).join(""));
    }(I.current, `${K}-cut`, B.get(h), G.get(h)), [K, B, h, G]);
  useLayoutEffect(() => D.retainZ(H, t), [D, H, t]);
  let O = useSubscription(useCallback(a => C.subscribeEdge(h, a), [C, h]), () => C.isEdgeVisible(h)),
    P = useSubscription(D.subscribe, () => D.group(H, t)),
    Q = useRef(null);
  useEdgeGeometrySubscription(B, h, O && !!P, a => {
    Q.current?.setAttribute("d", a.hitD);
  }), g = O && !!P, useLayoutEffect(() => {
    g && N();
  }, [N, g]);
  let R = useMergedRefs(a, I),
    U = useItemSelectionAttrs("Diagram.Edge", h, u, I, O && !!P, y["aria-description"], F, P),
    V = useItemFocusAttrs("Diagram.Edge", h, I, O && !!P, y["aria-describedby"], false);
  if (!O || !P) return null;
  let W = B.get(h),
    X = p ?? E.current.edgeName(isPointEnd(i) ? E.current.pointEnd : itemNameOf(A, E.current, i), isPointEnd(j) ? E.current.pointEnd : itemNameOf(A, E.current, j)),
    Y = Children.toArray(x).some(a => isValidElement(a) && a.type === EdgePath);
  return createPortal(<EdgeContext.Provider value={{
    id: h,
    layer: H,
    zIndex: t,
    markerStart: L,
    markerEnd: M,
    cut: N
  }}><g ref={R} role="group" aria-roledescription="edge" aria-label={y["aria-labelledby"] ? undefined : X} data-id={h} data-diagram-edge="" data-draggable={v && J?.enabled && J.moveEdge ? "" : undefined} stroke="currentColor" {...y} {...U} {...V}>{q || r ? <defs>{q && L ? <MarkerDef id={L} spec={q} /> : null}{r && M ? <MarkerDef id={M} spec={r} /> : null}</defs> : null}<path ref={Q} d={W?.hitD} fill="none" stroke="transparent" style={{
        strokeWidth: `calc(${z}px / var(--diagram-zoom, 1))`
      }} strokeDasharray="none" pointerEvents="stroke" data-diagram-edge-hit="" />{Y ? null : <EdgePath />}{x}</g></EdgeContext.Provider>, P);
}, memoComparator("Diagram.Edge", ["from", "to", "fromAnchor", "toAnchor", "path", "markerStart", "markerEnd"]));
Edge.displayName = "Diagram.Edge";
// id -> url(#id) or undefined
export let urlRef = a => a ? `url(#${a})` : undefined,
  EdgePath = function ({
    asChild: a = false,
    ref: d,
    ...e
  }) {
    let f = useEdgeContext("Diagram.EdgePath"),
      {
        edges: g
      } = useEngine("Diagram.EdgePath"),
      h = useRef(null),
      i = useMergedRefs(d, h);
    useEdgeGeometrySubscription(g, f.id, true, a => {
      h.current?.setAttribute("d", a.d);
    });
    let j = {
      ref: i,
      d: g.get(f.id)?.d,
      fill: "none",
      markerStart: urlRef(f.markerStart),
      markerEnd: urlRef(f.markerEnd),
      pointerEvents: "none",
      "data-diagram-edge-path": "",
      ...e
    };
    return a ? <Slot {...j} /> : <path {...j} />;
  };
// CSS translate string centring an element on a diagram point
export function centeredTranslate(a) {
  return `calc(${a.x}px - 50%) calc(${a.y}px - 50%)`;
}
// CSS translate placing content at a position along the path and on its side
export function edgeContentTranslate(a, b) {
  var c, d;
  let e = a && pointAlongPathWithSide(a.segments, b.at, b.side);
  return e ? (c = e.point, d = e.shift, `calc(${c.x}px - ${50 - 50 * d.x}%) calc(${c.y}px - ${50 - 50 * d.y}%)`) : undefined;
}
EdgePath.displayName = "Diagram.EdgePath";

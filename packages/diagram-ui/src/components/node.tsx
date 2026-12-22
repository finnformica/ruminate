// Ported from diagram-ui's docs-site bundle (module 3665). See README.md.
import { memo, useCallback, useContext, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react"
import { transitionVarsOf } from "./edge-dom-hooks"
import { useItemFocusAttrs, useItemSelectionAttrs } from "./item-state-attrs"
import { lerpNumber, translateOf, useSweepPorts } from "./node-shared"
import { Slot } from "./slot"
import { EditorContext, InsideNodesContext, ParentNodeContext, ParentOffsetContext, offsetWithinGroup, useEngine } from "../engine/contexts"
import { memoComparator } from "../engine/memo-compare"
import { useMergedRefs } from "../engine/react-utils"
import { normalizeInsets } from "../motion/geometry"
import { defaultAnimationEnv, runTransition } from "../motion/transitions"
import { isNumberKind } from "../util/number-guards"

// The Node's default `shape` prop: { kind: 'rect' }
export let DEFAULT_NODE_SHAPE = {
    kind: "rect"
  },
  HIDDEN_NODE_STYLE = {
    display: "none"
  },
  Node = memo(function ({
    ref: a,
    ...d
  }) {
    var e;
    let {
        id: f,
        label: g,
        x: h,
        y: i,
        width: j,
        height: k,
        shape: l = DEFAULT_NODE_SHAPE,
        insets: m,
        asChild: n = false,
        zIndex: o,
        selectable: p = true,
        draggable: q = false,
        resizable: r = false,
        autoFocus: s = false,
        transition: t,
        style: u,
        children: v,
        ...w
      } = d,
      x = checkNodeSize(j, "width", f),
      y = checkNodeSize(k, "height", f),
      z = useEngine("Diagram.Node"),
      {
        store: B,
        culler: D,
        motion: E,
        groups: F
      } = z,
      G = useContext(ParentNodeContext),
      I = useContext(ParentOffsetContext),
      J = normalizeInsets(m, ""),
      K = useMemo(() => ({
        x: J.left,
        y: J.top
      }), [J.left, J.top]),
      L = useContext(EditorContext),
      M = useContext(InsideNodesContext);
    if (undefined === G && !M) throw Error("[diagram-ui] Diagram.Node must be rendered inside Diagram.Nodes or another Diagram.Node.");
    let N = useRef(null),
      O = useMergedRefs(a, N),
      P = useCallback(a => D.subscribe(f, a), [D, f]),
      Q = useSyncExternalStore(P, () => D.isVisible(f), () => true);
    !function (a) {
      let {
          store: b,
          motion: d,
          groups: e,
          id: f,
          box: g,
          shape: h,
          label: i,
          parentId: j,
          insets: k,
          element: l,
          visible: m
        } = a,
        {
          draggables: n,
          draggable: o,
          resizables: p,
          resizable: q,
          autoSizes: r
        } = a,
        {
          x: s,
          y: t,
          width: u,
          height: v
        } = g,
        w = undefined === u,
        x = undefined === v,
        y = m && a.autoSized,
        z = useRef(null),
        B = useRef(null),
        D = useRef(null),
        E = useRef(g),
        F = useRef(g),
        G = useRef(null),
        H = a => ({
          ...a,
          width: a.width ?? B.current?.width,
          height: a.height ?? B.current?.height
        }),
        I = (a, b) => {
          let c = b ?? E.current,
            d = offsetWithinGroup(e, E.current.offset);
          a.style.translate = translateOf({
            x: c.x + d.x,
            y: c.y + d.y
          });
          let f = b?.width ?? E.current.width,
            g = b?.height ?? E.current.height;
          a.style.width = undefined === f ? "" : `${f}px`, a.style.height = undefined === g ? "" : `${g}px`;
        };
      useLayoutEffect(() => {
        G.current = {
          x: s,
          y: t,
          width: u,
          height: v,
          shape: h,
          label: i,
          parentId: j,
          insets: k
        };
        let a = b.registerNode(f, H(G.current));
        return z.current = a, () => {
          a.unregister(), z.current === a && (z.current = null), D.current?.stop(), D.current = null, d.set(f, null);
        };
      }, [b, d, f]), useLayoutEffect(() => {
        let a = n && o ? n : null,
          b = p && q ? p : null;
        if (!a && !b) return;
        let c = b && (w || x) ? r : undefined;
        return a?.add(f), b?.add(f), c?.set(f, {
          width: w,
          height: x
        }), () => {
          a?.delete(f), b?.delete(f), c?.delete(f);
        };
      }, [n, p, r, f, o, q, w, x]), useLayoutEffect(() => {
        G.current = {
          x: s,
          y: t,
          width: u,
          height: v,
          shape: h,
          label: i,
          parentId: j,
          insets: k
        }, z.current?.update(H(G.current));
      }, [s, t, u, v, h, i, j, k]), useLayoutEffect(() => {
        let a = l.current;
        if (!y || !a) return;
        let b = () => {
          let b = {
              width: a.offsetWidth,
              height: a.offsetHeight
            },
            c = B.current;
          (!c || c.width !== b.width || c.height !== b.height) && (B.current = b, G.current && z.current?.update(H(G.current)));
        };
        b();
        let c = "u" < typeof ResizeObserver ? null : new ResizeObserver(b);
        return c?.observe(a), () => c?.disconnect();
      }, [l, y]), useLayoutEffect(() => {
        E.current = g;
        let a = d.get(f);
        (a || undefined !== g.offset.group) && l.current && I(l.current, a);
      });
      let J = g.offset.group;
      useLayoutEffect(() => {
        if (!m) return;
        let a = d.subscribe(f, a => {
            l.current && I(l.current, a);
          }),
          b = undefined === J ? undefined : e.subscribe(J, () => {
            l.current && I(l.current, d.get(f));
          });
        return () => {
          a(), b?.();
        };
      }, [d, e, J, f, m, l]), useLayoutEffect(() => {
        let b = F.current;
        if (F.current = g, b.x === s && b.y === t && b.width === u && b.height === v) return;
        D.current?.stop(), D.current = null;
        let {
          transition: c,
          dropArrived: e
        } = a;
        if (e.current?.(f, {
          x: s,
          y: t,
          width: u,
          height: v
        })) return;
        let h = d.get(f),
          i = {
            x: h?.x ?? b.x,
            y: h?.y ?? b.y,
            width: h?.width ?? b.width,
            height: h?.height ?? b.height
          },
          {
            width: j,
            height: k
          } = i,
          m = undefined !== j && undefined !== k && undefined !== u && undefined !== v,
          n = a => {
            let b = {
              x: lerpNumber(i.x, s, a),
              y: lerpNumber(i.y, t, a),
              transition: true
            };
            return m ? {
              ...b,
              width: lerpNumber(j, u, a),
              height: lerpNumber(k, v, a)
            } : b;
          },
          o = c ? runTransition(c, 0, 1, a => d.set(f, n(a)), () => {
            D.current = null, d.set(f, null);
          }, defaultAnimationEnv, () => transitionVarsOf(l.current)) : null;
        o ? (D.current = o, d.set(f, n(0))) : h && d.set(f, null);
      }, [s, t, u, v]);
    }({
      store: B,
      motion: E,
      groups: F,
      id: f,
      box: {
        x: h,
        y: i,
        width: x,
        height: y,
        offset: I
      },
      shape: l,
      label: g,
      parentId: G,
      insets: J,
      element: N,
      visible: Q,
      autoSized: undefined === x || undefined === y,
      draggables: L?.draggable,
      draggable: q,
      resizables: L?.resizable,
      resizable: r,
      autoSizes: L?.autoSize,
      transition: t,
      dropArrived: z.dropArrived
    });
    let R = useItemSelectionAttrs("Diagram.Node", f, p, N, Q, w["aria-description"]),
      S = useItemFocusAttrs("Diagram.Node", f, N, Q, w["aria-describedby"], true);
    useSweepPorts(B, f, Q), e = z.focusItem, useLayoutEffect(() => {
      s && e(f);
    }, []);
    let T = !Q && B.childrenOf(f).size > 0;
    if (!Q && !T) return null;
    let U = n ? Slot : "div",
      V = offsetWithinGroup(F, I),
      W = {
        position: "absolute",
        left: 0,
        top: 0,
        translate: translateOf({
          x: h + V.x,
          y: i + V.y
        }),
        width: x,
        height: y,
        zIndex: o,
        ...u,
        ...(T ? HIDDEN_NODE_STYLE : undefined)
      };
    return <ParentNodeContext.Provider value={f}><ParentOffsetContext.Provider value={K}><U ref={O} role="group" aria-roledescription="node" aria-label={w["aria-labelledby"] ? undefined : g} data-id={f} data-diagram-node="" data-draggable={q && L?.enabled ? "" : undefined} data-resizable={r && L?.enabled && L.resize ? "" : undefined} {...w} {...R} {...S} style={W}>{v}</U></ParentOffsetContext.Provider></ParentNodeContext.Provider>;
  }, memoComparator("Diagram.Node", ["shape", "insets"]));
// Returns the width/height prop as is after a dev-only nonNegative check (the dimension name and node id arguments are unused after minification)
function checkNodeSize(a, b, c) {
  if (undefined === a || isNumberKind(a, "nonNegative")) return a;
}
// The public diagram-ui/paths `midpoint(a, b)`: the point halfway between two points
export function midpoint(a, b) {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2
  };
}
Node.displayName = "Diagram.Node";

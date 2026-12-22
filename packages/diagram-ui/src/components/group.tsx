// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
import { memo, useCallback, useContext, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react"
import { useItemFocusAttrs, useItemSelectionAttrs } from "./item-state-attrs"
import { GROUP_RECT_SHAPE, isRegisteredWithoutBounds, translateOf, useSweepPorts } from "./node-shared"
import { Slot } from "./slot"
import { EditorContext, InsideNodesContext, ParentNodeContext, ParentOffsetContext, offsetWithinGroup, useEngine } from "../engine/contexts"
import { memoComparator } from "../engine/memo-compare"
import { useMergedRefs } from "../engine/react-utils"
import { normalizeInsets } from "../motion/geometry"

// { display: "none" }: applied to a culled Group that still has children.
export let DISPLAY_NONE_STYLE = {
    display: "none"
  },
  Group = memo(function ({
    ref: a,
    ...d
  }) {
    let {
        id: e,
        label: f,
        padding: g,
        asChild: h = false,
        selectable: i = true,
        draggable: j = false,
        resizable: k = false,
        style: l,
        children: m,
        ...n
      } = d,
      {
        store: o,
        culler: p,
        motion: q,
        groups: r
      } = useEngine("Diagram.Group"),
      s = useContext(ParentNodeContext),
      t = useContext(ParentOffsetContext),
      u = useContext(EditorContext),
      v = useContext(InsideNodesContext);
    if (undefined === s && !v) throw Error("[diagram-ui] Diagram.Group must be rendered inside Diagram.Nodes or a Diagram.Node.");
    let {
        top: w,
        right: x,
        bottom: y,
        left: z
      } = normalizeInsets(g, "", "padding"),
      A = useMemo(() => ({
        top: w,
        right: x,
        bottom: y,
        left: z
      }), [w, x, y, z]),
      B = useMemo(() => ({
        x: 0,
        y: 0,
        group: e
      }), [e]),
      C = useRef(null),
      D = useMergedRefs(a, C),
      E = useCallback(a => p.subscribe(e, a), [p, e]),
      F = useSyncExternalStore(E, () => p.isVisible(e), () => true);
    !function (a) {
      let {
          store: b,
          motion: d,
          groups: e,
          id: f,
          label: g,
          parentId: h,
          padding: i,
          element: j,
          visible: k
        } = a,
        {
          draggables: l,
          draggable: m,
          resizables: n,
          resizable: o
        } = a,
        p = useRef(null),
        q = useRef(a.parentOffset);
      q.current = a.parentOffset;
      let r = useRef(a.visibility);
      r.current = a.visibility;
      let s = () => {
          let a = j.current,
            c = e.get(f);
          a && function (a, b, c, d, e, f = "") {
            let g = (c?.x ?? 0) + d.x + (b?.x ?? 0),
              h = (c?.y ?? 0) + d.y + (b?.y ?? 0);
            a.style.translate = translateOf({
              x: g,
              y: h
            }), a.style.width = b ? `${b.width}px` : "", a.style.height = b ? `${b.height}px` : "", a.style.visibility = e ? "hidden" : f;
          }(a, c, d.get(f), offsetWithinGroup(e, q.current), isRegisteredWithoutBounds(b, f, c), r.current);
        },
        t = a.parentOffset.group,
        u = () => ({
          x: 0,
          y: 0,
          shape: GROUP_RECT_SHAPE,
          label: g,
          parentId: h,
          group: true,
          padding: i
        });
      useLayoutEffect(() => {
        let a = b.registerNode(f, u());
        return p.current = a, () => {
          a.unregister(), p.current === a && (p.current = null), d.set(f, null);
        };
      }, [b, d, f]), useLayoutEffect(() => {
        p.current?.update(u());
      }, [g, h, i]), useLayoutEffect(() => {
        let a = l && m ? l : null,
          b = n && o ? n : null;
        return a?.add(f), b?.add(f), () => {
          a?.delete(f), b?.delete(f);
        };
      }, [l, n, f, m, o]), useLayoutEffect(s), useLayoutEffect(() => {
        if (!k) return;
        let a = e.subscribe(f, s),
          b = d.subscribe(f, s),
          c = undefined === t ? undefined : e.subscribe(t, s);
        return () => {
          a(), b(), c?.();
        };
      }, [e, d, f, k, t]);
    }({
      store: o,
      motion: q,
      groups: r,
      id: e,
      label: f,
      parentId: s,
      parentOffset: t,
      padding: A,
      element: C,
      visibility: l?.visibility,
      visible: F,
      draggables: u?.draggable,
      draggable: j,
      resizables: u?.resizable,
      resizable: k
    });
    let G = useItemSelectionAttrs("Diagram.Group", e, i, C, F, n["aria-description"]),
      I = useItemFocusAttrs("Diagram.Group", e, C, F, n["aria-describedby"], true);
    useSweepPorts(o, e, F);
    let J = !F && o.childrenOf(e).size > 0;
    if (!F && !J) return null;
    let K = h ? Slot : "div",
      L = r.get(e),
      M = q.get(e),
      N = offsetWithinGroup(r, t),
      O = {
        position: "absolute",
        left: 0,
        top: 0,
        translate: translateOf({
          x: (M?.x ?? 0) + N.x + (L?.x ?? 0),
          y: (M?.y ?? 0) + N.y + (L?.y ?? 0)
        }),
        width: L?.width,
        height: L?.height,
        ...l,
        ...(isRegisteredWithoutBounds(o, e, L) ? {
          visibility: "hidden"
        } : undefined),
        ...(J ? DISPLAY_NONE_STYLE : undefined)
      };
    return <ParentNodeContext.Provider value={e}><ParentOffsetContext.Provider value={B}><K ref={D} role="group" aria-roledescription="group" aria-label={n["aria-labelledby"] ? undefined : f} data-id={e} data-diagram-node="" data-diagram-group="" data-draggable={j && u?.enabled ? "" : undefined} data-resizable={k && u?.enabled && u.resize ? "" : undefined} {...n} {...G} {...I} style={O}>{m}</K></ParentOffsetContext.Provider></ParentNodeContext.Provider>;
  }, memoComparator("Diagram.Group", ["padding"]));
Group.displayName = "Diagram.Group";

// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { useContext, useLayoutEffect, useRef } from "react"
import { InsideSelectionBoundsContext } from "./resize-handle"
import { Slot } from "./slot"
import { withoutDescendants } from "../editor/resize-math"
import { EditorContext, InsideViewportContext, ParentNodeContext, useEngine } from "../engine/contexts"
import { boundsOfItems } from "../engine/item-bounds"
import { useMergedRefs } from "../engine/react-utils"

// 'Diagram.SelectionBounds' display name
export let SELECTION_BOUNDS_NAME = "Diagram.SelectionBounds",
  SelectionBounds = function ({
    ref: a,
    asChild: d = false,
    style: e,
    children: f,
    ...g
  }) {
    let h,
      i = useEngine(SELECTION_BOUNDS_NAME);
    if (!useContext(InsideViewportContext)) throw Error(`[diagram-ui] ${SELECTION_BOUNDS_NAME} must be rendered inside Diagram.Viewport.`);
    let j = useContext(EditorContext);
    useContext(ParentNodeContext);
    let k = useRef(null),
      l = useMergedRefs(a, k);
    h = !!j && j.enabled && j.resize, useLayoutEffect(() => {
      let a = k.current;
      if (!a || !j) return;
      let {
          selection: b,
          store: c,
          motion: d,
          edges: e
        } = i,
        f = new Set(),
        g = () => {
          l = false, (() => {
            let d = h ? withoutDescendants(c, b.get()) : [],
              f = d.length >= 2 ? boundsOfItems(d, e, c) : null;
            if (!f) {
              a.style.display = "none", a.setAttribute("data-state", "closed"), a.removeAttribute("data-disabled");
              return;
            }
            a.style.display = "", a.style.translate = `${f.x}px ${f.y}px`, a.style.width = `${f.width}px`, a.style.height = `${f.height}px`, a.setAttribute("data-state", "open"), d.every(a => j.resizable.has(a)) ? a.removeAttribute("data-disabled") : a.setAttribute("data-disabled", "");
          })();
        },
        l = false,
        m = false,
        n = () => {
          l || m || (l = true, queueMicrotask(() => {
            l && !m && g();
          }));
        },
        o = () => {
          (() => {
            if (f = new Set(), !h) return;
            let a = (b, d) => {
              if (f.add(b), d < 64) for (let e of c.childrenOf(b)) a(e, d + 1);
            };
            for (let d of withoutDescendants(c, b.get())) {
              a(d, 0);
              let b = c.getNode(d)?.parentId;
              for (let a = 0; undefined !== b && a < 64; a++) f.add(b), b = c.getNode(b)?.parentId;
            }
          })(), g();
        };
      o(), j.selectionBounds.add(a), j.resizableChanges.add(n);
      let p = [b.subscribeAll(o), c.subscribe(o), d.subscribeAll(a => {
        f.has(a) && n();
      }), e.subscribeChanges(n), () => j.resizableChanges.delete(n)];
      return () => {
        for (let b of (m = true, j.selectionBounds.delete(a), p)) b();
      };
    }, [i, j, k, h]);
    let Component = d ? Slot : "div";
    return <InsideSelectionBoundsContext.Provider value><Component ref={l} aria-hidden data-diagram-selection-bounds="" data-state="closed" {...g} style={{
        position: "absolute",
        left: 0,
        top: 0,
        boxSizing: "border-box",
        pointerEvents: "none",
        zIndex: 0x7fffffff,
        display: "none",
        ...e
      }}>{f}</Component></InsideSelectionBoundsContext.Provider>;
  };
SelectionBounds.displayName = SELECTION_BOUNDS_NAME;

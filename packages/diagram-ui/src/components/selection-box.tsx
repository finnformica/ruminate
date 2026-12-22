// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { useContext, useLayoutEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { Slot } from "./slot"
import { onEscapeCapture } from "../editor/editor-dom-utils"
import { rectBetweenPoints, rectContainsRect, segmentIntersectsRect } from "../editor/editor"
import { InsideViewportContext, useEngine } from "../engine/contexts"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import { diagramToScreenPoint, rectsIntersect, screenToDiagramPoint } from "../motion/geometry"
import { flattenSegments } from "../motion/path-geometry"

// Screen-reader-only style (1px clipped box); used by another module's live region (L15883), not within this module
export let VISUALLY_HIDDEN_STYLE = {
    position: "absolute",
    width: 1,
    height: 1,
    padding: 0,
    margin: -1,
    overflow: "hidden",
    clip: "rect(0, 0, 0, 0)",
    whiteSpace: "nowrap",
    border: 0
  },
  SELECTION_BOX_NAME = "Diagram.SelectionBox",
  SelectionBox = function ({
    asChild: a = false,
    mode: e = "contain",
    onBoxStart: f,
    style: g,
    ref: h,
    ...i
  }) {
    let j,
      k = useEngine(SELECTION_BOX_NAME);
    if (!useContext(InsideViewportContext)) throw Error(`[diagram-ui] ${SELECTION_BOX_NAME} must be rendered inside Diagram.Viewport.`);
    let {
        overlay: l
      } = k,
      m = useSubscription(l.subscribe, l.get),
      n = useRef(null),
      o = useMergedRefs(h, n);
    if ((j = useRef({
      mode: e,
      onBoxStart: f
    })).current = {
      mode: e,
      onBoxStart: f
    }, useLayoutEffect(() => {
      if (!m) return;
      let {
          selection: a,
          selectionBox: b,
          store: c,
          edges: d,
          motion: e,
          viewport: f,
          interaction: g,
          viewportElement: h
        } = k,
        i = null,
        l = {
          claim(b, k) {
            if ("multiple" !== a.getMode()) return null;
            let {
              mode: l,
              onBoxStart: m
            } = j.current;
            if (m) {
              let a = new CustomEvent("diagram.selectionBoxStart", {
                cancelable: true,
                detail: {
                  originalEvent: b
                }
              });
              if (m(a), a.defaultPrevented) return null;
            }
            i?.end(false);
            let o = b.shiftKey,
              p = screenToDiagramPoint(f.get(), k),
              q = function (a) {
                if ("function" != typeof a) {
                  let b = "intersect" === a ? "intersect" : "contain";
                  return () => b;
                }
                let b = new Map();
                return (c, d) => {
                  let e = b.get(c);
                  return undefined === e && (e = ((b, c) => {
                    try {
                      return "intersect" === a({
                        id: b,
                        kind: c
                      }) ? "intersect" : "contain";
                    } catch (a) {
                      return "contain";
                    }
                  })(c, d), b.set(c, e)), e;
                };
              }(l),
              r = false,
              s = false,
              t = [],
              u = k,
              v = null,
              w = {
                move(b) {
                  let i;
                  if (s) return;
                  if (!r) {
                    if (3 >= Math.hypot(b.x - k.x, b.y - k.y)) return;
                    r = true, c.flush(), h.current && (h.current.dataset.selecting = ""), g.set("box", true);
                    let a = onEscapeCapture(() => {
                        w.end(false);
                      }),
                      d = f.subscribe(() => w.move(u));
                    v = () => {
                      a(), d();
                    };
                  }
                  u = b;
                  let j = f.get(),
                    l = rectBetweenPoints(diagramToScreenPoint(j, p), b);
                  (i = n.current) && (i.style.display = "", i.style.transform = `translate(${l.x}px, ${l.y}px)`, i.style.width = `${l.width}px`, i.style.height = `${l.height}px`, i.dataset.state = "open"), t = function (a, b, c, d, {
                    include: e = () => true,
                    mode: f = "contain"
                  } = {}) {
                    let g = [],
                      h = "function" == typeof f ? f : () => f,
                      i = d.active() ? null : new Set(b.queryNodes(a)),
                      j = [];
                    for (let d of b.itemIds()) {
                      if (b.getEdge(d)) {
                        j.push(d);
                        continue;
                      }
                      if (i && !i.has(d) || !e(d)) continue;
                      let f = c.nodeGeometry(d)?.bounds ?? b.getAbsoluteBounds(d);
                      f && rectsIntersect(a, f) && ("intersect" === h(d, "node") || rectContainsRect(a, f)) && g.push(d);
                    }
                    for (let b of j) e(b) && function (a, b, c, d) {
                      let e = c.get(b);
                      return !!e && !!rectsIntersect(a, e.bounds) && ("intersect" === d(b, "edge") ? function (a, b) {
                        if (1 === a.length) return segmentIntersectsRect(a[0], a[0], b);
                        for (let c = 1; c < a.length; c++) if (segmentIntersectsRect(a[c - 1], a[c], b)) return true;
                        return false;
                      }(flattenSegments(e.hitSegments), a) : rectContainsRect(a, e.bounds));
                    }(a, b, c, h) && g.push(b);
                    return g;
                  }({
                    x: (l.x - j.x) / j.zoom,
                    y: (l.y - j.y) / j.zoom,
                    width: l.width / j.zoom,
                    height: l.height / j.zoom
                  }, c, d, e, {
                    include: a.isSelectable,
                    mode: q
                  }), a.setPreview(t);
                },
                end(b) {
                  if (!s && (s = true, i === w && (i = null), r)) {
                    let c;
                    v?.(), (c = n.current) && (c.style.display = "none", c.dataset.state = "closed"), a.setPreview([]), h.current && delete h.current.dataset.selecting, g.set("box", false), b && a.request(function (a, b, c, d) {
                      if ("multiple" !== d) return a;
                      if (!c) return b;
                      let e = new Set(a);
                      return [...a, ...b.filter(a => !e.has(a))];
                    }(a.get(), t, o, a.getMode()), "box");
                  }
                }
              };
            return i = w, w;
          }
        };
      return b.current = l, () => {
        i?.end(false), b.current === l && (b.current = null);
      };
    }, [k, m, n]), !m) return null;
    let p = {
        ...g,
        position: "absolute",
        left: 0,
        top: 0,
        pointerEvents: "none",
        display: "none"
      },
      Component = a ? Slot : "div";
    return createPortal(<Component ref={o} data-diagram-selection-box="" data-state="closed" aria-hidden {...i} style={p} />, m);
  };
SelectionBox.displayName = SELECTION_BOX_NAME;

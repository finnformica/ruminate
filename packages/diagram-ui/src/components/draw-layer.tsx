// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
import { createContext, useContext, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { itemIdAt } from "./item-selectors"
import { Node } from "./node"
import { Slot } from "./slot"
import { onEscapeCapture } from "../editor/editor-dom-utils"
import { rectBetweenPoints } from "../editor/editor"
import { EditorContext, InsideViewportContext, useEngine } from "../engine/contexts"
import { listenModifierKeys, modifierHeld } from "../engine/modifier-keys"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import { screenToDiagramPoint } from "../motion/geometry"

// A zero-size rect at a point (a click's draw box).
let pointAsEmptyRect = a => ({
  x: a.x,
  y: a.y,
  width: 0,
  height: 0
});
// The box of a draw state: empty at `from` until moved, mirrored about `from` when fromCenter, else the rect between from and to.
function drawBoxOf(a) {
  var b, c;
  let d, e;
  return a.moved ? a.fromCenter ? (b = a.from, d = Math.abs((c = a.to).x - b.x), e = Math.abs(c.y - b.y), {
    x: b.x - d,
    y: b.y - e,
    width: 2 * d,
    height: 2 * e
  }) : rectBetweenPoints(a.from, a.to) : pointAsEmptyRect(a.from);
}
// Context from DrawLayer to DrawPreview: the set of registered preview elements.
let DrawLayerContext = createContext(null);
// Hover state: shows every registered preview at a point with the width/height its own style gave it, data-state=hover.
function showDrawPreviewsAt(a, b) {
  for (let {
    element: c,
    width: d,
    height: e
  } of a.previews) c.style.display = "", c.style.transform = `translate(${b.x}px, ${b.y}px)`, c.style.width = d, c.style.height = e, c.dataset.state = "hover";
}
// Closed state: hides every registered preview (display none, data-state=closed), restoring its style sizes.
function hideDrawPreviews(a) {
  for (let {
    element: b,
    width: c,
    height: d
  } of a.previews) b.style.display = "none", b.style.width = c, b.style.height = d, b.dataset.state = "closed";
}
// A style width/height to a CSS string: number -> px, undefined -> empty.
function cssLength(a) {
  return undefined === a ? "" : "number" == typeof a ? `${a}px` : a;
}
// "Diagram.DrawLayer", the display name used in errors.
export let DRAW_LAYER_NAME = "Diagram.DrawLayer",
  createDrawLayerRegistry = () => ({
    previews: new Set()
  }),
  DrawLayer = function ({
    asChild: a = false,
    onDrawStart: e,
    onDrawMove: f,
    onDrawEnd: g,
    onDrawCancel: h,
    fromCenter: i,
    drawOn: j = "anywhere",
    style: k,
    children: l,
    ref: m,
    ...n
  }) {
    let o = useEngine(DRAW_LAYER_NAME);
    if (!useContext(InsideViewportContext)) throw Error(`[diagram-ui] ${DRAW_LAYER_NAME} must be rendered inside Diagram.Viewport.`);
    let p = useContext(EditorContext),
      q = p?.enabled === true,
      r = useSubscription(o.overlay.subscribe, o.overlay.get),
      s = q ? r : null,
      [t, u] = useState(null),
      v = useMergedRefs(m, u),
      [w] = useState(createDrawLayerRegistry);
    if (!function (a, b, d, e, {
      onDrawStart: f,
      onDrawMove: g,
      onDrawEnd: h,
      onDrawCancel: i,
      fromCenter: j,
      drawOn: k
    }) {
      let l = useEffectEvent(a => f?.(a)),
        m = useEffectEvent(a => g?.(a)),
        n = useEffectEvent(a => h?.(a)),
        o = useEffectEvent(() => i?.()),
        p = useEffectEvent(a => modifierHeld(j, a)),
        q = useEffectEvent(() => "empty" === k);
      useLayoutEffect(() => {
        if (!b || !d) return;
        d.parentNode === b && b.firstChild !== d && b.insertBefore(d, b.firstChild);
        let {
            viewport: c,
            interaction: f,
            viewportElement: g
          } = a,
          h = g.current;
        if (!h) return;
        let i = null,
          j = null,
          k = () => {
            let a = h.getBoundingClientRect();
            i = {
              x: a.left,
              y: a.top
            };
          },
          r = (a, b) => {
            let d = i ?? {
              x: 0,
              y: 0
            };
            return screenToDiagramPoint(c.get(), {
              x: a - d.x,
              y: b - d.y
            });
          },
          s = () => {
            i = null;
          },
          t = "u" < typeof ResizeObserver ? null : new ResizeObserver(s);
        t?.observe(h), t?.observe(document.documentElement), window.addEventListener("scroll", s, {
          capture: true,
          passive: true
        }), window.addEventListener("resize", s);
        let u = a => !f.has("connect") && (q() ? !!a?.closest && !!h.contains(a) && null === itemIdAt(a, h) && !a.closest("[data-diagram-overlay]") : a instanceof Node && d.contains(a)),
          v = f.subscribe(() => {
            !j && f.has("connect") && hideDrawPreviews(e);
          }),
          w = a => {
            if (!j && 0 === a.buttons && "touch" !== a.pointerType) {
              if (!u(a.target)) return void hideDrawPreviews(e);
              i || k(), showDrawPreviewsAt(e, r(a.clientX, a.clientY));
            }
          },
          x = () => {
            j || hideDrawPreviews(e);
          };
        h.addEventListener("pointerenter", s), h.addEventListener("pointermove", w), h.addEventListener("pointerleave", x);
        let y = {
          claim(a, b) {
            var c;
            let g, h;
            if (0 !== a.button || !u(a.target)) return null;
            k();
            let i = r(a.clientX, a.clientY),
              s = new CustomEvent("diagram.drawStart", {
                cancelable: true,
                detail: {
                  from: i,
                  originalEvent: a
                }
              });
            if (l(s), s.defaultPrevented) return null;
            j?.end(null), a.preventDefault();
            let t = q() ? b : d;
            try {
              t.setPointerCapture(a.pointerId);
            } catch {}
            let v = (c = {
                x: a.clientX,
                y: a.clientY
              }, g = {
                from: {
                  ...i
                },
                to: {
                  ...i
                },
                points: [{
                  ...i
                }],
                box: pointAsEmptyRect(i),
                moved: false,
                fromCenter: false
              }, h = false, {
                state: g,
                get done() {
                  return h;
                },
                move(a, b) {
                  if (h || 0 === b.length) return g.moved;
                  for (let a of b) {
                    let b = g.points[g.points.length - 1];
                    (a.x !== b.x || a.y !== b.y) && g.points.push({
                      x: a.x,
                      y: a.y
                    });
                  }
                  let d = b[b.length - 1];
                  return g.to = {
                    x: d.x,
                    y: d.y
                  }, !g.moved && Math.hypot(a.x - c.x, a.y - c.y) > 3 && (g.moved = true), g.box = drawBoxOf(g), g.moved;
                },
                setBox(a) {
                  h || (g.box = {
                    x: a.x,
                    y: a.y,
                    width: a.width,
                    height: a.height
                  });
                },
                resetBox() {
                  h || (g.box = drawBoxOf(g));
                },
                setFromCenter(a) {
                  h || (g.fromCenter = a);
                },
                finish: () => !h && (h = true, true)
              }),
              {
                state: w
              } = v,
              x = a,
              y = a => ({
                from: {
                  ...w.from
                },
                to: {
                  ...w.to
                },
                points: w.points.slice(),
                box: {
                  ...w.box
                },
                moved: w.moved,
                fromCenter: w.fromCenter,
                originalEvent: a
              }),
              z = a => {
                x = a;
                let b = a.getCoalescedEvents?.() ?? [],
                  c = (b.length > 0 ? b : [a]).map(a => r(a.clientX, a.clientY)),
                  d = w.moved;
                v.setFromCenter(p(a)), v.move({
                  x: a.clientX,
                  y: a.clientY
                }, c) && (d || f.set("draw", true), A(a));
              },
              A = a => {
                let b = m(y(a));
                b && v.setBox(b);
                var c = w.box;
                for (let {
                  element: a
                } of e.previews) a.style.display = "", a.style.transform = `translate(${c.x}px, ${c.y}px)`, a.style.width = `${c.width}px`, a.style.height = `${c.height}px`, a.dataset.state = "drawing";
              },
              B = listenModifierKeys(a => {
                !v.done && w.moved && (v.setFromCenter(p(a)), v.resetBox(), A(a));
              }),
              C = onEscapeCapture(() => D.end(null)),
              D = {
                get done() {
                  return v.done;
                },
                move(a) {
                  v.done || z(a);
                },
                end(a) {
                  v.done || (a && (a.clientX !== x.clientX || a.clientY !== x.clientY) && z(a), v.finish(), C(), B(), j === D && (j = null), f.set("draw", false), hideDrawPreviews(e), a ? n(y(a)) : o());
                }
              };
            return j = D, showDrawPreviewsAt(e, i), D;
          }
        };
        return a.draw.current = y, () => {
          j?.end(null), a.draw.current === y && (a.draw.current = null), v(), h.removeEventListener("pointerenter", s), t?.disconnect(), window.removeEventListener("scroll", s, {
            capture: true
          }), window.removeEventListener("resize", s), h.removeEventListener("pointermove", w), h.removeEventListener("pointerleave", x), hideDrawPreviews(e);
        };
      }, [a, b, d, e]);
    }(o, s, t, w, {
      onDrawStart: e,
      onDrawMove: f,
      onDrawEnd: g,
      onDrawCancel: h,
      fromCenter: i,
      drawOn: j
    }), !s) return null;
    let x = {
        ...k,
        position: "absolute",
        inset: 0,
        pointerEvents: "empty" === j ? "none" : "auto",
        touchAction: "none"
      },
      Component = a ? Slot : "div";
    return createPortal(<DrawLayerContext.Provider value={w}><Component ref={v} data-diagram-draw-layer="" {...n} style={x}>{l}</Component></DrawLayerContext.Provider>, s);
  };
DrawLayer.displayName = DRAW_LAYER_NAME;
// "Diagram.DrawPreview", the display name used in errors.
export let DRAW_PREVIEW_NAME = "Diagram.DrawPreview",
  DrawPreview = function ({
    asChild: a = false,
    style: e,
    ref: f,
    ...g
  }) {
    var h, i;
    let j = useEngine(DRAW_PREVIEW_NAME),
      k = useContext(DrawLayerContext),
      l = useSubscription(j.content.subscribe, j.content.get),
      m = useRef(null),
      n = useMergedRefs(f, m);
    if (h = e?.width, i = e?.height, useLayoutEffect(() => {
      let a = m.current;
      if (!k || !a) return;
      let b = {
        element: a,
        width: cssLength(h),
        height: cssLength(i)
      };
      return k.previews.add(b), () => {
        k.previews.delete(b);
      };
    }, [k, m, h, i]), !k || !l) return null;
    let o = {
        ...e,
        position: "absolute",
        left: 0,
        top: 0,
        pointerEvents: "none",
        display: "none"
      },
      Component = a ? Slot : "div";
    return createPortal(<Component ref={n} data-diagram-draw-preview="" data-state="closed" aria-hidden {...g} style={o} />, l);
  };
DrawPreview.displayName = DRAW_PREVIEW_NAME;

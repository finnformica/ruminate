// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { createContext, useContext, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { edgeContentBoxes } from "./edge-cutout"
import { itemIdAt } from "./item-selectors"
import { ToolbarContext, renderToolbarButton, renderToolbarSeparator, useToolbarRovingFocus } from "./toolbar"
import { nextFrame } from "../editor/editor-dom-utils"
import { InsideViewportContext, KEYBOARD_MOVE_INTERACTION, useEngine } from "../engine/contexts"
import { boundsOfItems } from "../engine/item-bounds"
import { useDevCheck, useMergedRefs, useMountEffect, useSubscription } from "../engine/react-utils"
import { unionOfRects } from "../motion/geometry"
import { numberOrDefault } from "../util/number-guards"

// top<->bottom, left<->right, for flipping the selection toolbar's side on collision
let OPPOSITE_SIDE = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left"
};
// Free space beyond a side of the anchor rect inside the boundary rect, less sideOffset and collisionPadding
function sideRoomFor(a, b, c, d, e) {
  let f = b.x ?? 0,
    g = b.y ?? 0;
  switch (c) {
    case "top":
      return a.y - d - e - g;
    case "bottom":
      return g + b.height - e - (a.y + a.height + d);
    case "left":
      return a.x - d - e - f;
    case "right":
      return f + b.width - e - (a.x + a.width + d);
  }
}
// 'Diagram.SelectionToolbar.Root' display name
export let SELECTION_TOOLBAR_ROOT_NAME = "Diagram.SelectionToolbar.Root",
  SelectionToolbarPortalContext = createContext(false),
  SelectionToolbarRoot = function ({
    open: a,
    defaultOpen: e = true,
    onOpenChange: g,
    anchor: h = "selection",
    side: i = "top",
    align: j = "center",
    sideOffset: k,
    alignOffset: l,
    collisionPadding: m,
    collisionBoundary: n,
    style: o,
    onKeyDown: p,
    onPointerDown: q,
    onMouseDown: r,
    onClickCapture: s,
    onFocus: t,
    onBlur: u,
    children: v,
    ref: w,
    ...x
  }) {
    var y, z;
    let A,
      B = useEngine(SELECTION_TOOLBAR_ROOT_NAME),
      C = numberOrDefault(k, "finite", 8, ""),
      D = numberOrDefault(l, "finite", 0, ""),
      E = numberOrDefault(m, "finite", 8, "");
    if (!useContext(InsideViewportContext)) throw Error(`[diagram-ui] ${SELECTION_TOOLBAR_ROOT_NAME} must be rendered inside Diagram.Viewport.`);
    let {
        selection: F,
        store: G,
        overlay: H
      } = B,
      I = useContext(SelectionToolbarPortalContext),
      J = function (a) {
        let b = (Array.isArray(a) ? a : [a]).filter(a => null != a),
          [d, e] = useState(b);
        return d.length === b.length && d.every((a, c) => a === b[c]) ? d : (e(b), b);
      }(n),
      K = useRef(null),
      L = useMergedRefs(w, K);
    useDevCheck(SELECTION_TOOLBAR_ROOT_NAME, x);
    let M = useSubscription(H.subscribe, H.get),
      N = undefined !== a,
      [O, P] = useState(() => e && F.get().length > 0),
      Q = N ? a : O,
      {
        isOpen: R,
        propose: T
      } = function (a, b) {
        let d = useRef(null),
          [e, f] = useState(null);
        useLayoutEffect(() => {
          d.current === e && (d.current = null);
        }, [e]);
        let g = () => d.current?.open ?? a;
        return {
          isOpen: g,
          propose(a, c) {
            if (a === g()) return;
            let e = {
              open: a
            };
            d.current = e, f(e), b(a, c);
          }
        };
      }(Q, (a, b) => {
        g?.(a, {
          reason: b
        }), N || P(a);
      }),
      U = function (a, b) {
        let [d, e] = useState(a);
        return a && !d && e(true), useLayoutEffect(() => {
          if (a) return;
          let c = b.current,
            d = c && "function" == typeof getComputedStyle ? getComputedStyle(c).animationName : "";
          if (!c || !d || "none" === d) return void e(false);
          let f = a => {
            a.target === c && e(false);
          };
          return c.addEventListener("animationend", f), c.addEventListener("animationcancel", f), () => {
            c.removeEventListener("animationend", f), c.removeEventListener("animationcancel", f);
          };
        }, [a, b]), a || d;
      }(Q, K);
    !function (a, b, d) {
      let {
          selection: e,
          interaction: f
        } = a,
        g = useRef(false),
        h = useEffectEvent(a => {
          g.current = false, 0 === a.ids.length ? d(false, "cleared") : f.hidesToolbar() || d(true, "selection");
        }),
        i = useEffectEvent(a => {
          a ? b() && (g.current = true, d(false, "interaction")) : g.current && (g.current = false, e.get().length > 0 && d(true, "interaction"));
        });
      useLayoutEffect(() => {
        let a = f.hidesToolbar(),
          b = e.subscribeAll(h),
          c = f.subscribe(() => {
            let b = f.hidesToolbar();
            b !== a && (a = b, i(b));
          });
        return () => {
          b(), c();
        };
      }, [e, f]);
    }(B, R, T);
    let {
      toolbar: V,
      handleKeyDown: W
    } = useToolbarRovingFocus(K, "horizontal", SELECTION_TOOLBAR_ROOT_NAME, false);
    useLayoutEffect(() => {
      U && M && V.sync();
    }, [U, M, V]), y = I && U && null !== M, useLayoutEffect(() => {
      let a = K.current;
      if (y && a) return B.portalled.add(a), () => {
        B.portalled.delete(a);
      };
    }, [B, K, y]), function (a, b, d, e) {
      let {
        interaction: f,
        viewportElement: g
      } = a;
      useLayoutEffect(() => {
        let a = b.current;
        if (!d || !a) return;
        let c = a => {
          let b = g.current;
          b && f.has("wheel") && (a.preventDefault(), a.stopPropagation(), b.dispatchEvent(new WheelEvent("wheel", a)));
        };
        return a.addEventListener("wheel", c, {
          passive: false
        }), () => a.removeEventListener("wheel", c);
      }, [b, d, e, f, g]);
    }(B, K, U, M);
    let X = useRef({
        id: null,
        element: null
      }),
      Y = useRef(false),
      Z = useRef(null),
      $ = () => {
        Y.current = false, Z.current?.abort(), Z.current = null;
      };
    useMountEffect(() => $);
    let _ = useRef(null),
      aa = () => {
        let a = V.enabled(),
          b = _.current,
          c = b && a.includes(b) ? b : a[0];
        return !(!c || K.current?.hasAttribute("data-anchor-hidden")) && (c.focus({
          preventScroll: true
        }), true);
      };
    function ab(a) {
      let b = B.viewportElement.current;
      return {
        id: a && b ? itemIdAt(a, b) : null,
        element: a
      };
    }
    function ac() {
      let {
        id: a,
        element: b
      } = X.current;
      null !== a && (G.getNode(a) || G.getEdge(a)) ? B.focusItem(a, {
        reveal: false,
        reason: B.focusReason.current
      }) : null === a || b?.isConnected ? b?.isConnected ? b.focus?.({
        preventScroll: true
      }) : B.viewportElement.current?.focus({
        preventScroll: true
      }) : nextFrame(() => {
        let a = document.activeElement;
        a && a !== document.body || B.viewportElement.current?.focus({
          preventScroll: true
        });
      });
    }
    z = {
      enter(a) {
        if (Q) return X.current = ab(a), aa();
        if (0 === F.get().length) return false;
        X.current = ab(a), $(), Y.current = true;
        let b = new AbortController();
        for (let a of (Z.current = b, ["keydown", "pointerdown", "focusin"])) document.addEventListener(a, $, {
          capture: true,
          signal: b.signal
        });
        return T(true, "selection"), true;
      }
    }, useLayoutEffect(() => (B.selectionToolbar.current = z, () => {
      B.selectionToolbar.current = null;
    })), useLayoutEffect(() => (B.shortcuts.refresh(), B.shortcuts.refresh), [B]);
    let ad = useRef(false);
    if (A = useEffectEvent(() => {
      ad.current || (ad.current = true, B.announce("selectionToolbar", B.messages.current.selectionToolbarHint)), Y.current && ($(), queueMicrotask(aa));
    }), useLayoutEffect(() => {
      Q && A();
    }, [Q]), function (a, b, d, e, f, g, h, i) {
      let {
          selection: j,
          store: k,
          motion: l,
          edges: m,
          focus: n,
          viewport: o,
          overlay: p,
          viewportElement: q
        } = a,
        {
          contents: r,
          contentChanged: s,
          interaction: t
        } = a,
        {
          anchor: u,
          side: v,
          align: w,
          sideOffset: x,
          alignOffset: y,
          collisionPadding: z
        } = f,
        A = useEffectEvent(i);
      useLayoutEffect(() => {
        var a, c, e;
        let f,
          i = b.current,
          B = p.get();
        if (!d || !i || !B) return;
        let C = null,
          D = {
            width: i.offsetWidth,
            height: i.offsetHeight
          },
          E = {
            x: 0,
            y: 0
          },
          F = g ? (a = i, (f = document.createElement("div")).setAttribute("aria-hidden", "true"), f.setAttribute("data-diagram-origin", ""), f.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;visibility:hidden;pointer-events:none", a.after(f), f) : null,
          G = h.length > 0,
          H = null,
          I = () => {
            let a = q.current;
            if (!a || !(F || G)) return;
            let b = a.getBoundingClientRect(),
              c = b.left + a.clientLeft,
              d = b.top + a.clientTop;
            if (F) {
              let a = F.getBoundingClientRect();
              E.x = c - a.left, E.y = d - a.top;
            }
            if (!G) return;
            let e = h.map(a => {
              let b = a.getBoundingClientRect();
              return {
                x: b.left - c,
                y: b.top - d,
                width: b.width,
                height: b.height
              };
            });
            g || e.push({
              x: 0,
              y: 0,
              width: a.clientWidth,
              height: a.clientHeight
            }), H = function (a) {
              if (0 === a.length) return null;
              let b = -1 / 0,
                c = -1 / 0,
                d = 1 / 0,
                e = 1 / 0;
              for (let f of a) b = Math.max(b, f.x), c = Math.max(c, f.y), d = Math.min(d, f.x + f.width), e = Math.min(e, f.y + f.height);
              return d <= b || e <= c ? null : {
                x: b,
                y: c,
                width: d - b,
                height: e - c
              };
            }(e);
          },
          J = false,
          K = () => {
            setTimeout(() => {
              J = false, O || M();
            });
          },
          L = new AbortController();
        i.addEventListener("pointerdown", () => {
          if (!J && t.has(KEYBOARD_MOVE_INTERACTION)) for (let a of (J = true, ["pointerup", "pointercancel"])) window.addEventListener(a, K, {
            capture: true,
            once: true,
            signal: L.signal
          });
        }, {
          capture: true,
          signal: L.signal
        });
        let M = () => {
            let a, b;
            if (J) return;
            let c = o.get(),
              d = C && {
                x: C.x * c.zoom + c.x,
                y: C.y * c.zoom + c.y,
                width: C.width * c.zoom,
                height: C.height * c.zoom
              },
              e = G ? H : o.getOpenArea() ?? {
                x: 0,
                y: 0,
                width: B.clientWidth,
                height: B.clientHeight
              };
            if (!d || !e || (a = e.x ?? 0, b = e.y ?? 0, d.x + d.width < a || d.y + d.height < b || d.x > a + e.width || d.y > b + e.height)) {
              i.setAttribute("data-anchor-hidden", ""), i.style.visibility = "hidden", i.contains(document.activeElement) && A();
              return;
            }
            i.removeAttribute("data-anchor-hidden"), i.style.visibility = "";
            let f = function (a, b, c, d) {
                let {
                    align: e,
                    sideOffset: f,
                    alignOffset: g,
                    collisionPadding: h
                  } = d,
                  i = "top" === d.side || "bottom" === d.side,
                  j = i ? b.height : b.width,
                  k = d.side,
                  l = sideRoomFor(a, c, k, f, h);
                l < j && sideRoomFor(a, c, OPPOSITE_SIDE[k], f, h) > l && (k = OPPOSITE_SIDE[k]);
                let [m, n, o, p, q] = i ? [a.x, a.width, b.width, c.x ?? 0, c.width] : [a.y, a.height, b.height, c.y ?? 0, c.height],
                  r = m + (n - o) / 2 + g;
                "start" === e ? r = m + g : "end" === e && (r = m + n - o - g), r = Math.max(p + h, Math.min(r, p + q - h - o));
                let s = function (a, b, c, d) {
                  switch (c) {
                    case "top":
                      return a.y - d - b.height;
                    case "bottom":
                      return a.y + a.height + d;
                    case "left":
                      return a.x - d - b.width;
                    case "right":
                      return a.x + a.width + d;
                  }
                }(a, b, k, f);
                return i ? {
                  x: r,
                  y: s,
                  side: k,
                  align: e
                } : {
                  x: s,
                  y: r,
                  side: k,
                  align: e
                };
              }(d, D, e, {
                side: v,
                align: w,
                sideOffset: x,
                alignOffset: y,
                collisionPadding: z
              }),
              g = Math.round(E.x + f.x),
              h = Math.round(E.y + f.y);
            i.style.transform = `translate(${g}px, ${h}px)`, i.setAttribute("data-side", f.side), i.setAttribute("data-align", f.align);
          },
          N = false,
          O = false,
          P = () => {
            N = false;
            let a = (() => {
                if ("selection" === u) return [...j.get()];
                if ("focused" === u) {
                  let a = n.getFocused();
                  return null === a ? [] : [a];
                }
                return [u];
              })(),
              b = a.flatMap(a => edgeContentBoxes(m.get(a), r.get(a))),
              c = boundsOfItems(a, m, k);
            C = c && b.length ? unionOfRects([c, ...b]) : c, M();
          },
          Q = () => {
            N || (N = true, queueMicrotask(() => {
              N && !O && P();
            }));
          };
        I(), P();
        let R = [j.subscribeAll(P), k.subscribe(P), l.subscribeAll(Q), m.subscribeChanges(Q), n.subscribeAll(() => {
            "focused" === u && P();
          }), o.subscribe(M), o.subscribeInsets(M), (c = s, e = P, c.add(e), () => c.delete(e))],
          T = "u" < typeof ResizeObserver ? null : new ResizeObserver(() => {
            D.width = i.offsetWidth, D.height = i.offsetHeight, I(), M();
          });
        for (let a of (T?.observe(i), T?.observe(B), h)) T?.observe(a);
        (g || G) && T?.observe(document.documentElement);
        let U = () => {
            I(), M();
          },
          V = g || G;
        return V && (window.addEventListener("scroll", U, {
          capture: true,
          passive: true
        }), window.addEventListener("resize", U, {
          passive: true
        })), () => {
          for (let a of (O = true, L.abort(), R)) a();
          F?.remove(), T?.disconnect(), V && (window.removeEventListener("scroll", U, {
            capture: true
          }), window.removeEventListener("resize", U));
        };
      }, [a, b, d, e, u, v, w, x, y, z, g, h]);
    }(B, K, U, M, {
      anchor: h,
      side: i,
      align: j,
      sideOffset: C,
      alignOffset: D,
      collisionPadding: E
    }, I, J, ac), !U || !M) return null;
    let ae = <ToolbarContext.Provider value={V}><div ref={L} role="toolbar" aria-orientation="horizontal" data-orientation="horizontal" data-diagram-toolbar="" data-diagram-selection-toolbar="" data-state={Q ? "open" : "closed"} {...x} style={{
        ...o,
        position: I ? "fixed" : "absolute",
        left: 0,
        top: 0,
        pointerEvents: Q ? "auto" : "none"
      }} onKeyDown={function (a) {
        if (p?.(a), a.stopPropagation(), !a.defaultPrevented) {
          if ("Escape" === a.key) {
            a.preventDefault(), ac(), T(false, "escape");
            return;
          }
          if ("Tab" === a.key) {
            a.preventDefault(), ac();
            return;
          }
          W(a);
        }
      }} onPointerDown={function (a) {
        q?.(a);
        let {
          interaction: b
        } = B;
        "touch" === a.pointerType && (b.has("pan") || b.has("pinch")) || a.stopPropagation();
      }} onMouseDown={function (a) {
        r?.(a), a.target.closest?.("[data-diagram-toolbar-button]") && a.preventDefault();
      }} onClickCapture={function (a) {
        let b = a.nativeEvent;
        B.nodeDrag.current?.cancelKeyboardMove?.(b), B.edgeMove.current?.cancelKeyboardMove?.(b), s?.(a);
      }} onFocus={function (a) {
        t?.(a), a.stopPropagation();
        let b = a.target.closest?.("[data-diagram-toolbar-button]");
        b && (_.current = b);
      }} onBlur={function (a) {
        u?.(a), a.stopPropagation();
      }}>{v}</div></ToolbarContext.Provider>;
    return I ? ae : createPortal(ae, M);
  };
SelectionToolbarRoot.displayName = SELECTION_TOOLBAR_ROOT_NAME;
// Diagram.SelectionToolbar.Portal: renders children into `container` (default document.body) once the overlay exists, flagging SelectionToolbarPortalContext
export let SelectionToolbarPortal = function ({
  container: a,
  children: c
}) {
  let {
      overlay: e
    } = useEngine("Diagram.SelectionToolbar.Portal"),
    f = null !== useSubscription(e.subscribe, e.get),
    g = a ?? (f ? document.body : null);
  return f && g ? <SelectionToolbarPortalContext.Provider value>{createPortal(c, g)}</SelectionToolbarPortalContext.Provider> : null;
};
SelectionToolbarPortal.displayName = "Diagram.SelectionToolbar.Portal";
// Diagram.SelectionToolbar.Button
export let SelectionToolbarButton = function ({
  ref: a,
  ...b
}) {
  return renderToolbarButton("Diagram.SelectionToolbar.Button", SELECTION_TOOLBAR_ROOT_NAME, b, a);
};
SelectionToolbarButton.displayName = "Diagram.SelectionToolbar.Button";
// Diagram.SelectionToolbar.Separator
export let SelectionToolbarSeparator = function ({
  ref: a,
  ...b
}) {
  return renderToolbarSeparator("Diagram.SelectionToolbar.Separator", SELECTION_TOOLBAR_ROOT_NAME, b, a);
};
SelectionToolbarSeparator.displayName = "Diagram.SelectionToolbar.Separator";

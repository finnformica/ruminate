// Ported from diagram-ui's docs-site bundle (module 12344). See README.md.
import { Fragment, useContext, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import { CONTROL_SELECTOR, ITEM_SELECTOR, isItemOrContainer, itemIdAt, itemOrPortIdAt, pressKeepingControlAt } from "./item-selectors"
import { isSelectableOrInSelectable, selectByKeyboard, selectableAncestorOf } from "./item-state-attrs"
import { Node } from "./node"
import { ShortcutHelpDialog, isFocusableElement } from "./shortcut-help"
import { nextFrame } from "../editor/editor-dom-utils"
import { EditorContext, InsideViewportContext, useEngine } from "../engine/contexts"
import { chainHandler, useDevCheck, useMergedRefs, useSubscription } from "../engine/react-utils"
import { selectionAfterClick, toggleInSelection, uniqueIds } from "../engine/selection-utils"
import { ARROW_KEY_DIRECTIONS, DIRECTION_VECTORS, compareIds, connectionsOf, freeEdgeMidpoint, navigationCentreOf, navigationRectOf, nearestInDirection, portAbsolutePoint, topLeftmostId } from "../engine/spatial-navigation"
import { createWheelInterpreter } from "../engine/wheel-interpreter"
import { viewportTransformCss } from "../hooks"
import { inflateRect, normalizeInsets } from "../motion/geometry"
import { numberOrDefault } from "../util/number-guards"

// Diagram.Viewport (displayName at L15550). Takes `ref` as a plain prop. Reads the Root context (dd) and the Editor context (c2) to pick role group/application and the aria-description; inits the viewport store from `viewport`/`defaultViewport` (or {0,0,1}) on first render; a `useState` bag holds all gesture state (pan, pinch touches, Space-drag, press, selection box, drag claim, draw claim, wheel timer, uncaptured pointers); layout effects push minZoom/maxZoom/panBounds (`{content, padding}` becomes a content-bounds thunk)/zoomLevels/insets/css timing into the store, size it with a ResizeObserver, mirror the store to the content div's transform and `--diagram-zoom`/`data-zoom-level`, run defaultViewport='fit' once content bounds exist, and route a non-passive wheel listener through the wheel interpreter (cH). Pointer handlers claim, in order: draw layer, path edit, content move, connect, edge move, node resize, node drag, then the selection box, then pan (by `panOn`: empty/edge/middle/space; touch: one finger pans, two pinch); pointer capture only after 3px. Pointer up applies click selection (cS) and focuses edge content labels. Key handler: `?` opens the shortcut help dialog (h_), Alt+F10 enters the selection toolbar, then each editor feature's `key`/`nudge`/`tab`/deleteKey, then Tab out of the diagram (sentinel span trick), Esc up a level, Space toggles selection on key-up, Ctrl/Cmd+A, arrow spatial navigation (cw/cs), `E` cycles edges by angle, `]`/`[` follow outgoing/incoming, Enter into ports/children/content, and finally keyboard pan (50px, Shift 200px) / zoom (x1.2) / Ctrl+0 fit with announcements. Renders the backgrounds, content (with optional edge-handles layer when the editor has reconnect/editPath) and overlay slots the Root context exposes as ref setters.
export let Viewport = function ({
  ref: a,
  ...d
}) {
  var e, g, h;
  let i,
    j,
    k,
    l,
    m,
    {
      viewport: n,
      defaultViewport: o,
      onViewportChange: p,
      minZoom: q = 0.2,
      maxZoom: r = 2,
      panBounds: s,
      panOn: t,
      wheel: u = "auto",
      zoomLevels: v,
      insets: w,
      shortcuts: x,
      style: y,
      children: z,
      onPointerDown: A,
      onPointerMove: B,
      onPointerUp: C,
      onPointerCancel: D,
      onKeyDown: E,
      onKeyUp: F,
      onFocus: G,
      onBlur: I,
      onMouseDown: J,
      ...K
    } = d,
    L = useEngine("Diagram.Viewport"),
    M = useContext(EditorContext),
    N = M?.enabled === true,
    {
      viewport: O,
      store: P,
      culler: Q,
      selection: R,
      focus: S
    } = L,
    U = useRef(null),
    V = useRef(null),
    W = useMergedRefs(a, U),
    X = useMergedRefs(V, L.content.set);
  useDevCheck("Diagram.Viewport", K), useState(() => (O.init(n ?? ("object" == typeof o ? o : {
    x: 0,
    y: 0,
    zoom: 1
  })), null));
  let [Y] = useState(() => ({
      origin: {
        x: 0,
        y: 0
      },
      pan: null,
      touches: new Map(),
      pinching: false,
      space: false,
      spaceItem: null,
      press: null,
      box: null,
      drag: null,
      draw: null,
      wheelTimer: undefined,
      wheelReason: "wheel",
      pointerDown: false,
      uncaptured: new Map()
    })),
    [Z, $] = useState(false);
  e = L.shortcuts, g = () => ({
    messages: N && M ? M.messages(L.messages.current) : L.messages.current,
    mode: R.getMode(),
    selectionToolbar: null !== L.selectionToolbar.current,
    editor: N && M ? {
      ...M,
      moveContent: function (a) {
        for (let b of a.values()) for (let a of b) if (a.props.current.onPositionChange) return true;
        return false;
      }(L.contents)
    } : null,
    app: x
  }), useLayoutEffect(() => {
    e.source.current = g, e.refresh();
  }), useLayoutEffect(() => () => {
    e.source.current = null, e.refresh();
  }, [e]);
  let _ = useSubscription(S.subscribeAll, () => null === S.getTabStop()),
    [aa] = useState(createWheelInterpreter),
    ab = normalizeInsets(w),
    ac = 0 !== ab.top || 0 !== ab.right || 0 !== ab.bottom || 0 !== ab.left;
  i = useRef(n), j = useEffectEvent(() => {
    if (!n) return;
    let a = i.current;
    i.current = n, a && a.x === n.x && a.y === n.y && a.zoom === n.zoom || O.setExternal(n);
  }), useLayoutEffect(() => j(), [O, n?.x, n?.y, n?.zoom]), function (a, b, d, e) {
    let {
        minZoom: g,
        maxZoom: h,
        panBounds: i,
        zoomLevels: j,
        insets: k
      } = e,
      {
        top: l,
        right: m,
        bottom: n,
        left: o
      } = k;
    useLayoutEffect(() => {
      a.setInsets({
        top: l,
        right: m,
        bottom: n,
        left: o
      });
    }, [a, l, m, n, o]);
    let p = i ? JSON.stringify(i) : "",
      q = j ? JSON.stringify(j) : "";
    useLayoutEffect(() => {
      let c = null;
      if (i && "content" in i) {
        let a = numberOrDefault(i.padding, "finite", 0, "");
        c = () => {
          let c = b.getContentBounds();
          return c ? inflateRect(c, a, a) : null;
        };
      } else i && (c = () => i);
      a.setOptions({
        minZoom: g,
        maxZoom: h,
        panBounds: c
      });
    }, [a, b, g, h, p]), useLayoutEffect(() => {
      a.setOptions({
        cssTiming: () => {
          let a = d.current;
          if (!a) return {};
          let b = getComputedStyle(a);
          return {
            duration: b.getPropertyValue("--diagram-transition-duration"),
            easing: b.getPropertyValue("--diagram-transition-easing")
          };
        }
      });
    }, [a, d]), useLayoutEffect(() => {
      a.setOptions({
        zoomLevels: q ? JSON.parse(q) : null
      });
    }, [a, q]);
  }(O, P, U, {
    minZoom: q,
    maxZoom: r,
    panBounds: s,
    zoomLevels: v,
    insets: ab
  }), k = useEffectEvent(() => {
    Y.wheelTimer && O.settle(Y.wheelReason), Y.box?.drag.end(false), Y.box = null, ai(false), ag(null);
  }), useLayoutEffect(() => () => O.stop(), [O]), useLayoutEffect(() => () => k(), []), function (a, b) {
    let {
      viewport: d,
      culler: e
    } = a;
    useLayoutEffect(() => {
      let c = b.current;
      if (!c) return;
      a.viewportElement.current = c;
      let f = () => {
        let a = c.clientWidth,
          b = c.clientHeight;
        d.setSize({
          width: a,
          height: b
        }), e.setVisibleArea(d.getVisibleBounds());
      };
      f();
      let g = "u" < typeof ResizeObserver ? null : new ResizeObserver(f);
      return g?.observe(c), () => {
        g?.disconnect(), a.viewportElement.current === c && (a.viewportElement.current = null);
      };
    }, [a, d, e, b]);
  }(L, U), l = useEffectEvent((a, b) => p?.(a, {
    reason: b
  })), useLayoutEffect(() => {
    let a,
      b = U.current,
      c = V.current;
    if (!b || !c) return;
    let d = 0 / 0,
      e = 0 / 0,
      f = () => {
        clearTimeout(a), e = d;
        let c = String(d);
        b.style.getPropertyValue("--diagram-zoom") !== c && b.style.setProperty("--diagram-zoom", c);
      },
      g = b => {
        c.style.transform = viewportTransformCss(b);
        let g = b.zoom !== d;
        if (c.style.willChange = g ? "" : "transform", d = b.zoom, g) {
          let b = Math.abs(Math.log(d / e)) < Math.log(1.05);
          clearTimeout(a), b ? a = setTimeout(f, 100) : f();
        }
        Q.setVisibleArea(O.getVisibleBounds()), Y.drag?.last && Y.drag.press.move(Y.drag.last, true);
      };
    g(O.get());
    let h = O.subscribe(g),
      i = a => {
        null === a ? delete b.dataset.zoomLevel : b.dataset.zoomLevel = a;
      };
    i(O.getLevel());
    let j = O.subscribeLevel(i),
      k = O.subscribeSettled((a, b) => {
        c.style.willChange = "", f(), b.external || l(a, b.reason);
      });
    return () => {
      clearTimeout(a), h(), j(), k();
    };
  }, [O, Y, Q, U, V]), h = "fit" === o && !n, m = useEffectEvent(() => {
    if (!h) return;
    let a = () => O.fit(P.getContentBounds(), {
      transition: null
    });
    if (P.flush(), P.getContentBounds()) return void a();
    let b = false,
      c = O.subscribeSettled(() => {
        b = true;
      }),
      d = P.subscribe(() => {
        !b && P.getContentBounds() && (d(), a());
      });
    return () => {
      c(), d();
    };
  }), useLayoutEffect(() => m(), []), function (a, b, d, e, f) {
    let {
        viewport: g,
        interaction: h
      } = a,
      i = useEffectEvent(() => f);
    useLayoutEffect(() => {
      let a = b.current;
      if (!a) return;
      let c = b => {
        let c = b.target;
        if (c.closest?.("[data-diagram-overlay]") && !c.closest("[data-diagram-draw-layer]")) return;
        if (b.preventDefault(), undefined === d.wheelTimer) {
          let b = a.getBoundingClientRect();
          d.origin = {
            x: b.left,
            y: b.top
          }, h.set("wheel", true);
        }
        let f = e.interpret(b, i(), b.timeStamp);
        if ("zoom" === f.kind) {
          let a = {
            x: b.clientX - d.origin.x,
            y: b.clientY - d.origin.y
          };
          g.zoomBy(f.factor, a, f.gesture), d.wheelReason = f.gesture;
        } else g.panBy(f.dx, f.dy, "wheel"), d.wheelReason = "wheel";
        clearTimeout(d.wheelTimer), d.wheelTimer = setTimeout(() => {
          d.wheelTimer = undefined, g.settle(d.wheelReason), h.set("wheel", false);
        }, 150);
      };
      return a.addEventListener("wheel", c, {
        passive: false
      }), () => {
        a.removeEventListener("wheel", c), clearTimeout(d.wheelTimer), d.wheelTimer = undefined, h.set("wheel", false);
      };
    }, [g, h, b, d, e]);
  }(L, U, Y, aa, u);
  let ad = a => ({
    x: a.x - Y.origin.x,
    y: a.y - Y.origin.y
  });
  function ae(a) {
    let b = a.currentTarget.getBoundingClientRect();
    Y.origin = {
      x: b.left,
      y: b.top
    }, Y.uncaptured.set(a.pointerId, {
      x: a.clientX,
      y: a.clientY
    });
  }
  function af(a) {
    let b = L.selectionBox.current;
    if (!b || !Y.press || null !== Y.press.item) return false;
    let c = a.currentTarget.getBoundingClientRect(),
      d = {
        x: a.clientX - c.left,
        y: a.clientY - c.top
      },
      e = b.claim(a.nativeEvent, d);
    return !!e && (ae(a), Y.box = {
      pointerId: a.pointerId,
      drag: e
    }, true);
  }
  function ag(a) {
    let b = Y.draw;
    Y.draw = null, b?.press.end(a);
  }
  function ah(a) {
    let b = Y.box;
    Y.box = null, b?.drag.end(a);
  }
  function ai(a, b) {
    let c = Y.drag;
    Y.drag = null, c?.press.end(a, b);
  }
  function aj(a) {
    Y.pointerDown = false, Y.uncaptured.delete(a.pointerId);
    let b = Y.press;
    if (b?.pointerId === a.pointerId) {
      Y.press = null;
      let c = Y.drag?.pointerId === a.pointerId && Y.drag.press.ownsClick;
      "pointerup" !== a.type || Y.pinching || c || (b.label && null !== b.item && L.focusItem(b.item, {
        reveal: false,
        reason: "pointer"
      }), function (a, b) {
        let c = R.getMode();
        if ("none" === c) return;
        if (null === a) {
          b || R.request([], "pointer");
          return;
        }
        let d = R.isSelectable(a) ? a : selectableAncestorOf(L, a);
        undefined !== d && R.request(selectionAfterClick(R.get(), d, b, c), "pointer");
      }(b.item, b.toggle));
    }
    if (!function (a) {
      let b = "pointerup" === a.type;
      if (Y.draw?.pointerId === a.pointerId) ag(b ? a.nativeEvent : null);else if (Y.drag?.pointerId === a.pointerId) ai(b, a.nativeEvent);else {
        if (Y.box?.pointerId !== a.pointerId) return false;
        ah(b);
      }
      return Y.touches.delete(a.pointerId), true;
    }(a)) {
      if (Y.touches.delete(a.pointerId), Y.pinching && Y.touches.size < 2) {
        Y.pinching = false, Y.pan = null, O.settle("pinch"), L.interaction.set("pinch", false);
        return;
      }
      Y.pan?.pointerId === a.pointerId && (Y.pan = null, U.current && delete U.current.dataset.panning, O.settle("drag"), L.interaction.set("pan", false));
    }
  }
  let ak = O.get();
  return <Fragment><div ref={W} role={N ? "application" : "group"} aria-roledescription="diagram" aria-description={N ? L.messages.current.helpHint : `${L.messages.current.readOnly} ${L.messages.current.helpHint}`} data-readonly={N ? undefined : ""} tabIndex={_ ? 0 : -1} data-diagram-viewport="" data-zoom-level={O.getLevel() ?? undefined} data-insets={ac ? "" : undefined} {...K} style={{
      position: "relative",
      overflow: "hidden",
      touchAction: "none",
      ...y,
      "--diagram-zoom": ak.zoom
    }} onPointerDown={chainHandler(A, function (a) {
      var b, c, d;
      if (Y.pointerDown = true, Y.spaceItem = null, function (a) {
        let b = L.draw.current;
        if (Y.draw?.press.done && (Y.draw = null), !b || Y.draw || Y.touches.size > 0) return false;
        let c = b.claim(a.nativeEvent, a.currentTarget);
        if (!c) return false;
        Y.press = null;
        let d = a.currentTarget.getBoundingClientRect();
        return Y.origin = {
          x: d.left,
          y: d.top
        }, "touch" === a.pointerType && Y.touches.set(a.pointerId, {
          x: a.clientX,
          y: a.clientY
        }), Y.draw = {
          pointerId: a.pointerId,
          press: c
        }, true;
      }(a)) return;
      let e = a.target.closest?.(ITEM_SELECTOR),
        f = pressKeepingControlAt(a.target, a.currentTarget);
      if (Y.press = 0 !== a.button || Y.space || 0 !== Y.touches.size ? null : (b = !f, {
        pointerId: a.pointerId,
        start: {
          x: a.clientX,
          y: a.clientY
        },
        item: itemIdAt(a.target, a.currentTarget),
        toggle: a.shiftKey || a.metaKey || a.ctrlKey,
        label: b && !!a.target.closest?.("[data-diagram-edge-content], [data-diagram-edge-handle], [data-diagram-path-handles]")
      }), f) return;
      let g = L.pathEdit.current?.claim(a.nativeEvent, a.currentTarget) ?? L.contentMove.current?.claim(a.nativeEvent, a.currentTarget) ?? L.connect.current?.claim(a.nativeEvent, a.currentTarget) ?? L.edgeMove.current?.claim(a.nativeEvent, a.currentTarget) ?? L.nodeResize.current?.claim(a.nativeEvent, a.currentTarget) ?? L.nodeDrag.current?.claim(a.nativeEvent, a.currentTarget) ?? null;
      g && Y.press ? (ae(a), Y.drag = {
        pointerId: a.pointerId,
        press: g
      }) : g?.end(false);
      let h = t ?? ["empty", "edge", "middle", "space"],
        i = !e?.hasAttribute("data-diagram-node") && h.includes(e ? "edge" : "empty");
      "touch" === a.pointerType ? (c = a, d = i, Y.touches.set(c.pointerId, {
        x: c.clientX,
        y: c.clientY
      }), 2 === Y.touches.size ? (ae(c), ah(false), ai(false, c.nativeEvent), ag(null), Y.pan && (Y.pan = null, U.current && delete U.current.dataset.panning, L.interaction.set("pan", false)), Y.pinching = true) : 1 === Y.touches.size && !af(c) && d && (ae(c), Y.pan = {
        pointerId: c.pointerId,
        last: {
          x: c.clientX,
          y: c.clientY
        }
      })) : Y.drag || af(a) || (0 === a.button && h.includes("space") && Y.space || 0 === a.button && i || 1 === a.button && h.includes("middle")) && (1 === a.button && a.preventDefault(), ae(a), Y.pan = {
        pointerId: a.pointerId,
        last: {
          x: a.clientX,
          y: a.clientY
        }
      }, U.current && (U.current.dataset.panning = ""));
    })} onMouseDown={chainHandler(J, function (a) {
      if (0 !== a.button || pressKeepingControlAt(a.target, a.currentTarget)) return;
      let b = itemOrPortIdAt(a.target, a.currentTarget),
        c = null === b ? undefined : selectableAncestorOf(L, b);
      undefined !== c && (a.preventDefault(), L.focusItem(c, {
        reveal: false,
        reason: "pointer"
      }));
    })} onPointerMove={chainHandler(B, function (a) {
      let b = Y.uncaptured.get(a.pointerId);
      if (!(!b || 3 >= Math.hypot(a.clientX - b.x, a.clientY - b.y))) {
        Y.uncaptured.delete(a.pointerId);
        try {
          a.currentTarget.setPointerCapture?.(a.pointerId);
        } catch {}
      }
      let c = Y.press;
      if (c?.pointerId === a.pointerId && Math.hypot(a.clientX - c.start.x, a.clientY - c.start.y) > 3 && (Y.press = null), Y.draw?.pointerId === a.pointerId) return void Y.draw.press.move(a.nativeEvent);
      if (Y.drag?.pointerId === a.pointerId) {
        Y.drag.last = a.nativeEvent, Y.drag.press.move(a.nativeEvent);
        return;
      }
      if (Y.box?.pointerId === a.pointerId) return void Y.box.drag.move(ad({
        x: a.clientX,
        y: a.clientY
      }));
      if (Y.pinching && Y.touches.has(a.pointerId)) {
        let b = [...Y.touches.keys()],
          c = b.map(a => Y.touches.get(a));
        Y.touches.set(a.pointerId, {
          x: a.clientX,
          y: a.clientY
        });
        let d = b.map(a => Y.touches.get(a)),
          [e, f] = c,
          [g, h] = d;
        e && f && g && h && (L.interaction.set("pinch", true), O.pinch([ad(e), ad(f)], [ad(g), ad(h)]));
        return;
      }
      Y.touches.has(a.pointerId) && Y.touches.set(a.pointerId, {
        x: a.clientX,
        y: a.clientY
      });
      let d = Y.pan;
      d && d.pointerId === a.pointerId && ((a.clientX !== d.last.x || a.clientY !== d.last.y) && L.interaction.set("pan", true), O.panBy(a.clientX - d.last.x, a.clientY - d.last.y, "drag"), d.last = {
        x: a.clientX,
        y: a.clientY
      });
    })} onPointerUp={chainHandler(C, aj)} onPointerCancel={chainHandler(D, aj)} onKeyDown={chainHandler(E, function (a) {
      if ("?" === a.key && !a.ctrlKey && !a.metaKey && !a.altKey && isItemOrContainer(a.target, a.currentTarget)) {
        a.preventDefault(), $(true);
        return;
      }
      if ("F10" === a.key && a.altKey && !a.ctrlKey && !a.metaKey) {
        L.selectionToolbar.current?.enter(a.target) && a.preventDefault();
        return;
      }
      if (L.edgeMove.current?.key(a.nativeEvent, a.currentTarget) || L.pathEdit.current?.key(a.nativeEvent, a.currentTarget) || L.contentMove.current?.key(a.nativeEvent, a.currentTarget) || L.connect.current?.key(a.nativeEvent, a.currentTarget) || L.nodeResize.current?.key(a.nativeEvent, a.currentTarget) || L.nodeDrag.current?.key(a.nativeEvent, a.currentTarget) || L.edgeMove.current?.nudge?.(a.nativeEvent, a.currentTarget) || L.nodeDrag.current?.nudge?.(a.nativeEvent, a.currentTarget) || L.deleteKey.current?.(a.nativeEvent, a.currentTarget) || L.nodeDrag.current?.tab?.(a.nativeEvent, a.currentTarget) || function (a) {
        if ("Tab" !== a.key || a.ctrlKey || a.metaKey || a.altKey) return false;
        let b = a.currentTarget;
        if (a.target !== b && !(N && isItemOrContainer(a.target, b))) return false;
        let c = function (a, b, c) {
          let d = null;
          for (let e of document.querySelectorAll(CONTROL_SELECTOR)) {
            if (c(e) || !isFocusableElement(e) || e.closest("[inert]") || e.checkVisibility?.({
              visibilityProperty: true
            }) === false) continue;
            let f = a.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING;
            if (!b && f) return e;
            b && !f && (d = e);
          }
          return d;
        }(b, a.shiftKey, L.contains);
        if (c?.focus(), !c || document.activeElement !== c) {
          var d;
          let c, e, f;
          return d = a.shiftKey, c = document.activeElement, (e = document.createElement("span")).tabIndex = -1, f = () => e.remove(), e.addEventListener("blur", f, {
            once: true
          }), d ? b.before(e) : b.after(e), e.focus({
            preventScroll: true
          }), nextFrame(() => {
            document.activeElement === e && document.hasFocus() && c?.isConnected && c.focus({
              preventScroll: true
            }), f();
          }), false;
        }
        return a.preventDefault(), true;
      }(a) || function (a) {
        let b;
        if ("Escape" !== a.key || a.target === a.currentTarget) return false;
        let c = itemOrPortIdAt(a.target, a.currentTarget);
        if (null === c) return false;
        let d = true;
        if (isItemOrContainer(a.target, a.currentTarget)) {
          if (P.getEdge(c)) b = S.originOf(c), d = null;else {
            let a = P.getPort(c);
            b = a?.node ?? P.getNode(c)?.parentId, d = !!a;
          }
        } else b = c;
        return undefined === b ? ("none" === R.getMode() || !(R.get().length > 0)) && (a.preventDefault(), a.currentTarget.focus({
          preventScroll: true
        }), true) : (a.preventDefault(), null !== d && selectByKeyboard(L, b, false, d), L.focusItem(b, {
          reason: "keyboard"
        }), true);
      }(a) || function (a) {
        if (!isItemOrContainer(a.target, a.currentTarget)) return false;
        let b = R.getMode(),
          c = a.target === a.currentTarget ? null : itemOrPortIdAt(a.target, a.currentTarget);
        if (" " === a.key && null !== c) return a.preventDefault(), Y.space = true, a.repeat || (Y.spaceItem = c), true;
        if (("a" === a.key || "A" === a.key) && (a.ctrlKey || a.metaKey) && !a.altKey) {
          var d, e, f;
          return a.preventDefault(), P.flush(), R.request((d = R.get(), e = P.itemIds(), f = R.isSelectable, "multiple" !== b ? d : uniqueIds([...d, ...e.filter(f)])), "keyboard"), true;
        }
        return "Escape" === a.key && "none" !== b && R.get().length > 0 && (R.request([], "keyboard"), true);
      }(a) || function (a) {
        if (a.altKey || !isItemOrContainer(a.target, a.currentTarget) || L.interaction.editing()) return false;
        let {
            messages: b
          } = L,
          c = ARROW_KEY_DIRECTIONS[a.key],
          d = a.key.toLowerCase(),
          e = undefined !== c || "e" === d || "]" === d || "[" === d || "enter" === d,
          f = a.ctrlKey || a.metaKey;
        if (!e || undefined === c && f) return false;
        let g = undefined !== c;
        if (P.flush(), a.target === a.currentTarget) {
          let b = S.getTabStop();
          return !!("enter" === d || undefined !== c && f) && null !== b && (a.preventDefault(), g && selectByKeyboard(L, b, a.shiftKey), L.focusItem(b, {
            reason: "keyboard"
          }), true);
        }
        let h = itemOrPortIdAt(a.target, a.currentTarget);
        if (null === h) return false;
        let i = P.getEdge(h),
          j = i ? S.originOf(h) ?? (freeEdgeMidpoint(P, h) && h) : h;
        if (undefined === j) return false;
        if (undefined !== c) {
          a.preventDefault();
          let d = function (a, b, c, d) {
            let e,
              f,
              g = navigationRectOf(a, b);
            if (!g) return null;
            let h = d && !d(b) ? d : undefined,
              i = [];
            for (let c of undefined !== (f = (e = a.getPort(b)) ? e.node : a.getNode(b)?.parentId) ? [...a.portsOf(f), ...a.childrenOf(f)] : a.itemIds().filter(b => {
              let c = a.getNode(b);
              return c ? undefined === c.parentId : undefined !== freeEdgeMidpoint(a, b);
            })) {
              if (c === b || h?.(c)) continue;
              let d = navigationRectOf(a, c);
              d && i.push({
                id: c,
                rect: d
              });
            }
            return nearestInDirection(g, i, c);
          }(P, j, c, isSelectableOrInSelectable(L));
          return null === d ? L.announce("navigation", b.current.noNodeInDirection(c)) : (g && selectByKeyboard(L, d, a.shiftKey), L.focusItem(d, {
            reason: "keyboard"
          })), true;
        }
        if ("e" === d) {
          a.preventDefault();
          let b = function (a, b, c, d) {
            let e = navigationCentreOf(a, b);
            if (!e) return null;
            let f = [];
            for (let {
              id: c,
              other: d
            } of connectionsOf(a, b)) {
              let b = navigationCentreOf(a, d);
              b && f.push({
                id: c,
                point: b
              });
            }
            let g = f.map(a => ({
              id: a.id,
              angle: function (a, b) {
                let c = b.x - a.x,
                  d = b.y - a.y;
                if (0 === c && 0 === d) return -1;
                let e = Math.atan2(c, -d);
                return e < 0 ? e + 2 * Math.PI : e;
              }(e, a.point)
            })).sort((a, b) => a.angle - b.angle || compareIds(a.id, b.id)).map(a => a.id);
            if (0 === g.length) return null;
            let h = null === c ? -1 : g.indexOf(c);
            return -1 === h ? (d ? g.at(-1) : g[0]) ?? null : g[(h + (d ? -1 : 1) + g.length) % g.length] ?? null;
          }(P, j, i ? h : null, a.shiftKey);
          return null !== b && L.focusItem(b, {
            from: j,
            reason: "keyboard"
          }), true;
        }
        if ("]" === d || "[" === d) {
          a.preventDefault();
          let c = "]" === d ? "outgoing" : "incoming",
            e = i ? "outgoing" === c ? i.toPort ?? i.to : i.fromPort ?? i.from : function (a, b, c) {
              for (let d of connectionsOf(a, b)) if ((!d.outgoing || !d.incoming) && "string" == typeof d.other && ("outgoing" === c ? d.outgoing : d.incoming)) return d.other;
              return null;
            }(P, j, c);
          return null !== e && (P.getNode(e) || P.getPort(e)) ? L.focusItem(e, {
            reason: "keyboard"
          }) : L.announce("navigation", b.current.noConnection(c)), true;
        }
        if (i) {
          let b = function (a, b) {
            for (let c of a.querySelectorAll("[data-diagram-edge-content]")) if (c.getAttribute("data-diagram-edge-content") === b) {
              for (let a of c.querySelectorAll(CONTROL_SELECTOR)) if (isFocusableElement(a)) return a;
            }
            return null;
          }(a.currentTarget, h);
          return !!b && (a.preventDefault(), b.focus(), true);
        }
        if (P.getPort(h)) return false;
        let k = function (a, b) {
          let c = [];
          for (let d of a.portsOf(b)) {
            let b = portAbsolutePoint(a, d);
            b && c.push({
              id: d,
              point: b
            });
          }
          if (c.length > 0) return topLeftmostId(c);
          let d = [];
          for (let c of a.childrenOf(b)) {
            let b = a.getAbsolutePosition(c);
            b && d.push({
              id: c,
              point: b
            });
          }
          return topLeftmostId(d);
        }(P, h);
        if (null !== k) return a.preventDefault(), selectByKeyboard(L, k, false), L.focusItem(k, {
          reason: "keyboard"
        }), true;
        let l = function (a) {
          for (let b of a.querySelectorAll(CONTROL_SELECTOR)) if (!(b.closest("[data-diagram-node]") !== a || b.closest("[data-diagram-port]")) && isFocusableElement(b)) return b;
          return null;
        }(a.target);
        return !!l && (a.preventDefault(), l.focus(), true);
      }(a)) return;
      if (" " === a.key) {
        Y.space = true, a.target === a.currentTarget && a.preventDefault();
        return;
      }
      let b = function (a) {
        if (a.altKey) return null;
        if (!(a.ctrlKey || a.metaKey)) {
          let b = ARROW_KEY_DIRECTIONS[a.key];
          if (!b) return null;
          let c = a.shiftKey ? 200 : 50;
          return {
            kind: "pan",
            dx: 0 - DIRECTION_VECTORS[b].x * c,
            dy: 0 - DIRECTION_VECTORS[b].y * c
          };
        }
        switch (a.key) {
          case "=":
          case "+":
            return {
              kind: "zoom",
              factor: 1.2
            };
          case "-":
          case "_":
            return {
              kind: "zoom",
              factor: 1 / 1.2
            };
          case "0":
            return {
              kind: "fit"
            };
          default:
            return null;
        }
      }(a);
      if (!b || "pan" === b.kind && a.target !== a.currentTarget) return;
      a.preventDefault();
      let {
        messages: c
      } = L;
      if ("pan" === b.kind) {
        O.panBy(b.dx, b.dy, "keyboard"), O.settle("keyboard");
        let d = ARROW_KEY_DIRECTIONS[a.key];
        d && L.announce("viewport", c.current.panned(d));
        return;
      }
      "zoom" === b.kind ? O.zoomTo(O.getTarget().zoom * b.factor, {
        reason: "keyboard"
      }) : (P.flush(), O.fit(P.getContentBounds(), {
        reason: "keyboard"
      }));
      let d = Math.round(100 * O.getTarget().zoom);
      L.announce("viewport", c.current.zoomed(d));
    })} onKeyUp={chainHandler(F, function (a) {
      if (" " !== a.key) return;
      Y.space = false;
      let b = Y.spaceItem;
      Y.spaceItem = null, null !== b && S.getFocused() === b && !P.getPort(b) && R.isSelectable(b) && R.request(toggleInSelection(R.get(), b, R.getMode()), "keyboard");
    })} onFocus={chainHandler(G, function (a) {
      let b = a.currentTarget;
      0 !== b.scrollLeft && (b.scrollLeft = 0), 0 !== b.scrollTop && (b.scrollTop = 0);
      let c = a.target === b ? null : itemOrPortIdAt(a.target, b),
        d = c !== S.getFocused();
      S.setFocused(c, {
        content: !isItemOrContainer(a.target, b),
        viewport: a.target === b
      }), null === c || !d || Y.pointerDown || L.landing.current || L.reveal(c);
    })} onBlur={chainHandler(I, function (a) {
      if (Y.space = false, Y.spaceItem = null, L.nodeDrag.current?.blur(a.target, a.relatedTarget), L.nodeResize.current?.blur(a.target, a.relatedTarget), L.connect.current?.blur(a.target, a.relatedTarget), L.pathEdit.current?.blur(a.target, a.relatedTarget), L.contentMove.current?.blur(a.target, a.relatedTarget), L.edgeMove.current?.blur(a.target, a.relatedTarget), L.contains(a.relatedTarget)) {
        a.target === a.currentTarget && S.setFocused(null);
        return;
      }
      S.setFocused(null);
    })}><div ref={L.background.set} aria-hidden="true" data-diagram-backgrounds="" style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none"
      }} /><div ref={X} data-diagram-content="" style={{
        position: "absolute",
        left: 0,
        top: 0,
        transformOrigin: "0 0",
        transform: viewportTransformCss(ak)
      }}><InsideViewportContext.Provider value>{z}</InsideViewportContext.Provider>{N && (M?.reconnect || M?.editPath) ? <div ref={L.edgeHandles.set} data-diagram-edge-handles="" style={{
          position: "absolute",
          left: 0,
          top: 0,
          zIndex: 0x7fffffff
        }} /> : null}</div><div ref={L.overlay.set} data-diagram-overlay="" style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none"
      }} /></div>{Z ? <ShortcutHelpDialog messages={L.messages.current} store={L.shortcuts} onClose={() => $(false)} /> : null}</Fragment>;
};
Viewport.displayName = "Diagram.Viewport";

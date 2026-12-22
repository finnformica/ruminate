// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
import { createContext, useContext, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import { InsideViewportContext, useEngine } from "../engine/contexts"
import { chainHandler, useMergedRefs } from "../engine/react-utils"
import { wheelDeltaToPixels, wheelZoomFactor } from "../engine/wheel-interpreter"
import { unionOfRects } from "../motion/geometry"
import { defaultAnimationEnv, runTransition } from "../motion/transitions"
import { SHAPE_OUTLINES } from "../shapes/shape-primitives"
import { numberOrDefault } from "../util/number-guards"

// Rounds to 2 decimals for SVG path data.
let roundToHundredth = a => Math.round(100 * a) / 100;
// SVG path data for a node shape in its bounds: ellipse, diamond, custom (64 outline points), registry shapes, roundedRect/pill/rect.
function minimapShapePath(a, b) {
  let {
    x: c,
    y: d,
    width: e,
    height: f
  } = b;
  if ("ellipse" === a.kind) {
    let a = e / 2,
      b = f / 2;
    return `M${roundToHundredth(c)} ${roundToHundredth(d + b)}a${roundToHundredth(a)} ${roundToHundredth(b)} 0 1 0 ${roundToHundredth(e)} 0a${roundToHundredth(a)} ${roundToHundredth(b)} 0 1 0 ${roundToHundredth(-e)} 0Z`;
  }
  if ("diamond" === a.kind) return `M${roundToHundredth(c + e / 2)} ${roundToHundredth(d)}L${roundToHundredth(c + e)} ${roundToHundredth(d + f / 2)}L${roundToHundredth(c + e / 2)} ${roundToHundredth(d + f)}L${roundToHundredth(c)} ${roundToHundredth(d + f / 2)}Z`;
  if ("custom" === a.kind) {
    let c = Array.from({
      length: 64
    }, (c, d) => {
      let e = a.shape.pointAt(b, d / 64);
      return `${roundToHundredth(e.x)} ${roundToHundredth(e.y)}`;
    });
    return `M${c.join("L")}Z`;
  }
  if (a.kind in SHAPE_OUTLINES) {
    let b = (a, b) => roundToHundredth(b % 2 ? d + a * f / 100 : c + a * e / 100),
      g = SHAPE_OUTLINES[a.kind].map((a, c) => (2 === a.length ? c ? "L" : "M" : "C") + a.map(b).join(" "));
    return `${g.join("")}Z`;
  }
  let g = 0;
  if ("roundedRect" === a.kind ? g = Math.min(a.radius, e / 2, f / 2) : "pill" === a.kind && (g = Math.min(e, f) / 2), g <= 0) return `M${roundToHundredth(c)} ${roundToHundredth(d)}h${roundToHundredth(e)}v${roundToHundredth(f)}h${roundToHundredth(-e)}Z`;
  let h = roundToHundredth(g),
    i = (a, b) => `a${h} ${h} 0 0 1 ${roundToHundredth(a)} ${roundToHundredth(b)}`;
  return `M${roundToHundredth(c + g)} ${roundToHundredth(d)}h${roundToHundredth(e - 2 * g)}${i(g, g)}v${roundToHundredth(f - 2 * g)}${i(-g, g)}h${roundToHundredth(-(e - 2 * g))}${i(-g, -g)}v${roundToHundredth(-(f - 2 * g))}${i(g, -g)}Z`;
}
// MinimapNodeInfo for a node id: bounds from edges.nodeGeometry, shape, selected, focused; null when unknown.
function minimapNodeInfoOf(a, b) {
  let c = a.store.getNode(b),
    d = a.edges.nodeGeometry(b);
  return c && d ? {
    id: b,
    bounds: d.bounds,
    shape: c.shape,
    selected: a.selection.isSelected(b),
    focused: a.focus.getFocused() === b
  } : null;
}
// The [from, to] centre points of a resolved edge (free ends use the path's fromPoint/toPoint); null otherwise.
function minimapEdgeEndpoints(a, b, c) {
  let d = a.getEdge(c);
  if (!d || !a.isEdgeResolved(c)) return null;
  let e = (a, c) => {
      let d;
      if (null === a) return c ? {
        x: c.x,
        y: c.y
      } : null;
      let e = b.nodeGeometry(a);
      return e ? {
        x: (d = e.bounds).x + d.width / 2,
        y: d.y + d.height / 2
      } : null;
    },
    f = e(d.from, d.path.fromPoint),
    g = e(d.to, d.path.toPoint);
  return f && g ? [f, g] : null;
}
// Runs the callback once and on every minimap frame update (via useEffectEvent + minimap.listen).
function useMinimapFrameListener(a, b) {
  let d = useEffectEvent(b);
  useLayoutEffect(() => (d(), a.listen(d)), [a]);
}
// Tween (200ms easeOut) that eases the minimap's viewBox to a new framing.
let MINIMAP_FRAME_TRANSITION = {
    kind: "tween",
    duration: 200,
    ease: "easeOut"
  },
  MinimapContext = createContext(null);
// Reads the minimap context (throws "must be rendered inside Diagram.Minimap.Root") and the diagram context for a named part.
function useMinimapPart(a) {
  let b = useContext(MinimapContext);
  if (!b) throw Error(`[diagram-ui] Diagram.Minimap.${a} must be rendered inside Diagram.Minimap.Root.`);
  return {
    minimap: b,
    context: useEngine(`Diagram.Minimap.${a}`)
  };
}
// useSyncExternalStore on the store's version so a minimap part re-renders on every store change.
function useStoreVersion(a) {
  let {
    store: b
  } = a;
  return useSyncExternalStore(a => b.subscribe(() => a()), b.getVersion, b.getVersion);
}
// Diagram.Minimap.Root: aria-hidden <svg> whose viewBox frames content plus visible area with padding (eased on content change); click centres (panTo with transition), dragging the indicator pans, wheel zooms, all with reason "minimap".
export let MinimapRoot = function ({
  ref: a,
  ...d
}) {
  let e,
    {
      children: g,
      interactive: h = true,
      transition: i,
      padding: j,
      onPointerDown: k,
      onPointerMove: l,
      onPointerUp: m,
      onPointerCancel: n,
      style: o,
      ...p
    } = d,
    q = useEngine("Diagram.Minimap.Root");
  if (useContext(InsideViewportContext)) throw Error("[diagram-ui] Diagram.Minimap.Root must be rendered outside Diagram.Viewport, inside Diagram.Root.");
  let {
      store: r,
      viewport: s
    } = q,
    t = numberOrDefault(j, "finite", 0.1, ""),
    u = useRef(null),
    v = useMergedRefs(a, u),
    [w] = useState(() => {
      let a = new Set(),
        b = null,
        c = () => function (a, b, c) {
          let d = unionOfRects([a, b].filter(a => null !== a));
          if (!d) return null;
          let e = a ?? d,
            f = Math.max(e.width, e.height) * Math.max(0, c);
          return {
            x: d.x - f,
            y: d.y - f,
            width: d.width + 2 * f,
            height: d.height + 2 * f
          };
        }(r.getContentBounds(), e.visible, e.padding),
        d = () => {
          let d = c();
          if (b && d) {
            let {
              from: a,
              progress: c
            } = b;
            e.frame = {
              x: a.x + (d.x - a.x) * c,
              y: a.y + (d.y - a.y) * c,
              width: a.width + (d.width - a.width) * c,
              height: a.height + (d.height - a.height) * c
            };
          } else e.frame = d;
          let f = e.frame;
          for (let b of (u.current && f && u.current.setAttribute("viewBox", `${f.x} ${f.y} ${f.width} ${f.height}`), a)) b();
        },
        e = {
          frame: null,
          visible: null,
          padding: t,
          frozen: false,
          listen: b => (a.add(b), () => a.delete(b)),
          update(f) {
            if (e.visible = s.getVisibleBounds(), e.frozen) {
              for (let b of a) b();
              return;
            }
            let g = e.frame,
              h = c();
            if (f && g && h && (g.x !== h.x || g.y !== h.y || g.width !== h.width || g.height !== h.height)) {
              b?.running?.stop();
              let a = {
                from: g,
                progress: 0,
                running: null
              };
              b = a, a.running = runTransition(MINIMAP_FRAME_TRANSITION, 0, 1, b => {
                a.progress = b, d();
              }, () => {
                b === a && (b = null), d();
              }, defaultAnimationEnv), a.running || (b = null);
            }
            d();
          },
          stop() {
            b?.running?.stop(), b = null;
          }
        };
      return e;
    });
  useLayoutEffect(() => {
    w.padding = t, w.update(false);
    let a = s.subscribe(() => w.update(false)),
      b = r.subscribe(() => w.update(true));
    return () => {
      a(), b(), w.stop();
    };
  }, [w, r, s, t]);
  let x = useRef(null);
  e = useRef(undefined), useLayoutEffect(() => {
    let a = u.current;
    if (!a || !h) return;
    let b = a => {
      a.preventDefault();
      let b = s.getSize(),
        c = b && {
          x: b.width / 2,
          y: b.height / 2
        },
        d = wheelZoomFactor(wheelDeltaToPixels(a.deltaY, a.deltaMode));
      s.zoomBy(d, c, "minimap"), clearTimeout(e.current), e.current = setTimeout(() => s.settle("minimap"), 150);
    };
    return a.addEventListener("wheel", b, {
      passive: false
    }), () => {
      a.removeEventListener("wheel", b), clearTimeout(e.current);
    };
  }, [u, h, s]);
  let y = (a, b) => {
    var c, d;
    let e, f, g;
    return w.frame ? (c = {
      x: a.clientX,
      y: a.clientY
    }, d = w.frame, e = Math.min(b.width / d.width, b.height / d.height), f = (b.width - d.width * e) / 2, g = (b.height - d.height * e) / 2, {
      x: d.x + (c.x - b.left - f) / e,
      y: d.y + (c.y - b.top - g) / e
    }) : null;
  };
  function z(a) {
    let b = x.current;
    if (!b || b.pointerId !== a.pointerId) return;
    if (x.current = null, b.last) {
      w.frozen = false, delete a.currentTarget.dataset.dragging, s.settle("minimap"), w.update(false);
      return;
    }
    if ("pointerup" !== a.type || b.moved) return;
    let c = y(a, b.box);
    c && s.panTo(c, {
      reason: "minimap",
      transition: i ?? null,
      whole: true
    });
  }
  return <MinimapContext.Provider value={w}><svg ref={v} aria-hidden="true" data-diagram-minimap="" data-interactive={h ? "" : undefined} {...p} style={h ? {
      touchAction: "none",
      ...o
    } : o} onPointerDown={chainHandler(k, function (a) {
      var b;
      if (!h || 0 !== a.button || !w.frame) return;
      let c = a.currentTarget.getBoundingClientRect(),
        d = y(a, c),
        e = !!d && !!w.visible && (b = w.visible, d.x >= b.x && d.x <= b.x + b.width && d.y >= b.y && d.y <= b.y + b.height);
      if (x.current = {
        pointerId: a.pointerId,
        start: {
          x: a.clientX,
          y: a.clientY
        },
        box: c,
        last: e ? d : null,
        moved: false
      }, e) {
        w.frozen = true, a.currentTarget.dataset.dragging = "";
        try {
          a.currentTarget.setPointerCapture?.(a.pointerId);
        } catch {}
      }
    })} onPointerMove={chainHandler(l, function (a) {
      let b = x.current;
      if (!b || b.pointerId !== a.pointerId || (Math.hypot(a.clientX - b.start.x, a.clientY - b.start.y) > 3 && (b.moved = true), !b.last)) return;
      let c = y(a, b.box);
      if (!c) return;
      let d = s.get();
      s.update({
        x: d.x - (c.x - b.last.x) * d.zoom,
        y: d.y - (c.y - b.last.y) * d.zoom,
        zoom: d.zoom
      }, "minimap"), b.last = c;
    })} onPointerUp={chainHandler(m, z)} onPointerCancel={chainHandler(n, z)}>{g}</svg></MinimapContext.Provider>;
};
MinimapRoot.displayName = "Diagram.Minimap.Root";
// Diagram.Minimap.Nodes: a <path> per node (or a <g> around the children render-prop), with data-id/data-selected/data-focused/data-group, updated through direct DOM writes on motion, selection and focus changes.
export let MinimapNodes = function ({
  children: a,
  ...d
}) {
  let {
    context: e
  } = useMinimapPart("Nodes");
  useStoreVersion(e);
  let {
      store: f
    } = e,
    g = useRef(new Map()),
    h = undefined !== a,
    [, i] = useState(0);
  !function (a, b, d, e) {
    let {
      store: f,
      motion: g,
      selection: h,
      focus: i
    } = a;
    useLayoutEffect(() => {
      let c = c => {
          let e = b.current.get(c),
            g = e ? minimapNodeInfoOf(a, c) : null;
          if (e && g) if (d) {
            let a = f.getAbsoluteBounds(c),
              b = a ? g.bounds.x - a.x : 0,
              d = a ? g.bounds.y - a.y : 0;
            0 === b && 0 === d ? e.removeAttribute("transform") : e.setAttribute("transform", `translate(${b} ${d})`);
          } else e.setAttribute("d", minimapShapePath(g.shape, g.bounds));
        },
        j = g.subscribeAll(b => {
          let d, e;
          for (let f of (d = [], (e = (b, c) => {
            if (d.push(b), c < 64) for (let d of a.store.childrenOf(b)) e(d, c + 1);
          })(b, 0), d)) c(f);
          let g = f.getNode(b)?.parentId;
          for (let a = 0; undefined !== g && a < 64 && f.getNode(g)?.group; a++) c(g), g = f.getNode(g)?.parentId;
        }),
        k = h.subscribeAll(() => {
          for (let [a, c] of (d && e(a => a + 1), b.current)) c.toggleAttribute("data-selected", h.isSelected(a));
        }),
        l = i.subscribeAll(() => {
          d && e(a => a + 1);
          let a = i.getFocused();
          for (let [c, d] of b.current) d.toggleAttribute("data-focused", c === a);
        });
      return () => {
        j(), k(), l();
      };
    }, [a, f, g, h, i, b, d, e]);
  }(e, g, h, i);
  let j = a => b => {
      b ? g.current.set(a, b) : g.current.delete(a);
    },
    k = f.itemIds().map(a => minimapNodeInfoOf(e, a)).filter(a => null !== a);
  return <g data-diagram-minimap-nodes="" {...d}>{k.map(c => h ? <g key={c.id} ref={j(c.id)} data-id={c.id} data-selected={c.selected ? "" : undefined} data-focused={c.focused ? "" : undefined} data-group={f.getNode(c.id)?.group ? "" : undefined}>{a(c)}</g> : <path key={c.id} ref={j(c.id)} d={minimapShapePath(c.shape, c.bounds)} data-id={c.id} data-selected={c.selected ? "" : undefined} data-focused={c.focused ? "" : undefined} data-group={f.getNode(c.id)?.group ? "" : undefined} vectorEffect="non-scaling-stroke" />)}</g>;
};
MinimapNodes.displayName = "Diagram.Minimap.Nodes";
// Diagram.Minimap.Edges: a <line> per resolved edge between node centres, stroke currentColor, moved by direct DOM writes on edge geometry changes.
export let MinimapEdges = function (a) {
  let {
    context: d
  } = useMinimapPart("Edges");
  useStoreVersion(d);
  let {
      store: e,
      edges: f
    } = d,
    g = useRef(new Map());
  useLayoutEffect(() => f.subscribeChanges(a => {
    for (let b of a) {
      let a = g.current.get(b),
        c = a ? minimapEdgeEndpoints(e, f, b) : null;
      a && c && (a.setAttribute("x1", String(c[0].x)), a.setAttribute("y1", String(c[0].y)), a.setAttribute("x2", String(c[1].x)), a.setAttribute("y2", String(c[1].y)));
    }
  }), [f, e, g]);
  let h = e.itemIds().filter(a => e.getEdge(a)).map(a => [a, minimapEdgeEndpoints(e, f, a)]);
  return <g data-diagram-minimap-edges="" {...a}>{h.map(([a, c]) => c ? <line key={a} ref={b => {
      b ? g.current.set(a, b) : g.current.delete(a);
    }} data-id={a} x1={c[0].x} y1={c[0].y} x2={c[1].x} y2={c[1].y} stroke="currentColor" vectorEffect="non-scaling-stroke" /> : null)}</g>;
};
MinimapEdges.displayName = "Diagram.Minimap.Edges";
// Diagram.Minimap.Mask: an evenodd <path> of the frame minus the visible area, dimming what is off screen.
export let MinimapMask = function (a) {
  let {
      minimap: d
    } = useMinimapPart("Mask"),
    e = useRef(null);
  return useMinimapFrameListener(d, () => {
    let a,
      {
        frame: b,
        visible: c
      } = d;
    e.current && b && c && e.current.setAttribute("d", (a = a => `M${roundToHundredth(a.x)} ${roundToHundredth(a.y)}h${roundToHundredth(a.width)}v${roundToHundredth(a.height)}h${roundToHundredth(-a.width)}Z`)(b) + a(c));
  }), <path ref={e} data-diagram-minimap-mask="" fillRule="evenodd" {...a} />;
};
MinimapMask.displayName = "Diagram.Minimap.Mask";
// Diagram.Minimap.ViewportIndicator: a <rect> at the visible bounds, written on every frame update.
export let MinimapViewportIndicator = function (a) {
  let {
      minimap: d
    } = useMinimapPart("ViewportIndicator"),
    e = useRef(null);
  return useMinimapFrameListener(d, () => {
    let {
      visible: a
    } = d;
    e.current && a && (e.current.setAttribute("x", String(a.x)), e.current.setAttribute("y", String(a.y)), e.current.setAttribute("width", String(a.width)), e.current.setAttribute("height", String(a.height)));
  }), <rect ref={e} data-diagram-minimap-indicator="" vectorEffect="non-scaling-stroke" {...a} />;
};
MinimapViewportIndicator.displayName = "Diagram.Minimap.ViewportIndicator";

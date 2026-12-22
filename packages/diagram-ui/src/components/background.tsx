// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { memo, useContext, useEffectEvent, useId, useLayoutEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { backgroundStepsOf } from "../background/background-grid"
import { backgroundPatternOf } from "../engine/background-pattern"
import { GridSizeContext, useEngine } from "../engine/contexts"
import { findChangedProp } from "../engine/memo-compare"
import { useSubscription } from "../engine/react-utils"

// Diagram.Background: memoised SVG pattern layers (dots/lines/cross or a custom tile), portalled into the background element; pans by sliding the rect, re-tiles on zoom settle
export let Background = memo(function ({
  ref: a,
  ...e
}) {
  var f;
  let g,
    h,
    {
      variant: i = "dots",
      gap: k,
      steps: l,
      size: m,
      children: n,
      style: o,
      ...p
    } = e,
    q = useId(),
    {
      viewport: r,
      background: s
    } = useEngine("Diagram.Background"),
    t = useContext(GridSizeContext);
  useRef(false);
  let u = backgroundStepsOf(k, l, t),
    v = null != n && false !== n,
    w = useRef([]),
    x = useSubscription(s.subscribe, s.get);
  if (f = (a, b) => {
    u.forEach((c, d) => {
      let e = w.current[d];
      e && function (a, b, c) {
        let {
            pattern: d,
            content: e,
            path: f,
            rect: g
          } = a,
          {
            x: h,
            y: i,
            size: j
          } = b.tile;
        if (!c) {
          if (!g) return;
          a.sliding || (a.sliding = true, d?.setAttribute("x", "0"), d?.setAttribute("y", "0"), g.setAttribute("x", String(-j)), g.setAttribute("y", String(-j)), g.style.width = g.style.height = `calc(100% + ${j}px)`, g.style.willChange = "transform"), g.style.transform = `translate(${h}px, ${i}px)`;
          return;
        }
        g && a.sliding && (a.sliding = false, g.style.transform = "", g.style.willChange = ""), d?.setAttribute("x", String(h)), d?.setAttribute("y", String(i)), d?.setAttribute("width", String(j)), d?.setAttribute("height", String(j)), e?.setAttribute("transform", b.content), f && b.d && f.setAttribute("d", b.d), g && (g.setAttribute("opacity", String(b.opacity)), b.opacity > 0 ? g.removeAttribute("visibility") : g.setAttribute("visibility", "hidden"));
      }(e, backgroundPatternOf(c, a, i, v), b);
    });
  }, g = useEffectEvent(f), h = useRef(0 / 0), useLayoutEffect(() => {
    if (!x) return;
    let a = r.subscribe(a => {
        let b = a.zoom !== h.current;
        h.current = a.zoom, g(a, b);
      }),
      b = r.subscribeSettled(a => g(a, true));
    return () => {
      a(), b();
    };
  }, [r, x]), useLayoutEffect(() => {
    if (!x) return;
    let a = r.get();
    h.current = a.zoom, g(a, true);
  }), !x) return null;
  let y = r.get(),
    z = `diagram-grid${q.replace(/[^\w-]/g, "")}`;
  return w.current.length = u.length, createPortal(<svg ref={a} aria-hidden="true" data-diagram-background={v ? "custom" : i} {...p} style={{
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    display: "block",
    overflow: "hidden",
    pointerEvents: "none",
    ...o
  }}>{u.map((a, c) => {
      let d = backgroundPatternOf(a, y, i, v),
        e = `${z}-${c}`,
        f = w.current[c] ?? {
          pattern: null,
          content: null,
          path: null,
          rect: null,
          sliding: false
        };
      return w.current[c] = f, <g key={c} className={a.className} data-diagram-background-step="" data-gap={a.gap}><pattern ref={a => {
          f.pattern = a;
        }} id={e} patternUnits="userSpaceOnUse" x={d.tile.x} y={d.tile.y} width={d.tile.size} height={d.tile.size}><g ref={a => {
            f.content = a;
          }} transform={d.content}>{v && n}{!v && "lines" === i && <path ref={a => {
              f.path = a;
            }} d={d.d} fill="none" stroke="currentColor" strokeWidth={a.size ?? m ?? 1} />}{!v && "lines" !== i && function (a, c) {
              if ("cross" === a) {
                let a = 4 * c;
                return <path d={`M${-a} 0H${a}M0 ${-a}V${a}`} fill="none" stroke="currentColor" strokeWidth={c} />;
              }
              return <circle r={c} fill="currentColor" />;
            }(i, a.size ?? m ?? 1)}</g></pattern><rect ref={a => {
          f.rect = a;
        }} width="100%" height="100%" fill={`url(#${e})`} opacity={d.opacity} visibility={d.opacity > 0 ? undefined : "hidden"} /></g>;
    })}</svg>, x);
}, function (a, b) {
  return null === findChangedProp(a, b, ["gap", "steps"]);
});
Background.displayName = "Diagram.Background";

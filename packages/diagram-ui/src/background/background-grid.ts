// Ported from diagram-ui's docs-site bundle (module 84362). See README.md.
import { isNumberKind, numberOrDefault } from "../util/number-guards"

// [4, 16]: the default coarser steps of adaptive(), as multiples of base (docs: Background utilities)
let ADAPTIVE_DEFAULT_MULTIPLES = [4, 16];
// fadeInOpacityAt([from, to], zoom): 0 below from, 1 at/after to, linear between; a step's opacity from its fadeIn range (export t)
export function fadeInOpacityAt(a, b) {
  let c = Math.min(a[0], a[1]),
    d = Math.max(a[0], a[1]);
  return b < c ? 0 : b >= d ? 1 : (b - c) / (d - c);
}
// finite and > 0
let isPositiveFinite = a => Number.isFinite(a) && a > 0;
// backgroundStepsOf(gap, steps, defaultGap): the Background's steps [{gap, fadeIn}] from its steps prop, else from gap (a number -> one step with no fade; an adaptive spec -> base x multiples, fadeIn [minScreenGap/gap, 2*minScreenGap/gap]) (export G)
export function backgroundStepsOf(a, b, c) {
  if (b) return b.filter(a => isPositiveFinite(a.gap));
  let d = a ?? c;
  return "number" == typeof d ? isPositiveFinite(d) ? [{
    gap: d,
    fadeIn: [0, 0]
  }] : [] : function (a) {
    if (!isNumberKind(a.base, "positive")) return [];
    let b = [...new Set([1, ...a.multiples].filter(a => Number.isFinite(a) && a > 0).map(b => a.base * b))].sort((a, b) => a - b),
      c = numberOrDefault(a.minScreenGap, "positive", 6, "");
    return b.map(a => ({
      gap: a,
      fadeIn: [c / a, 2 * c / a]
    }));
  }(d).filter(a => isPositiveFinite(a.gap));
}
// positive modulo a - b*floor(a/b)
let floorMod = (a, b) => a - b * Math.floor(a / b);
// backgroundTileOf(gap, viewport, origin: 'origin'|'centre'): the SVG pattern tile {size: gap*zoom, x, y} offset so the grid follows the pan, centred on the dot when 'centre' (export I)
export function backgroundTileOf(a, b, c) {
  let d = a * b.zoom,
    e = "centre" === c ? d / 2 : 0;
  return {
    size: d,
    x: floorMod(b.x - e, d),
    y: floorMod(b.y - e, d)
  };
}
// cubicBezierEasing(x1, y1, x2, y2): a CSS cubic-bezier timing function t -> progress (Newton iterations then bisection); used for ease, ease-in, ease-out, ease-in-out and css('cubic-bezier(...)')
export function cubicBezierEasing(a, b, c, d) {
  let e = 3 * a,
    f = 3 * (c - a) - e,
    g = 1 - e - f,
    h = 3 * b,
    i = 3 * (d - b) - h,
    j = 1 - h - i,
    k = a => ((g * a + f) * a + e) * a,
    l = a => (3 * g * a + 2 * f) * a + e;
  return a => {
    let b;
    return a <= 0 ? 0 : a >= 1 ? 1 : ((j * (b = (a => {
      let b = a;
      for (let c = 0; c < 8; c++) {
        let c = k(b) - a;
        if (1e-7 > Math.abs(c)) return b;
        let d = l(b);
        if (1e-6 > Math.abs(d)) break;
        b -= c / d;
      }
      let c = 0,
        d = 1;
      for (b = a; c < d;) {
        let e = k(b);
        if (1e-7 > Math.abs(e - a) || (a > e ? c = b : d = b, b = (c + d) / 2, d - c < 1e-7)) break;
      }
      return b;
    })(a)) + i) * b + h) * b;
  };
}
// adaptive(base, { multiples, minScreenGap }) from diagram-ui/background: a plain { kind: 'adaptive', base, multiples, minScreenGap } description
export function adaptive(a, b = {}) {
  return {
    kind: "adaptive",
    base: a,
    multiples: [...(b.multiples ?? ADAPTIVE_DEFAULT_MULTIPLES)],
    minScreenGap: b.minScreenGap ?? 6
  };
}
// 16: the Background's default gap in diagram units
export const DEFAULT_BACKGROUND_GAP = 16;

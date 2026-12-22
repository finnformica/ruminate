// Ported from diagram-ui's docs-site bundle (module 19156). See README.md.
import { cubicBezierEasing } from "../background/background-grid"
import { numberOrDefault } from "../util/number-guards"

// CSS steps() jump term -> [start offset, step count adjustment] (jump-start, jump-end, jump-none, jump-both, start, end)
let STEPS_JUMP_TERMS = {
  "jump-start": [1, 0],
  start: [1, 0],
  "jump-end": [0, 0],
  end: [0, 0],
  "jump-none": [0, -1],
  "jump-both": [1, 1]
};
// Builds a CSS steps(count, jumpTerm) easing function
function stepsEasing(a, b = "jump-end") {
  let c = Math.max(1, Math.floor(a)),
    [d, e] = STEPS_JUMP_TERMS[b] ?? [0, 0],
    f = c + e;
  return a => a >= 1 ? 1 : a < 0 ? 0 : Math.min(Math.floor(a * c) + d, f) / Math.max(1, f);
}
// CSS easing keywords (linear, ease, ease-in, ease-out, ease-in-out, step-start, step-end) as functions of progress
export let CSS_EASING_KEYWORDS = {
    linear: a => a,
    ease: cubicBezierEasing(0.25, 0.1, 0.25, 1),
    "ease-in": cubicBezierEasing(0.42, 0, 1, 1),
    "ease-out": cubicBezierEasing(0, 0, 0.58, 1),
    "ease-in-out": cubicBezierEasing(0.42, 0, 0.58, 1),
    "step-start": stepsEasing(1, "jump-start"),
    "step-end": stepsEasing(1, "jump-end")
  },
  TWEEN_EASES = {
    linear: CSS_EASING_KEYWORDS.linear,
    easeIn: CSS_EASING_KEYWORDS["ease-in"],
    easeOut: CSS_EASING_KEYWORDS["ease-out"],
    easeInOut: CSS_EASING_KEYWORDS["ease-in-out"]
  },
  parseCssNumber = (a = "") => a.trim() ? Number(a) : 0 / 0,
  SPRING_DEFAULTS = {
    stiffness: 170,
    damping: 26,
    mass: 1
  },
  frameCallbacks = new Map(),
  frameCallbacksRunning = new Map(),
  afterFrameCallbacks = new Set(),
  nextFrameHandle = 1,
  pendingRafId = null,
  scheduledRafFn = null,
  framePhase = "idle",
  defaultAnimationEnv = {
    frames: "function" == typeof requestAnimationFrame ? {
      now: () => performance.now(),
      inFrame: () => "idle" !== framePhase,
      request(a) {
        let b = nextFrameHandle++;
        return frameCallbacks.set(b, a), !function () {
          if (null !== pendingRafId && scheduledRafFn === requestAnimationFrame) return;
          scheduledRafFn = requestAnimationFrame;
          let a = requestAnimationFrame(b => {
            pendingRafId === a && function (a) {
              pendingRafId = null;
              let b = [],
                c = a => {
                  try {
                    a();
                  } catch (a) {
                    b.push(a);
                  }
                };
              for (let b of (framePhase = "frame", frameCallbacksRunning = frameCallbacks, frameCallbacks = new Map(), frameCallbacksRunning.values())) c(() => b(a));
              frameCallbacksRunning = new Map(), framePhase = "after";
              let d = afterFrameCallbacks;
              for (let a of (afterFrameCallbacks = new Set(), d)) c(a);
              if (framePhase = "idle", b.length > 0) throw b[0];
            }(b);
          });
          pendingRafId = a;
        }(), b;
      },
      cancel(a) {
        frameCallbacks.delete(a), frameCallbacksRunning.delete(a), null !== pendingRafId && 0 === frameCallbacks.size && 0 === afterFrameCallbacks.size && "idle" === framePhase && (cancelAnimationFrame(pendingRafId), pendingRafId = null);
      }
    } : null,
    reducedMotion: () => "function" == typeof matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches
  },
  sharedFrameClock = null;
// runTransition(transition, from, to, onUpdate, onDone, env, readCssTiming): drives a spring/tween/css/function Transition on the frame scheduler; null when it would jump (reduced motion, no frames, from === to, zero duration)
export function runTransition(a, b, c, d, e, g, h) {
  let i,
    j = g.frames;
  if (!j || g.reducedMotion() || b === c) return null;
  if ("function" == typeof a) {
    let f = false,
      g = a(b, c, a => {
        f || (d(a), a === c && (f = true, e()));
      });
    return {
      stop() {
        f = true, g.stop();
      }
    };
  }
  if ("spring" === a.kind) i = function (a, b, c, d = 0) {
    let e,
      g = b => numberOrDefault(a[b], "positive", SPRING_DEFAULTS[b], ""),
      h = g("stiffness"),
      i = g("damping"),
      j = g("mass"),
      k = b - c,
      l = Math.sqrt(h / j),
      m = i / (2 * Math.sqrt(h * j)),
      n = Math.max(Math.abs(c - b), 1e-9);
    if (m < 1) {
      let a = l * Math.sqrt(1 - m * m),
        b = (d + m * l * k) / a;
      e = c => Math.exp(-m * l * c) * (k * Math.cos(a * c) + b * Math.sin(a * c));
    } else if (1 === m) e = a => Math.exp(-l * a) * (k + (d + l * k) * a);else {
      let a = l * Math.sqrt(m * m - 1),
        b = -m * l + a,
        c = -m * l - a,
        f = (d - b * k) / (c - b),
        g = k - f;
      e = a => g * Math.exp(b * a) + f * Math.exp(c * a);
    }
    let o = a => {
      let b = Math.min(1, Math.max(0, (1e4 - a) / 2e3));
      return e(a / 1e3) * b * b * (3 - 2 * b);
    };
    return a => {
      let b = Math.max(0, a),
        d = b / 1e3,
        e = o(b);
      if (b >= 1e4 || !Number.isFinite(e)) return {
        value: c,
        done: true
      };
      let f = 1e3 * Math.abs(o(b + 1) - e),
        g = d > 0 && Math.abs(e) <= 0.001 * n && f <= 0.01 * n;
      return {
        value: g ? c : c + e,
        done: g
      };
    };
  }(a, b, c);else {
    let d, e;
    if ("tween" === a.kind) d = a.duration, e = TWEEN_EASES[a.ease ?? "easeInOut"] ?? TWEEN_EASES.easeInOut;else {
      let b = undefined === a.duration ? h?.() ?? null : null;
      d = function (a) {
        let b = /^\s*(-?[\d.]+(?:e-?\d+)?)(ms|s)\s*$/i.exec(a);
        if (!b) return null;
        let c = Number(b[1]);
        return Number.isNaN(c) ? null : Math.max(0, b[2]?.toLowerCase() === "s" ? 1e3 * c : c);
      }(a.duration ?? b?.duration ?? "") ?? 0, e = function (a) {
        let b = a.trim().toLowerCase(),
          c = CSS_EASING_KEYWORDS[b];
        if (c) return c;
        let d = /^([a-z-]+)\((.*)\)$/s.exec(b);
        if (!d) return null;
        let [, e, f = ""] = d;
        if ("cubic-bezier" === e) {
          let a = f.split(",").map(parseCssNumber);
          if (4 !== a.length || !a.every(Number.isFinite)) return null;
          let [b, c, d, e] = a;
          return b < 0 || b > 1 || d < 0 || d > 1 ? null : cubicBezierEasing(b, c, d, e);
        }
        if ("steps" === e) {
          let [a, b, c] = f.split(",").map(a => a.trim()),
            d = parseCssNumber(a);
          return undefined === c && Number.isInteger(d) && d > +("jump-none" === b) && (undefined === b || Object.hasOwn(STEPS_JUMP_TERMS, b)) ? stepsEasing(d, b) : null;
        }
        return "linear" === e ? function (a) {
          let b = [];
          for (let c of a.split(",")) {
            let [a, ...d] = c.trim().split(/\s+/),
              e = parseCssNumber(a);
            if (!Number.isFinite(e) || d.length > 2) return null;
            for (let a of (0 === d.length && b.push({
              value: e,
              at: null
            }), d)) {
              let c = a.endsWith("%") ? parseCssNumber(a.slice(0, -1)) : 0 / 0;
              if (!Number.isFinite(c)) return null;
              b.push({
                value: e,
                at: c / 100
              });
            }
          }
          if (b.length < 2) return null;
          let c = b[0],
            d = b[b.length - 1];
          c.at ??= 0, d.at ??= 1;
          let e = 0;
          for (let a = 0; a < b.length; a++) {
            let c = b[a];
            if (null !== c.at) {
              c.at = Math.max(c.at, e), e = c.at;
              continue;
            }
            let d = a + 1;
            for (; null === b[d].at;) d++;
            let f = b[d].at,
              g = d - a + 1;
            for (let c = a; c < d; c++) b[c].at = e + (f - e) * (c - a + 1) / g;
            a = d - 1;
          }
          return a => {
            let c = b[0],
              d = b[b.length - 1];
            if (!c || !d) return a;
            if (a <= c.at) return c.value;
            if (a >= d.at) return d.value;
            for (let c = 1; c < b.length; c++) {
              let d = b[c - 1],
                e = b[c];
              if (a <= e.at) return e.at === d.at ? e.value : d.value + (e.value - d.value) * (a - d.at) / (e.at - d.at);
            }
            return d.value;
          };
        }(f) : null;
      }(a.easing ?? b?.easing ?? "") ?? CSS_EASING_KEYWORDS.ease;
    }
    if (!(d > 0)) return null;
    i = a => a >= d ? {
      value: c,
      done: true
    } : {
      value: b + (c - b) * e(Math.max(0, a) / d),
      done: false
    };
  }
  let k = function (a) {
      if (sharedFrameClock?.frames !== a) {
        let b = a.now();
        return sharedFrameClock = {
          frames: a,
          time: b
        }, queueMicrotask(() => {
          sharedFrameClock = null;
        }), b;
      }
      return sharedFrameClock.time;
    }(j),
    l = 0,
    t = a => {
      sharedFrameClock = null;
      let {
        value: b,
        done: c
      } = i(a - k);
      d(b), c ? e() : l = j.request(t);
    };
  return l = j.request(t), {
    stop: () => j.cancel(l)
  };
}

// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// Normalises a wheel delta by deltaMode (lines x16, pages x800)
export function wheelDeltaToPixels(a, b) {
  return 1 === b ? 16 * a : 2 === b ? 800 * a : a;
}
// exp(-0.002 * clamp(delta, -200, 200)): the zoom factor for a wheel delta
export function wheelZoomFactor(a) {
  return Math.exp(-(0.002 * Math.max(-200, Math.min(200, a))));
}
// Stateful wheel-event interpreter: ctrlKey is a pinch zoom; otherwise tells mouse from trackpad per gesture (150 ms window, deltaMode, integer deltaY >= 50) and returns {kind:'zoom', factor, gesture} or {kind:'pan', dx, dy} (Shift swaps axes) for wheel = 'auto' | 'zoom' | 'pan'
export function createWheelInterpreter() {
  let a = -1 / 0,
    b = "mouse";
  return {
    interpret(c, d, e) {
      let f = e - a < 150;
      a = e;
      let g = wheelDeltaToPixels(c.deltaX, c.deltaMode),
        h = wheelDeltaToPixels(c.deltaY, c.deltaMode);
      return c.ctrlKey ? {
        kind: "zoom",
        factor: Math.exp(-(0.01 * Math.max(-100, Math.min(100, h)))),
        gesture: "pinch"
      } : (f || (b = 0 !== c.deltaMode || 0 === c.deltaX && Number.isInteger(c.deltaY) && Math.abs(c.deltaY) >= 50 ? "mouse" : "trackpad"), "zoom" === d || "auto" === d && "mouse" === b) ? {
        kind: "zoom",
        factor: wheelZoomFactor(h || g),
        gesture: "wheel"
      } : (c.shiftKey && 0 === g && (g = h, h = 0), {
        kind: "pan",
        dx: -g,
        dy: -h
      });
    }
  };
}

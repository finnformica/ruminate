// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.

// Normalises a wheel delta by deltaMode (lines x16, pages x800)
export function wheelDeltaToPixels(delta: number, deltaMode: number): number {
  return deltaMode === 1 ? 16 * delta : deltaMode === 2 ? 800 * delta : delta
}

// exp(-0.002 * clamp(delta, -200, 200)): the zoom factor for a wheel delta
export function wheelZoomFactor(delta: number): number {
  return Math.exp(-(0.002 * Math.max(-200, Math.min(200, delta))))
}

/** The Viewport's `wheel` prop: tell a mouse from a trackpad, or always zoom, or always pan. */
type WheelMode = "auto" | "zoom" | "pan"

/** What a wheel event means: a zoom by `factor` (a pinch or a mouse wheel), or a pan by (dx, dy). */
type WheelIntent =
  | { kind: "zoom"; factor: number; gesture: "pinch" | "wheel" }
  | { kind: "pan"; dx: number; dy: number }

// Stateful wheel-event interpreter: ctrlKey is a pinch zoom; otherwise tells mouse from trackpad per gesture (150 ms window, deltaMode, integer deltaY >= 50) and returns {kind:'zoom', factor, gesture} or {kind:'pan', dx, dy} (Shift swaps axes) for wheel = 'auto' | 'zoom' | 'pan'
export function createWheelInterpreter() {
  let lastTime = -1 / 0
  let device: "mouse" | "trackpad" = "mouse"
  return {
    interpret(event: WheelEvent, mode: WheelMode, now: number): WheelIntent {
      const sameGesture = now - lastTime < 150
      lastTime = now
      let dx = wheelDeltaToPixels(event.deltaX, event.deltaMode)
      let dy = wheelDeltaToPixels(event.deltaY, event.deltaMode)
      if (event.ctrlKey) {
        return {
          kind: "zoom",
          factor: Math.exp(-(0.01 * Math.max(-100, Math.min(100, dy)))),
          gesture: "pinch",
        }
      }
      if (!sameGesture) {
        device =
          event.deltaMode !== 0 ||
          (event.deltaX === 0 && Number.isInteger(event.deltaY) && Math.abs(event.deltaY) >= 50)
            ? "mouse"
            : "trackpad"
      }
      if (mode === "zoom" || (mode === "auto" && device === "mouse")) {
        return {
          kind: "zoom",
          factor: wheelZoomFactor(dy || dx),
          gesture: "wheel",
        }
      }
      if (event.shiftKey && dx === 0) {
        dx = dy
        dy = 0
      }
      return { kind: "pan", dx: -dx, dy: -dy }
    },
  }
}

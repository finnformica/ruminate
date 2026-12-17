/**
 * **When a drawing settles** (docs/diagrams.md): Excalidraw reports every
 * change as it happens — each step of a drag — and the log keeps every
 * write forever, so the canvas writes only when an edit has settled: a
 * second after the last change with no pointer down, and at once when the
 * editor closes, the window loses focus or the tab is hidden (`flush`).
 * What is written is the settle diff (`settledProps`, src/blocks/diagram.ts),
 * which writes nothing when nothing in the drawing changed.
 *
 * Pure but for the timer, which is passed in for the tests.
 */
export interface Settler {
  /** The drawing changed (the caller has already left out what is not the
   * drawing: a selection, a scroll, a zoom). */
  change(): void
  /** A pointer went down or came up on the canvas. */
  pointer(down: boolean): void
  /** Settle now if anything is waiting: the editor closes, blur, hidden. */
  flush(): void
  /** Is a change waiting to settle? */
  pending(): boolean
  /** Stop the timer; nothing more is written. */
  dispose(): void
}

export const SETTLE_DELAY_MS = 1000

interface Timers {
  set: (run: () => void, ms: number) => unknown
  clear: (handle: unknown) => void
}

const realTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export function createSettler(
  settle: () => void,
  delayMs = SETTLE_DELAY_MS,
  timers: Timers = realTimers,
): Settler {
  let dirty = false
  let down = false
  let timer: unknown = null
  let disposed = false

  const cancel = () => {
    if (timer !== null) timers.clear(timer)
    timer = null
  }
  const run = () => {
    cancel()
    if (!dirty || disposed) return
    dirty = false
    settle()
  }
  const schedule = () => {
    cancel()
    if (!down && dirty && !disposed) timer = timers.set(run, delayMs)
  }

  return {
    change() {
      dirty = true
      schedule()
    },
    pointer(isDown) {
      down = isDown
      if (down) cancel()
      else schedule()
    },
    flush: run,
    pending: () => dirty,
    dispose() {
      cancel()
      disposed = true
    },
  }
}

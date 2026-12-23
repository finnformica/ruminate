// Ported from the docs site's bundle: module 73010 (export K, the history hook).
// The undo stack as pure functions over a `HistoryState`, and the `useHistory`
// hook the whiteboard uses, built on them.
import { useState } from "react"

/** One step the stack remembers: what the change was called and the model before it. */
interface HistoryEntry<T> {
  label: string
  model: T
  /** Steps with the same key within a second fold into one entry. */
  merge?: string
  /** When the step was taken, in ms. */
  at: number
}

export interface HistoryState<T> {
  past: HistoryEntry<T>[]
  present: T
  future: HistoryEntry<T>[]
  /** Counts undos and redos, so the view can tell a jump from an edit. */
  revision: number
}

/** A stack with nothing to undo or redo. */
export function emptyHistory<T>(present: T): HistoryState<T> {
  return { past: [], present, future: [], revision: 0 }
}

/**
 * Records a change: the present goes on the stack under `label`, the change is applied, and the
 * future is dropped. With `merge`, a step with the same key less than a second old is folded into.
 */
export function commitHistory<T>(
  state: HistoryState<T>,
  label: string,
  change: (present: T) => T,
  merge: string | undefined,
  now: number,
  limit = 100,
): HistoryState<T> {
  const last = state.past.at(-1)
  const past =
    merge !== undefined && last?.merge === merge && now - last.at < 1e3
      ? [...state.past.slice(0, -1), { ...last, at: now }]
      : [...state.past, { label, model: state.present, merge, at: now }].slice(-limit)
  return { ...state, past, present: change(state.present), future: [] }
}

/** Changes the present without a step to undo. */
export function settleHistory<T>(
  state: HistoryState<T>,
  change: (present: T) => T,
): HistoryState<T> {
  return { ...state, present: change(state.present) }
}

/** Changes the present and drops the last step when `matches` its model: an edit that undoes itself. */
export function withdrawHistory<T>(
  state: HistoryState<T>,
  change: (present: T) => T,
  matches: (model: T) => boolean,
): HistoryState<T> {
  const last = state.past.at(-1)
  const past = last && matches(last.model) ? state.past.slice(0, -1) : state.past
  return { ...state, past, present: change(state.present) }
}

/** Steps back: the last step's model becomes the present, the present goes to the future. */
export function undoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  const last = state.past.at(-1)
  return last
    ? {
        past: state.past.slice(0, -1),
        present: last.model,
        future: [{ ...last, model: state.present }, ...state.future],
        revision: state.revision + 1,
      }
    : state
}

/** Steps forward again after an undo. */
export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  const [next, ...future] = state.future
  return next
    ? {
        past: [...state.past, { ...next, model: state.present }],
        present: next.model,
        future,
        revision: state.revision + 1,
      }
    : state
}

/** What `useHistory` returns: the present and the ways to change it. */
export interface History<T> {
  present: T
  revision: number
  undoLabel: string | undefined
  redoLabel: string | undefined
  commit(label: string, change: (present: T) => T, merge?: string): void
  settle(change: (present: T) => T): void
  withdraw(change: (present: T) => T, matches: (model: T) => boolean): void
  undo(): void
  redo(): void
}

/** The whiteboard's history: `limit` steps back at most. */
export function useHistory<T>(initial: T, limit = 100): History<T> {
  const [state, setState] = useState<HistoryState<T>>(() => emptyHistory(initial))
  return {
    present: state.present,
    revision: state.revision,
    undoLabel: state.past.at(-1)?.label,
    redoLabel: state.future[0]?.label,
    commit(label, change, merge) {
      const now = Date.now()
      setState((state) => commitHistory(state, label, change, merge, now, limit))
    },
    settle(change) {
      setState((state) => settleHistory(state, change))
    },
    withdraw(change, matches) {
      setState((state) => withdrawHistory(state, change, matches))
    },
    undo() {
      setState(undoHistory)
    },
    redo() {
      setState(redoHistory)
    },
  }
}

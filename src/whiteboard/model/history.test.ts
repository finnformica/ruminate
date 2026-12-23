import { describe, expect, it } from "vitest"
import {
  commitHistory,
  emptyHistory,
  redoHistory,
  settleHistory,
  undoHistory,
  withdrawHistory,
} from "./history"

const add = (n: number) => (present: number) => present + n

describe("history", () => {
  it("commits a step, undoes it and redoes it", () => {
    let state = emptyHistory(0)
    state = commitHistory(state, "add one", add(1), undefined, 1000)
    state = commitHistory(state, "add two", add(2), undefined, 2000)
    expect(state.present).toBe(3)
    expect(state.past.map((entry) => entry.label)).toEqual(["add one", "add two"])
    state = undoHistory(state)
    expect(state.present).toBe(1)
    expect(state.revision).toBe(1)
    expect(state.future[0]?.label).toBe("add two")
    state = redoHistory(state)
    expect(state.present).toBe(3)
    expect(state.revision).toBe(2)
    expect(state.future).toEqual([])
  })

  it("does nothing at either end of the stack", () => {
    const state = emptyHistory(5)
    expect(undoHistory(state)).toBe(state)
    expect(redoHistory(state)).toBe(state)
  })

  it("drops the future on a new commit", () => {
    let state = commitHistory(emptyHistory(0), "a", add(1), undefined, 0)
    state = undoHistory(state)
    state = commitHistory(state, "b", add(5), undefined, 10)
    expect(state.present).toBe(5)
    expect(state.future).toEqual([])
    expect(state.past.map((entry) => entry.label)).toEqual(["b"])
  })

  it("folds steps with the same merge key within a second into one", () => {
    let state = commitHistory(emptyHistory(0), "move", add(1), "keys:a", 1000)
    state = commitHistory(state, "move", add(1), "keys:a", 1500)
    expect(state.present).toBe(2)
    expect(state.past).toHaveLength(1)
    expect(state.past[0]?.at).toBe(1500)
    state = commitHistory(state, "move", add(1), "keys:a", 2600)
    expect(state.past).toHaveLength(2)
    expect(undoHistory(undoHistory(state)).present).toBe(0)
  })

  it("keeps at most `limit` steps", () => {
    let state = emptyHistory(0)
    for (let i = 0; i < 5; i++) state = commitHistory(state, `s${i}`, add(1), undefined, i, 3)
    expect(state.past.map((entry) => entry.label)).toEqual(["s2", "s3", "s4"])
  })

  it("settles without a step to undo", () => {
    const state = settleHistory(emptyHistory(1), add(4))
    expect(state.present).toBe(5)
    expect(state.past).toEqual([])
  })

  it("withdraws the last step when its model matches", () => {
    let state = commitHistory(emptyHistory(0), "add text", add(1), undefined, 0)
    const kept = withdrawHistory(state, add(0), () => false)
    expect(kept.past).toHaveLength(1)
    state = withdrawHistory(state, add(-1), (model) => model === 0)
    expect(state.present).toBe(0)
    expect(state.past).toEqual([])
  })
})

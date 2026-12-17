import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createSettler, SETTLE_DELAY_MS } from "./settle"

describe("createSettler", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const setup = () => {
    const settle = vi.fn()
    return { settle, settler: createSettler(settle) }
  }

  it("settles once, a second after the last change", () => {
    const { settle, settler } = setup()
    settler.change()
    vi.advanceTimersByTime(SETTLE_DELAY_MS - 1)
    settler.change()
    vi.advanceTimersByTime(SETTLE_DELAY_MS - 1)
    expect(settle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(settle).toHaveBeenCalledTimes(1)
    expect(settler.pending()).toBe(false)
  })

  it("never settles while a pointer is down, and waits a second after it comes up", () => {
    const { settle, settler } = setup()
    settler.pointer(true)
    settler.change()
    vi.advanceTimersByTime(SETTLE_DELAY_MS * 5)
    expect(settle).not.toHaveBeenCalled()
    settler.pointer(false)
    vi.advanceTimersByTime(SETTLE_DELAY_MS - 1)
    expect(settle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(settle).toHaveBeenCalledTimes(1)
  })

  it("a pointer that comes up with nothing changed settles nothing", () => {
    const { settle, settler } = setup()
    settler.pointer(true)
    settler.pointer(false)
    vi.advanceTimersByTime(SETTLE_DELAY_MS * 2)
    expect(settle).not.toHaveBeenCalled()
  })

  it("flush settles at once (close, blur, hidden), and only what is waiting", () => {
    const { settle, settler } = setup()
    settler.flush()
    expect(settle).not.toHaveBeenCalled()
    settler.pointer(true)
    settler.change()
    settler.flush()
    expect(settle).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(SETTLE_DELAY_MS * 2)
    expect(settle).toHaveBeenCalledTimes(1)
  })

  it("writes nothing more once disposed", () => {
    const { settle, settler } = setup()
    settler.change()
    settler.dispose()
    vi.advanceTimersByTime(SETTLE_DELAY_MS * 2)
    settler.flush()
    expect(settle).not.toHaveBeenCalled()
  })
})

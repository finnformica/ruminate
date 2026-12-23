// Ported from diagram-ui's docs-site bundle (module 19156). See README.md.
import { cubicBezierEasing, type EasingFunction } from "../background/background-grid"
import { numberOrDefault } from "../util/number-guards"
import type { Transition, TransitionEase } from "../types"

/** A batched requestAnimationFrame: every running transition ticks in the one frame. */
interface FrameScheduler {
  now(): number
  /** Whether a frame's callbacks are running right now. */
  inFrame(): boolean
  request(callback: (time: number) => void): number
  cancel(handle: number): void
}

/** What a transition runs against: a frame scheduler (null where there is none) and the reduced-motion check. */
export interface AnimationEnv {
  frames: FrameScheduler | null
  reducedMotion(): boolean
}

/** The `--diagram-transition-duration` / `--diagram-transition-easing` pair `css()` reads when it has no options. */
export interface CssTiming {
  duration?: string
  easing?: string
}

/** A running transition's value at a time since its start. */
type Sampler = (elapsedMs: number) => { value: number; done: boolean }

type SpringSpec = Extract<Transition, { kind: "spring" }>
type SpringSetting = keyof typeof SPRING_DEFAULTS

// CSS steps() jump term -> [start offset, step count adjustment] (jump-start, jump-end, jump-none, jump-both, start, end)
const STEPS_JUMP_TERMS: Record<string, readonly [number, number]> = {
  "jump-start": [1, 0],
  start: [1, 0],
  "jump-end": [0, 0],
  end: [0, 0],
  "jump-none": [0, -1],
  "jump-both": [1, 1],
}

// Builds a CSS steps(count, jumpTerm) easing function
function stepsEasing(count: number, jumpTerm = "jump-end"): EasingFunction {
  const steps = Math.max(1, Math.floor(count))
  const [startOffset, countAdjustment] = STEPS_JUMP_TERMS[jumpTerm] ?? [0, 0]
  const total = steps + countAdjustment
  return (progress) => {
    if (progress >= 1) return 1
    if (progress < 0) return 0
    return Math.min(Math.floor(progress * steps) + startOffset, total) / Math.max(1, total)
  }
}

// CSS easing keywords (linear, ease, ease-in, ease-out, ease-in-out, step-start, step-end) as functions of progress
const CSS_EASING_KEYWORDS = {
  linear: (progress: number) => progress,
  ease: cubicBezierEasing(0.25, 0.1, 0.25, 1),
  "ease-in": cubicBezierEasing(0.42, 0, 1, 1),
  "ease-out": cubicBezierEasing(0, 0, 0.58, 1),
  "ease-in-out": cubicBezierEasing(0.42, 0, 0.58, 1),
  "step-start": stepsEasing(1, "jump-start"),
  "step-end": stepsEasing(1, "jump-end"),
} satisfies Record<string, EasingFunction>

// tween() ease names (linear, easeIn, easeOut, easeInOut) mapped onto the CSS easings
const TWEEN_EASES: Record<TransitionEase, EasingFunction> = {
  linear: CSS_EASING_KEYWORDS.linear,
  easeIn: CSS_EASING_KEYWORDS["ease-in"],
  easeOut: CSS_EASING_KEYWORDS["ease-out"],
  easeInOut: CSS_EASING_KEYWORDS["ease-in-out"],
}

// Number from a CSS token; NaN for an empty string
const parseCssNumber = (token = ""): number => (token.trim() ? Number(token) : NaN)

// Default stiffness 170, damping 26, mass 1 (critically damped)
const SPRING_DEFAULTS = {
  stiffness: 170,
  damping: 26,
  mass: 1,
}

// Scheduler state: callbacks queued for the next animation frame, by handle
let frameCallbacks = new Map<number, (time: number) => void>()
// Scheduler state: the callbacks of the frame being run (so cancel works mid-frame)
let frameCallbacksRunning = new Map<number, (time: number) => void>()
// Scheduler state: callbacks to run after the frame's callbacks (the 'after' phase)
let afterFrameCallbacks = new Set<() => void>()
// Scheduler state: next handle returned by frames.request
let nextFrameHandle = 1
// Scheduler state: id of the requestAnimationFrame currently scheduled, or null
let pendingRafId: number | null = null
// Scheduler state: the requestAnimationFrame function the pending frame was scheduled with (re-schedules when RAF is swapped, e.g. fake timers)
let scheduledRafFn: typeof requestAnimationFrame | null = null
// Scheduler state: 'idle' | 'frame' | 'after'
let framePhase: "idle" | "frame" | "after" = "idle"

// Runs one animation frame: the queued callbacks, then the after-frame ones; the first error thrown is rethrown at the end
function runFrame(time: number): void {
  pendingRafId = null
  const errors: unknown[] = []
  const guarded = (callback: () => void) => {
    try {
      callback()
    } catch (error) {
      errors.push(error)
    }
  }
  framePhase = "frame"
  frameCallbacksRunning = frameCallbacks
  frameCallbacks = new Map()
  for (const callback of frameCallbacksRunning.values()) guarded(() => callback(time))
  frameCallbacksRunning = new Map()
  framePhase = "after"
  const after = afterFrameCallbacks
  afterFrameCallbacks = new Set()
  for (const callback of after) guarded(callback)
  framePhase = "idle"
  if (errors.length > 0) throw errors[0]
}

// Schedules the one requestAnimationFrame for the queued callbacks, unless the current RAF already has one pending
function scheduleFrame(): void {
  if (pendingRafId !== null && scheduledRafFn === requestAnimationFrame) return
  scheduledRafFn = requestAnimationFrame
  const rafId = requestAnimationFrame((time) => {
    if (pendingRafId === rafId) runFrame(time)
  })
  pendingRafId = rafId
}

// Default animation environment: { frames: { now, inFrame, request, cancel } | null, reducedMotion() } — one batched RAF for every running transition
export const defaultAnimationEnv: AnimationEnv = {
  frames:
    typeof requestAnimationFrame === "function"
      ? {
          now: () => performance.now(),
          inFrame: () => framePhase !== "idle",
          request(callback) {
            const handle = nextFrameHandle++
            frameCallbacks.set(handle, callback)
            scheduleFrame()
            return handle
          },
          cancel(handle) {
            frameCallbacks.delete(handle)
            frameCallbacksRunning.delete(handle)
            if (
              pendingRafId !== null &&
              frameCallbacks.size === 0 &&
              afterFrameCallbacks.size === 0 &&
              framePhase === "idle"
            ) {
              cancelAnimationFrame(pendingRafId)
              pendingRafId = null
            }
          },
        }
      : null,
  reducedMotion: () =>
    typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches,
}

// Start time shared by transitions started in the same microtask, so they move in step (docs: 'transitions started together share a clock')
let sharedFrameClock: { frames: FrameScheduler; time: number } | null = null

// The spring's value over time: a damped oscillator from `from` to `to`, forced to settle within 10 s (easing in over the last 2)
function springSampler(spec: SpringSpec, from: number, to: number, initialVelocity = 0): Sampler {
  const setting = (key: SpringSetting): number =>
    numberOrDefault(spec[key], "positive", SPRING_DEFAULTS[key], "")
  const stiffness = setting("stiffness")
  const damping = setting("damping")
  const mass = setting("mass")
  const displacement = from - to
  const omega = Math.sqrt(stiffness / mass)
  const zeta = damping / (2 * Math.sqrt(stiffness * mass))
  const scale = Math.max(Math.abs(to - from), 1e-9)
  let offsetAt: (seconds: number) => number
  if (zeta < 1) {
    const omegaD = omega * Math.sqrt(1 - zeta * zeta)
    const coefficient = (initialVelocity + zeta * omega * displacement) / omegaD
    offsetAt = (seconds) =>
      Math.exp(-zeta * omega * seconds) *
      (displacement * Math.cos(omegaD * seconds) + coefficient * Math.sin(omegaD * seconds))
  } else if (zeta === 1) {
    offsetAt = (seconds) =>
      Math.exp(-omega * seconds) *
      (displacement + (initialVelocity + omega * displacement) * seconds)
  } else {
    const omegaD = omega * Math.sqrt(zeta * zeta - 1)
    const root1 = -zeta * omega + omegaD
    const root2 = -zeta * omega - omegaD
    const weight2 = (initialVelocity - root1 * displacement) / (root2 - root1)
    const weight1 = displacement - weight2
    offsetAt = (seconds) =>
      weight1 * Math.exp(root1 * seconds) + weight2 * Math.exp(root2 * seconds)
  }
  // The offset faded to zero over the last 2 of the 10 seconds
  const settlingOffsetAt = (ms: number): number => {
    const weight = Math.min(1, Math.max(0, (1e4 - ms) / 2e3))
    return offsetAt(ms / 1e3) * weight * weight * (3 - 2 * weight)
  }
  return (elapsedMs) => {
    const ms = Math.max(0, elapsedMs)
    const seconds = ms / 1e3
    const offset = settlingOffsetAt(ms)
    if (ms >= 1e4 || !Number.isFinite(offset)) return { value: to, done: true }
    const speed = 1e3 * Math.abs(settlingOffsetAt(ms + 1) - offset)
    const settled = seconds > 0 && Math.abs(offset) <= 0.001 * scale && speed <= 0.01 * scale
    return { value: settled ? to : to + offset, done: settled }
  }
}

// A CSS <time> ('300ms', '0.3s') in milliseconds, never negative; null when it is not one
function parseCssDuration(text: string): number | null {
  const match = /^\s*(-?[\d.]+(?:e-?\d+)?)(ms|s)\s*$/i.exec(text)
  if (!match) return null
  const value = Number(match[1])
  if (Number.isNaN(value)) return null
  return Math.max(0, match[2]?.toLowerCase() === "s" ? 1e3 * value : value)
}

// CSS linear(<value> <stop>%...) as an easing function; null when malformed
function parseLinearEasing(args: string): EasingFunction | null {
  const stops: { value: number; at: number | null }[] = []
  for (const entry of args.split(",")) {
    const [valueToken, ...positions] = entry.trim().split(/\s+/)
    const value = parseCssNumber(valueToken)
    if (!Number.isFinite(value) || positions.length > 2) return null
    if (positions.length === 0) stops.push({ value, at: null })
    for (const position of positions) {
      const at = position.endsWith("%") ? parseCssNumber(position.slice(0, -1)) : NaN
      if (!Number.isFinite(at)) return null
      stops.push({ value, at: at / 100 })
    }
  }
  if (stops.length < 2) return null
  const first = stops[0]
  const last = stops[stops.length - 1]
  first.at ??= 0
  last.at ??= 1
  // Stops without a position spread evenly between their neighbours; positions never go backwards
  let previousAt = 0
  for (let index = 0; index < stops.length; index++) {
    const stop = stops[index]
    if (stop.at !== null) {
      stop.at = Math.max(stop.at, previousAt)
      previousAt = stop.at
      continue
    }
    let nextIndex = index + 1
    while (stops[nextIndex].at === null) nextIndex++
    const nextAt = stops[nextIndex].at as number
    const span = nextIndex - index + 1
    for (let fill = index; fill < nextIndex; fill++) {
      stops[fill].at = previousAt + ((nextAt - previousAt) * (fill - index + 1)) / span
    }
    index = nextIndex - 1
  }
  return (progress) => {
    const firstStop = stops[0]
    const lastStop = stops[stops.length - 1]
    if (!firstStop || !lastStop) return progress
    if (progress <= (firstStop.at as number)) return firstStop.value
    if (progress >= (lastStop.at as number)) return lastStop.value
    for (let index = 1; index < stops.length; index++) {
      const before = stops[index - 1]
      const after = stops[index]
      const beforeAt = before.at as number
      const afterAt = after.at as number
      if (progress <= afterAt) {
        return afterAt === beforeAt
          ? after.value
          : before.value +
              ((after.value - before.value) * (progress - beforeAt)) / (afterAt - beforeAt)
      }
    }
    return lastStop.value
  }
}

// A CSS <easing-function> (a keyword, cubic-bezier(), steps() or linear()) as a function; null when malformed
function parseCssEasing(text: string): EasingFunction | null {
  const normalized = text.trim().toLowerCase()
  const keyword = (CSS_EASING_KEYWORDS as Record<string, EasingFunction | undefined>)[normalized]
  if (keyword) return keyword
  const match = /^([a-z-]+)\((.*)\)$/s.exec(normalized)
  if (!match) return null
  const [, name, args = ""] = match
  if (name === "cubic-bezier") {
    const numbers = args.split(",").map(parseCssNumber)
    if (numbers.length !== 4 || !numbers.every(Number.isFinite)) return null
    const [x1, y1, x2, y2] = numbers
    return x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1 ? null : cubicBezierEasing(x1, y1, x2, y2)
  }
  if (name === "steps") {
    const [countToken, jumpTerm, extra] = args.split(",").map((token) => token.trim())
    const count = parseCssNumber(countToken)
    return extra === undefined &&
      Number.isInteger(count) &&
      count > +(jumpTerm === "jump-none") &&
      (jumpTerm === undefined || Object.hasOwn(STEPS_JUMP_TERMS, jumpTerm))
      ? stepsEasing(count, jumpTerm)
      : null
  }
  return name === "linear" ? parseLinearEasing(args) : null
}

// The start time for a transition: the one the others started in this microtask took, else now
function sharedStartTime(frames: FrameScheduler): number {
  if (sharedFrameClock?.frames !== frames) {
    const time = frames.now()
    sharedFrameClock = { frames, time }
    queueMicrotask(() => {
      sharedFrameClock = null
    })
    return time
  }
  return sharedFrameClock.time
}

// runTransition(transition, from, to, onUpdate, onDone, env, readCssTiming): drives a spring/tween/css/function Transition on the frame scheduler; null when it would jump (reduced motion, no frames, from === to, zero duration)
export function runTransition(
  transition: Transition,
  from: number,
  to: number,
  onUpdate: (value: number) => void,
  onDone: () => void,
  env: AnimationEnv,
  readCssTiming?: () => CssTiming | null | undefined,
): { stop(): void } | null {
  let sampler: Sampler
  const frames = env.frames
  if (!frames || env.reducedMotion() || from === to) return null
  if (typeof transition === "function") {
    let finished = false
    const running = transition(from, to, (value) => {
      if (finished) return
      onUpdate(value)
      if (value === to) {
        finished = true
        onDone()
      }
    })
    return {
      stop() {
        finished = true
        running.stop()
      },
    }
  }
  if (transition.kind === "spring") {
    sampler = springSampler(transition, from, to)
  } else {
    let duration: number
    let ease: EasingFunction
    if (transition.kind === "tween") {
      duration = transition.duration
      ease = TWEEN_EASES[transition.ease ?? "easeInOut"] ?? TWEEN_EASES.easeInOut
    } else {
      const cssTiming = transition.duration === undefined ? (readCssTiming?.() ?? null) : null
      duration = parseCssDuration(transition.duration ?? cssTiming?.duration ?? "") ?? 0
      ease =
        parseCssEasing(transition.easing ?? cssTiming?.easing ?? "") ?? CSS_EASING_KEYWORDS.ease
    }
    if (!(duration > 0)) return null
    sampler = (elapsedMs) =>
      elapsedMs >= duration
        ? { value: to, done: true }
        : { value: from + (to - from) * ease(Math.max(0, elapsedMs) / duration), done: false }
  }
  const startTime = sharedStartTime(frames)
  let handle = 0
  const tick = (time: number) => {
    sharedFrameClock = null
    const { value, done } = sampler(time - startTime)
    onUpdate(value)
    if (done) onDone()
    else handle = frames.request(tick)
  }
  handle = frames.request(tick)
  return {
    stop: () => frames.cancel(handle),
  }
}

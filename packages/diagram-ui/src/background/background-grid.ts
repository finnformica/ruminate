// Ported from diagram-ui's docs-site bundle (module 84362). See README.md.
import { isNumberKind, numberOrDefault } from "../util/number-guards"
import type { GapSpec, GridStep, Viewport } from "../types"

/** The `adaptive()` description: the object form of a GapSpec. */
type AdaptiveGapSpec = Extract<GapSpec, { kind: "adaptive" }>

/** A CSS timing function: progress in 0–1 to eased progress. */
export type EasingFunction = (progress: number) => number

// [4, 16]: the default coarser steps of adaptive(), as multiples of base (docs: Background utilities)
const ADAPTIVE_DEFAULT_MULTIPLES = [4, 16]

// fadeInOpacityAt([from, to], zoom): 0 below from, 1 at/after to, linear between; a step's opacity from its fadeIn range (export t)
export function fadeInOpacityAt(fadeIn: readonly [number, number], zoom: number): number {
  const from = Math.min(fadeIn[0], fadeIn[1])
  const to = Math.max(fadeIn[0], fadeIn[1])
  if (zoom < from) return 0
  if (zoom >= to) return 1
  return (zoom - from) / (to - from)
}

// finite and > 0
const isPositiveFinite = (value: number): boolean => Number.isFinite(value) && value > 0

// The steps an adaptive() spec unfolds into: base × every multiple (1 included), each fading in
// as its on-screen gap grows from minScreenGap to twice that; none for a bad base
function adaptiveStepsOf(spec: AdaptiveGapSpec): GridStep[] {
  if (!isNumberKind(spec.base, "positive")) return []
  const gaps = [
    ...new Set(
      [1, ...spec.multiples]
        .filter((multiple) => Number.isFinite(multiple) && multiple > 0)
        .map((multiple) => spec.base * multiple),
    ),
  ].sort((left, right) => left - right)
  const minScreenGap = numberOrDefault(spec.minScreenGap, "positive", 6, "")
  return gaps.map((gap) => ({
    gap,
    fadeIn: [minScreenGap / gap, (2 * minScreenGap) / gap],
  }))
}

// backgroundStepsOf(gap, steps, defaultGap): the Background's steps [{gap, fadeIn}] from its steps prop, else from gap (a number -> one step with no fade; an adaptive spec -> base x multiples, fadeIn [minScreenGap/gap, 2*minScreenGap/gap]) (export G)
export function backgroundStepsOf(
  gap: GapSpec | undefined,
  steps: readonly GridStep[] | undefined,
  defaultGap: GapSpec,
): GridStep[] {
  if (steps) return steps.filter((step) => isPositiveFinite(step.gap))
  const spec = gap ?? defaultGap
  if (typeof spec === "number") {
    return isPositiveFinite(spec) ? [{ gap: spec, fadeIn: [0, 0] }] : []
  }
  return adaptiveStepsOf(spec).filter((step) => isPositiveFinite(step.gap))
}

// positive modulo a - b*floor(a/b)
const floorMod = (value: number, modulus: number): number =>
  value - modulus * Math.floor(value / modulus)

// backgroundTileOf(gap, viewport, origin: 'origin'|'centre'): the SVG pattern tile {size: gap*zoom, x, y} offset so the grid follows the pan, centred on the dot when 'centre' (export I)
export function backgroundTileOf(
  gap: number,
  viewport: Viewport,
  origin: "origin" | "centre",
): { size: number; x: number; y: number } {
  const size = gap * viewport.zoom
  const shift = origin === "centre" ? size / 2 : 0
  return {
    size,
    x: floorMod(viewport.x - shift, size),
    y: floorMod(viewport.y - shift, size),
  }
}

// cubicBezierEasing(x1, y1, x2, y2): a CSS cubic-bezier timing function t -> progress (Newton iterations then bisection); used for ease, ease-in, ease-out, ease-in-out and css('cubic-bezier(...)')
export function cubicBezierEasing(x1: number, y1: number, x2: number, y2: number): EasingFunction {
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const sampleX = (t: number): number => ((ax * t + bx) * t + cx) * t
  const sampleSlopeX = (t: number): number => (3 * ax * t + 2 * bx) * t + cx
  // The curve parameter whose x is the given progress: Newton's method, then bisection
  const solveT = (x: number): number => {
    let t = x
    for (let iteration = 0; iteration < 8; iteration++) {
      const error = sampleX(t) - x
      if (Math.abs(error) < 1e-7) return t
      const slope = sampleSlopeX(t)
      if (Math.abs(slope) < 1e-6) break
      t -= error / slope
    }
    let lower = 0
    let upper = 1
    t = x
    while (lower < upper) {
      const sampled = sampleX(t)
      if (Math.abs(sampled - x) < 1e-7) break
      if (x > sampled) lower = t
      else upper = t
      t = (lower + upper) / 2
      if (upper - lower < 1e-7) break
    }
    return t
  }
  return (progress) => {
    if (progress <= 0) return 0
    if (progress >= 1) return 1
    const t = solveT(progress)
    return ((ay * t + by) * t + cy) * t
  }
}

// adaptive(base, { multiples, minScreenGap }) from diagram-ui/background: a plain { kind: 'adaptive', base, multiples, minScreenGap } description
export function adaptive(
  base: number,
  options: { multiples?: readonly number[]; minScreenGap?: number } = {},
): AdaptiveGapSpec {
  return {
    kind: "adaptive",
    base,
    multiples: [...(options.multiples ?? ADAPTIVE_DEFAULT_MULTIPLES)],
    minScreenGap: options.minScreenGap ?? 6,
  }
}

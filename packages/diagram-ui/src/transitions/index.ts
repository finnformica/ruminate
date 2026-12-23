// Ported from diagram-ui's docs-site bundle (module 71064, `diagram-ui/transitions`). See README.md.
import type { Transition } from "../types"

export interface SpringOptions {
  stiffness?: number
  damping?: number
  mass?: number
}

export interface TweenOptions {
  duration: number
  ease?: "linear" | "easeIn" | "easeOut" | "easeInOut"
}

export interface CssOptions {
  duration?: string
  easing?: string
}

/** A spring; with no options, critically damped. Only the options given are written. */
export function spring(options: SpringOptions = {}): Transition {
  const transition: { kind: "spring"; stiffness?: number; damping?: number; mass?: number } = {
    kind: "spring",
  }
  if (options.stiffness !== undefined) transition.stiffness = options.stiffness
  if (options.damping !== undefined) transition.damping = options.damping
  if (options.mass !== undefined) transition.mass = options.mass
  return transition
}

/** A timed tween; `ease` defaults to easeInOut in the runner. */
export function tween(options: TweenOptions): Transition {
  return options.ease === undefined
    ? { kind: "tween", duration: options.duration }
    : { kind: "tween", duration: options.duration, ease: options.ease }
}

/** CSS timing; with no options the runner reads `--diagram-transition-*` from the CSS. */
export function css(options: CssOptions = {}): Transition {
  const transition: { kind: "css"; duration?: string; easing?: string } = { kind: "css" }
  if (options.duration !== undefined) transition.duration = options.duration
  if (options.easing !== undefined) transition.easing = options.easing
  return transition
}

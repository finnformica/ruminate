// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { isValidElement } from "react"
import { plainValueEqual } from "../motion/edge-compare"

/** The first difference between two props objects: where it is, and whether only an identity changed. */
export interface ChangedProp {
  path: string
  identity: boolean
}

// True when two differing prop values are both functions or deep-equal objects (a re-render caused only by identity)
function isIdentityOnlyChange(a: unknown, b: unknown): boolean {
  return (
    (typeof a === "function" && typeof b === "function") ||
    (typeof a === "object" &&
      a !== null &&
      typeof b === "object" &&
      b !== null &&
      plainValueEqual(a, b))
  )
}

// Display name of an element's type for the difference path
function elementTypeName(type: unknown): string {
  if (typeof type === "string") return type
  const component = type as { displayName?: string; name?: string }
  return component.displayName ?? component.name ?? "Component"
}

// Walks two `children` values (arrays and elements, `budget.n` steps) and returns the first difference, or null
function findChangedChild(
  prev: unknown,
  next: unknown,
  budget: { n: number },
  path: string,
): ChangedProp | null {
  if (Object.is(prev, next)) return null
  if (--budget.n < 0) return { path, identity: false }
  if (Array.isArray(prev) && Array.isArray(next)) {
    if (prev.length !== next.length) return { path, identity: false }
    for (let index = 0; index < prev.length; index++) {
      const changed = findChangedChild(prev[index], next[index], budget, `${path}[${index}]`)
      if (changed) return changed
    }
    return null
  }
  if (isValidElement(prev) && isValidElement(next)) {
    if (prev.type !== next.type || prev.key !== next.key) return { path, identity: false }
    const prevProps = prev.props as Record<string, unknown>
    const nextProps = next.props as Record<string, unknown>
    const keys = Object.keys(prevProps)
    if (keys.length !== Object.keys(nextProps).length) return { path, identity: false }
    const typeName = elementTypeName(prev.type)
    for (const key of keys) {
      if (key === "children") {
        const changed = findChangedChild(
          prevProps[key],
          nextProps[key],
          budget,
          `${path} <${typeName}>`,
        )
        if (changed) return changed
      } else if (!Object.is(prevProps[key], nextProps[key])) {
        return {
          path: `prop \`${key}\` of <${typeName}>`,
          identity: isIdentityOnlyChange(prevProps[key], nextProps[key]),
        }
      }
    }
    return null
  }
  return { path, identity: false }
}

// Structural props comparison for memo: deep-compares listed keys, walks `children` elements (64 steps); returns {path, identity} of the first difference or null
export function findChangedProp<P extends object>(
  prevProps: P,
  nextProps: P,
  deepKeys: readonly string[],
): ChangedProp | null {
  const prev = prevProps as Record<string, unknown>
  const next = nextProps as Record<string, unknown>
  const keys = Object.keys(prev)
  if (keys.length !== Object.keys(next).length) return { path: "props", identity: false }
  for (const key of keys) {
    if (!(key in next)) return { path: "props", identity: false }
    if (key === "children") {
      const changed = findChangedChild(prev[key], next[key], { n: 64 }, "children")
      if (changed) return changed
    } else if (deepKeys.includes(key)) {
      if (!plainValueEqual(prev[key], next[key])) {
        return { path: `prop \`${key}\``, identity: false }
      }
    } else if (!Object.is(prev[key], next[key])) {
      return {
        path: `prop \`${key}\``,
        identity: isIdentityOnlyChange(prev[key], next[key]),
      }
    }
  }
  return null
}

// (displayName, deepKeys) => React.memo arePropsEqual built on findChangedProp; displayName fed a stripped development warning
export function memoComparator<P extends object>(
  displayName: string,
  deepKeys: readonly string[],
): (prev: Readonly<P>, next: Readonly<P>) => boolean {
  return (prev, next) => !findChangedProp(prev, next, deepKeys)
}

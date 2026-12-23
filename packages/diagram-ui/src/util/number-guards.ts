// Ported from diagram-ui's docs-site bundle (module 25715). See README.md.

/** The test a numeric prop must pass: any finite number, one above zero, or one at or above it. */
export type NumberKind = "finite" | "positive" | "nonNegative"

// isNumberKind(value, kind): finite number, and for 'positive' > 0, for 'nonNegative' >= 0 ('finite' accepts any finite)
export function isNumberKind(value: unknown, kind: NumberKind): value is number {
  if (!Number.isFinite(value)) return false
  const number = value as number
  return kind === "finite" || (kind === "positive" ? number > 0 : number >= 0)
}

// numberOrDefault(value, kind, fallback, label): value when defined and isNumberKind, else fallback; 4th arg (a prop label) is unused in this build
export function numberOrDefault<Fallback>(
  value: unknown,
  kind: NumberKind,
  fallback: Fallback,
  label: string,
): number | Fallback {
  if (value === undefined) return fallback
  return isNumberKind(value, kind) ? value : fallback
}

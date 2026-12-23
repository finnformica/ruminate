// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
// The bundle's `result && typeof result.then === "function"` test on what a
// callback returned, as a type guard (a `void | Promise<void>` cannot be tested
// for truthiness directly in TypeScript).
export function isThenable(value: unknown): value is PromiseLike<unknown> {
  return !!value && typeof (value as { then?: unknown }).then === "function"
}

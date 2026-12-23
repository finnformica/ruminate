// The key glyphs the menus show (module 21355 of the docs site's bundle, `bc`
// in the whiteboard chunk): the platform decides between ⌘ and Ctrl+.

/** Whether the platform is Apple's, where the command key stands in for Ctrl. */
const isMac = (): boolean =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

/** The modifier glyph: ⌘ on a Mac, else "Ctrl+" (`d`). */
export const modGlyph = (): string => (isMac() ? "⌘" : "Ctrl+")

/** The modifier plus shift glyph: ⇧⌘ on a Mac, else "Ctrl+Shift+" (`N`). */
export const modShiftGlyph = (): string => (isMac() ? "⇧⌘" : "Ctrl+Shift+")

/** The shift glyph: ⇧ on a Mac, else "Shift+" (`j`). */
export const shiftGlyph = (): string => (isMac() ? "⇧" : "Shift+")

/** The undo and redo glyphs: ⌘Z and ⇧⌘Z on a Mac, else Ctrl+Z and Ctrl+Y (`s`). */
export const historyGlyphs = (): [undo: string, redo: string] =>
  isMac() ? ["⌘Z", "⇧⌘Z"] : ["Ctrl+Z", "Ctrl+Y"]

// The docs site's undo and redo controls (module 73010 of its bundle, `bb` in
// the whiteboard chunk): the keys hook (`R`, aC), the two buttons (`P`), the
// key-catching wrapper (`Q`), the aria strings (`O`, `U`) and the shortcut
// lines (`j`). The history itself is model/history.ts.
import { useDiagram } from "diagram-ui"
import type { ShortcutLine } from "diagram-ui"
import { Redo2, Undo2 } from "lucide-react"
import type { KeyboardEvent } from "react"
import type { History } from "../model/history"
import { historyGlyphs } from "./keys"
import { ToolButton } from "./tool-button"

/** `aria-keyshortcuts` of Undo (`O`). */
export const UNDO_KEYS = "Control+Z Meta+Z"
/** `aria-keyshortcuts` of Redo (`U`). */
export const REDO_KEYS = "Control+Y Shift+Meta+Z"

/** The lines the shortcut help lists for the history (`j`). */
export const HISTORY_SHORTCUTS: ShortcutLine[] = [
  { keys: ["Mod+Z"], description: "Undo" },
  { keys: ["Mod+Shift+Z", "Ctrl+Y"], description: "Redo" },
]

export interface HistoryKeyHandlers {
  undo(): void
  redo(): void
  onKeyDown(event: KeyboardEvent<Element>): void
}

/** Undo and redo that announce what they did, and the key handler for Mod+Z, Mod+Shift+Z and Ctrl+Y (`R`). */
export function useHistoryKeys<T>(history: History<T>): HistoryKeyHandlers {
  const api = useDiagram()
  const undo = () => {
    const label = history.undoLabel
    if (!label) return api.announce("Nothing to undo.")
    history.undo()
    api.announce(`Undid ${label}.`)
  }
  const redo = () => {
    const label = history.redoLabel
    if (!label) return api.announce("Nothing to redo.")
    history.redo()
    api.announce(`Redid ${label}.`)
  }
  return {
    undo,
    redo,
    onKeyDown: (event) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.defaultPrevented ||
        (event.target as Element).closest('input, textarea, [contenteditable="true"]')
      )
        return
      const key = event.key.toLowerCase()
      const isRedo = key === "y" || (key === "z" && event.shiftKey)
      if (key === "z" || isRedo) {
        event.preventDefault()
        if (isRedo) redo()
        else undo()
      }
    },
  }
}

export interface HistoryButtonsProps<T> {
  history: History<T>
  /** Replaces the icon button's classes. */
  className?: string
}

/** The Undo and Redo tool buttons (`P`). */
export function HistoryButtons<T>({ history, className }: HistoryButtonsProps<T>) {
  const { undo, redo } = useHistoryKeys(history)
  const [undoGlyph, redoGlyph] = historyGlyphs()
  return (
    <>
      <ToolButton
        name="Undo"
        shortcut={undoGlyph}
        ariaKeys={UNDO_KEYS}
        disabled={history.undoLabel === undefined}
        onClick={undo}
        {...(className ? { className } : {})}
      >
        <Undo2 />
      </ToolButton>
      <ToolButton
        name="Redo"
        shortcut={redoGlyph}
        ariaKeys={REDO_KEYS}
        disabled={history.redoLabel === undefined}
        onClick={redo}
        {...(className ? { className } : {})}
      >
        <Redo2 />
      </ToolButton>
    </>
  )
}

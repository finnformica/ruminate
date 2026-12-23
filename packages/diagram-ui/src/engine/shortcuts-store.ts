// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// The shortcut list (built inline in the engine's return at 5181 of the original): the lines the
// shortcut help shows, derived from the selection mode, the toolbar, the editor's features and the
// app's own shortcuts.
import type { SelectionMode } from "./selection-store"
import { EDITOR_GATED_SHORTCUTS, NO_SHORTCUTS, SHORTCUT_KEYS, localiseModKey } from "./shortcuts"
import type { DiagramMessages } from "./types"
import type { ShortcutLine } from "../types"

/** The editor's features, as the Viewport reports them for the help: which ones are on. */
interface EditorShortcutFlags {
  connect?: boolean
  reconnect?: boolean
  freeEnd?: boolean
  [feature: string]: unknown
}

/** What the Viewport knows that decides which shortcuts apply. */
export interface ShortcutSource {
  messages: DiagramMessages
  mode: SelectionMode
  selectionToolbar: boolean
  editor: EditorShortcutFlags | null
  /** The app's own shortcuts (the Viewport's `shortcuts` prop). */
  app?: readonly { keys: readonly string[]; description: string }[]
}

export interface ShortcutsStore {
  get(): ShortcutLine[]
  subscribe(listener: () => void): () => void
  /** Set by the Viewport: how to read the current source. */
  source: { current: (() => ShortcutSource) | null }
  refresh(): void
  refreshSoon(): void
}

/** Whether a shortcut applies in the current source. */
function shortcutApplies(
  id: string,
  { mode, selectionToolbar, editor }: Pick<ShortcutSource, "mode" | "selectionToolbar" | "editor">,
): boolean {
  switch (id) {
    case "select":
    case "navigateSelect":
      return mode !== "none"
    case "selectAll":
      return mode === "multiple"
    case "selectionToolbar":
      return selectionToolbar
    case "navigate":
      return mode === "none"
    case "tabOrder":
    case "nudge":
    case "move":
      return editor !== null
    case "attach":
      return editor !== null && !!(editor.connect || editor.reconnect)
    case "freeEnd":
      return editor?.freeEnd === true && !!(editor.connect || editor.reconnect)
    default:
      return !(id in EDITOR_GATED_SHORTCUTS) || editor?.[id] === true
  }
}

/** The shortcut lines for a source: the library's that apply (localised keys; in an editor, only the Mod arrows navigate), then the app's. */
function shortcutLinesOf(source: ShortcutSource): ShortcutLine[] {
  const lines: ShortcutLine[] = []
  for (const [id, keys] of Object.entries(SHORTCUT_KEYS)) {
    if (!shortcutApplies(id, source)) continue
    const combos = keys.split(" ")
    lines.push({
      id,
      keys: (source.editor && id.startsWith("navigate")
        ? combos.filter((combo) => combo.includes("Mod"))
        : combos
      ).map(localiseModKey),
      description: (source.messages.shortcuts as Record<string, string | undefined>)[id] ?? "",
    })
  }
  for (const { keys, description } of source.app ?? []) {
    lines.push({ keys: keys.map(localiseModKey), description })
  }
  return lines
}

// Builds the shortcut list store: recomputed from `source.current` on refresh (or once per microtask with refreshSoon), notifying when the lines changed
export function createShortcutsStore(): ShortcutsStore {
  let lines: ShortcutLine[] = NO_SHORTCUTS
  let refreshQueued = false
  const listeners = new Set<() => void>()
  const source: ShortcutsStore["source"] = { current: null }
  const refresh = (): void => {
    refreshQueued = false
    const next = source.current ? shortcutLinesOf(source.current()) : NO_SHORTCUTS
    if (JSON.stringify(next) !== JSON.stringify(lines)) {
      lines = next
      for (const listener of [...listeners]) listener()
    }
  }
  return {
    get: () => lines,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    source,
    refresh,
    refreshSoon() {
      if (refreshQueued) return
      refreshQueued = true
      queueMicrotask(refresh)
    },
  }
}

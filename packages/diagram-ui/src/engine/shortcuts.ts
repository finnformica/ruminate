// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import type { ShortcutLine } from "../types"

// Replaces `Mod` in a key string with ⌘ on Apple platforms, Ctrl elsewhere
export function localiseModKey(keys: string): string {
  const mod =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform)
      ? "⌘"
      : "Ctrl"
  return keys.replace(/(^|\+)Mod(?=\+|$)/g, `$1${mod}`)
}

// "← ↑ → ↓" for the shortcut help
const ARROW_KEYS_TEXT = "← ↑ → ↓"

// "Mod+← Mod+↑ Mod+→ Mod+↓" for the shortcut help
const MOD_ARROW_KEYS_TEXT = "Mod+← Mod+↑ Mod+→ Mod+↓"

// Shortcut id to its space-separated key combos, shown in the shortcut help. TODO(port): these keys are the code's shortcut ids; `ShortcutId` in types.ts is the docs' list, which names them differently
export const SHORTCUT_KEYS = {
  tabOrder: "Tab Shift+Tab",
  navigate: `${ARROW_KEYS_TEXT} ${MOD_ARROW_KEYS_TEXT}`,
  navigateSelect: `${ARROW_KEYS_TEXT} ${ARROW_KEYS_TEXT.replace(/\S+/g, "Shift+$&")} ${MOD_ARROW_KEYS_TEXT} ${MOD_ARROW_KEYS_TEXT.replace(/\S+/g, "Shift+$&")}`,
  followEdges: "] [",
  cycleEdges: "E Shift+E",
  enter: "Enter",
  back: "Esc",
  select: "Space",
  selectAll: "Mod+A",
  selectionToolbar: "Alt+F10",
  nudge: ARROW_KEYS_TEXT,
  move: "M",
  moveEdge: "M",
  resize: "R",
  connect: "C",
  reconnect: "C Shift+C",
  attach: "A",
  freeEnd: "F",
  editPath: "P",
  moveContent: "M",
  delete: "Delete",
  zoom: "Mod+= Mod+- Mod+0",
  pan: ARROW_KEYS_TEXT,
  help: "?",
}

// Shortcut ids listed only when the Editor enables the matching flag (connect, reconnect, editPath, moveContent, moveEdge, resize, delete)
export const EDITOR_GATED_SHORTCUTS = {
  connect: 0,
  reconnect: 0,
  editPath: 0,
  moveContent: 0,
  moveEdge: 0,
  resize: 0,
  delete: 0,
}

// The shared empty shortcut list, returned while there is no shortcut source
export const NO_SHORTCUTS: ShortcutLine[] = []

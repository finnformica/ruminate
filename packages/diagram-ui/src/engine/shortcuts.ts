// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// Replaces `Mod` in a key string with ⌘ on Apple platforms, Ctrl elsewhere
export function localiseModKey(a) {
  return a.replace(/(^|\+)Mod(?=\+|$)/g, `$1${"u" > typeof navigator && /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? "⌘" : "Ctrl"}`);
}
// "← ↑ → ↓" for the shortcut help
export let ARROW_KEYS_TEXT = "← ↑ → ↓",
  MOD_ARROW_KEYS_TEXT = "Mod+← Mod+↑ Mod+→ Mod+↓",
  SHORTCUT_KEYS = {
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
    help: "?"
  },
  EDITOR_GATED_SHORTCUTS = {
    connect: 0,
    reconnect: 0,
    editPath: 0,
    moveContent: 0,
    moveEdge: 0,
    resize: 0,
    delete: 0
  },
  NO_SHORTCUTS = [];

// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
// Spoken words for EdgeContent sides
let CONTENT_SIDE_WORDS = {
    left: "left of the line",
    on: "on the line",
    right: "right of the line"
  },
  OUTLINE_PLACE_WORDS = ["the top side", "the top right corner", "the right side", "the bottom right corner", "the bottom side", "the bottom left corner", "the left side", "the top left corner"],
  DEFAULT_EDITOR_MESSAGES = {
    moveStarted: (a, b) => `Moving ${b > 1 ? `${b} nodes` : a}. Arrow keys move, Enter drops, Escape cancels.`,
    moved: (a, b) => b > 1 ? `${b} nodes moved.` : `${a} moved.`,
    grew: (a, b) => b > 1 ? `${b} groups grew.` : `${a} grew.`,
    moveCanceled: "Move canceled.",
    notMovable: a => `${a} can't be moved.`,
    dropOver: (a, b) => b ? `Over ${a}. Press Enter to drop into it.` : `Can't drop into ${a}.`,
    dropOverEdge: (a, b) => b ? `Over ${a}. Press Enter to drop onto it.` : `Can't drop onto ${a}.`,
    dropLeft: a => `Left ${a}.`,
    dropEntered: a => `In ${a}.`,
    connectStarted: (a, b) => `Connecting from ${a}. Arrow keys choose a target, A an attachment point, ${b ? "F a free end, " : ""}Enter connects, Escape cancels.`,
    reconnectStarted: (a, b, c) => `Moving the end of ${b} at ${a}. Arrow keys choose a target, A an attachment point, ${c ? "F a free end, " : ""}Enter confirms, Escape cancels.`,
    freeEndStarted: (a, b) => `Free end at ${a}, ${b}. Arrow keys move it, F chooses a target, Enter confirms, Escape cancels.`,
    freeEndMoved: (a, b) => `${a}, ${b}.`,
    connectOver: (a, b) => b ? `${a}. Press Enter to connect.` : `Can't connect to ${a}.`,
    anchorAt: (a, b) => `Attach to ${function (a) {
      if (!a) return "the centre";
      let b = a.x - 0.5,
        c = a.y - 0.5;
      return 0.05 > Math.hypot(b, c) ? "the centre" : OUTLINE_PLACE_WORDS[Math.round((Math.atan2(b, -c) / (Math.PI / 4) + 8) % 8) % 8] ?? "the centre";
    }(a)} of ${b}.`,
    noAnchors: a => `${a} has no attachment points.`,
    connected: (a, b) => `Connected ${a} to ${b}.`,
    reconnected: (a, b) => `Reconnected: ${a} to ${b}.`,
    connectCanceled: "Connecting canceled.",
    noConnectTargets: "Nothing to connect to.",
    pathEditStarted: a => `Editing the path of ${a}. Tab chooses a handle, arrow keys move it, Delete removes it, Enter saves, Escape cancels.`,
    pathHandle: (a, b, c) => "segment" === a ? `Segment ${b} of ${c}.` : "point" === a ? `Point ${b} of ${c}.` : "insert" === a ? `Line ${b} of ${c}: arrow keys add a point.` : `Handle ${b} of ${c}.`,
    pathChanged: a => `Path of ${a} changed.`,
    pathEditCanceled: "Path editing canceled.",
    resizeStarted: (a, b, c) => `Resizing ${a}, ${b} by ${c}. Arrow keys resize, Enter applies, Escape cancels.`,
    resizing: (a, b) => `${a} by ${b}.`,
    resized: (a, b, c) => `${a} resized to ${b} by ${c}.`,
    resizeCanceled: "Resize canceled.",
    notResizable: a => `${a} can't be resized.`,
    selectionLabel: a => `${a} nodes`,
    deleted: (a, b, c) => {
      let d = b > 1 ? `${b} items deleted.` : `${a} deleted.`;
      return 0 === c ? d : `${d} ${1 === c ? "1 connection" : `${c} connections`} removed.`;
    },
    contentMoveStarted: (a, b) => `Moving ${a} on ${b}. Tab chooses another, arrow keys move it along, S changes the side, Enter applies, Escape cancels.`,
    contentPosition: (a, b) => `${a}% along, ${CONTENT_SIDE_WORDS[b]}.`,
    contentMoved: (a, b, c) => `${a} moved to ${b}% along, ${CONTENT_SIDE_WORDS[c]}.`,
    edgeContent: "Label",
    edgeMoved: a => `${a} moved.`,
    edgeNotMovable: a => `${a} can't be moved.`,
    shortcuts: {
      tabOrder: "Select the next or previous item; past the last, leave the diagram (from anywhere: Esc, Esc, Tab)",
      nudge: "Move the selection, or the focused node, one step (Shift: four steps)",
      move: "Move the focused node: arrows move, Enter drops, Esc cancels",
      connect: "Connect the focused node or port: arrows choose a target, Enter connects, Esc cancels",
      reconnect: "Move the focused connection's far end (Shift: the near end)",
      attach: "While connecting: choose where the end attaches, then arrows place it",
      editPath: "Edit the focused connection's path: Tab chooses a handle, arrows move it, Delete removes it",
      resize: "Resize the focused node: arrows resize, Enter applies, Esc cancels",
      delete: "Delete the selection, or the focused item",
      freeEnd: "While connecting: place a free end instead, then arrows move it",
      moveContent: "Move the focused connection's label: Tab chooses one, arrows move it along, S changes the side",
      moveEdge: "Move the focused connection: arrows move it, Enter drops, Esc cancels (M again: its label)"
    }
  },
  editorMessagesCache = new WeakMap();
// Merges user messages over DEFAULT_EDITOR_MESSAGES (and shortcuts), cached per object
export function editorMessagesOf(a) {
  let b = editorMessagesCache.get(a);
  return b || (b = {
    ...DEFAULT_EDITOR_MESSAGES,
    ...a,
    shortcuts: {
      ...DEFAULT_EDITOR_MESSAGES.shortcuts,
      ...a.shortcuts
    }
  }, editorMessagesCache.set(a, b)), b;
}

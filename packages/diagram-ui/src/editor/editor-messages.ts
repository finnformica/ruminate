// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import type { EdgeContentSide, Messages } from "../types"

// The editor's slice of Messages: the keys only an Editor speaks
type EditorMessageKey =
  | "moveStarted"
  | "moved"
  | "grew"
  | "moveCanceled"
  | "notMovable"
  | "dropOver"
  | "dropOverEdge"
  | "dropLeft"
  | "dropEntered"
  | "connectStarted"
  | "reconnectStarted"
  | "freeEndStarted"
  | "freeEndMoved"
  | "connectOver"
  | "anchorAt"
  | "noAnchors"
  | "connected"
  | "reconnected"
  | "connectCanceled"
  | "noConnectTargets"
  | "pathEditStarted"
  | "pathHandle"
  | "pathChanged"
  | "pathEditCanceled"
  | "resizeStarted"
  | "resizing"
  | "resized"
  | "resizeCanceled"
  | "notResizable"
  | "selectionLabel"
  | "deleted"
  | "contentMoveStarted"
  | "contentPosition"
  | "contentMoved"
  | "edgeContent"
  | "edgeMoved"
  | "edgeNotMovable"

// The editor's defaults: its keys, and its lines of the shortcut help
type EditorMessages = Pick<Messages, EditorMessageKey | "shortcuts">

// What the Root holds: the viewport's messages (its own shortcut lines included), with the editor's only when the app gave them
export type BaseMessages = Omit<Messages, EditorMessageKey> &
  Partial<Pick<Messages, EditorMessageKey>>

// Spoken words for EdgeContent sides
const CONTENT_SIDE_WORDS: Record<EdgeContentSide, string> = {
  left: "left of the line",
  on: "on the line",
  right: "right of the line",
}

// Where on the outline an anchor is, by eighth of a turn clockwise from the top
const OUTLINE_PLACE_WORDS = [
  "the top side",
  "the top right corner",
  "the right side",
  "the bottom right corner",
  "the bottom side",
  "the bottom left corner",
  "the left side",
  "the top left corner",
]

// Spoken place of an anchor on a node: "the centre" within 0.05 of it, else the nearest side or corner
function anchorPlaceWords(anchor: { x: number; y: number } | null | undefined): string {
  if (!anchor) return "the centre"
  const dx = anchor.x - 0.5
  const dy = anchor.y - 0.5
  if (Math.hypot(dx, dy) < 0.05) return "the centre"
  const eighth = Math.round((Math.atan2(dx, -dy) / (Math.PI / 4) + 8) % 8) % 8
  return OUTLINE_PLACE_WORDS[eighth] ?? "the centre"
}

// The editor's default messages (the Accessibility page prints each key)
const DEFAULT_EDITOR_MESSAGES: EditorMessages = {
  moveStarted: (label, count) =>
    `Moving ${count > 1 ? `${count} nodes` : label}. Arrow keys move, Enter drops, Escape cancels.`,
  moved: (label, count) => (count > 1 ? `${count} nodes moved.` : `${label} moved.`),
  grew: (label, count) => (count > 1 ? `${count} groups grew.` : `${label} grew.`),
  moveCanceled: "Move canceled.",
  notMovable: (label) => `${label} can't be moved.`,
  dropOver: (target, accepted) =>
    accepted ? `Over ${target}. Press Enter to drop into it.` : `Can't drop into ${target}.`,
  dropOverEdge: (edge, accepted) =>
    accepted ? `Over ${edge}. Press Enter to drop onto it.` : `Can't drop onto ${edge}.`,
  dropLeft: (target) => `Left ${target}.`,
  dropEntered: (target) => `In ${target}.`,
  connectStarted: (label, freeEnd) =>
    `Connecting from ${label}. Arrow keys choose a target, A an attachment point, ${freeEnd ? "F a free end, " : ""}Enter connects, Escape cancels.`,
  reconnectStarted: (label, edge, freeEnd) =>
    `Moving the end of ${edge} at ${label}. Arrow keys choose a target, A an attachment point, ${freeEnd ? "F a free end, " : ""}Enter confirms, Escape cancels.`,
  freeEndStarted: (x, y) =>
    `Free end at ${x}, ${y}. Arrow keys move it, F chooses a target, Enter confirms, Escape cancels.`,
  freeEndMoved: (x, y) => `${x}, ${y}.`,
  connectOver: (target, accepted) =>
    accepted ? `${target}. Press Enter to connect.` : `Can't connect to ${target}.`,
  anchorAt: (anchor, target) => `Attach to ${anchorPlaceWords(anchor)} of ${target}.`,
  noAnchors: (target) => `${target} has no attachment points.`,
  connected: (from, to) => `Connected ${from} to ${to}.`,
  reconnected: (from, to) => `Reconnected: ${from} to ${to}.`,
  connectCanceled: "Connecting canceled.",
  noConnectTargets: "Nothing to connect to.",
  pathEditStarted: (edge) =>
    `Editing the path of ${edge}. Tab chooses a handle, arrow keys move it, Delete removes it, Enter saves, Escape cancels.`,
  pathHandle: (kind, index, count) =>
    kind === "segment"
      ? `Segment ${index} of ${count}.`
      : kind === "point"
        ? `Point ${index} of ${count}.`
        : kind === "insert"
          ? `Line ${index} of ${count}: arrow keys add a point.`
          : `Handle ${index} of ${count}.`,
  pathChanged: (edge) => `Path of ${edge} changed.`,
  pathEditCanceled: "Path editing canceled.",
  resizeStarted: (label, width, height) =>
    `Resizing ${label}, ${width} by ${height}. Arrow keys resize, Enter applies, Escape cancels.`,
  resizing: (width, height) => `${width} by ${height}.`,
  resized: (label, width, height) => `${label} resized to ${width} by ${height}.`,
  resizeCanceled: "Resize canceled.",
  notResizable: (label) => `${label} can't be resized.`,
  selectionLabel: (count) => `${count} nodes`,
  deleted: (label, count, connections) => {
    const deleted = count > 1 ? `${count} items deleted.` : `${label} deleted.`
    if (connections === 0) return deleted
    return `${deleted} ${connections === 1 ? "1 connection" : `${connections} connections`} removed.`
  },
  contentMoveStarted: (content, edge) =>
    `Moving ${content} on ${edge}. Tab chooses another, arrow keys move it along, S changes the side, Enter applies, Escape cancels.`,
  contentPosition: (percent, side) => `${percent}% along, ${CONTENT_SIDE_WORDS[side]}.`,
  contentMoved: (content, percent, side) =>
    `${content} moved to ${percent}% along, ${CONTENT_SIDE_WORDS[side]}.`,
  edgeContent: "Label",
  edgeMoved: (edge) => `${edge} moved.`,
  edgeNotMovable: (edge) => `${edge} can't be moved.`,
  shortcuts: {
    tabOrder:
      "Select the next or previous item; past the last, leave the diagram (from anywhere: Esc, Esc, Tab)",
    nudge: "Move the selection, or the focused node, one step (Shift: four steps)",
    move: "Move the focused node: arrows move, Enter drops, Esc cancels",
    connect:
      "Connect the focused node or port: arrows choose a target, Enter connects, Esc cancels",
    reconnect: "Move the focused connection's far end (Shift: the near end)",
    attach: "While connecting: choose where the end attaches, then arrows place it",
    editPath:
      "Edit the focused connection's path: Tab chooses a handle, arrows move it, Delete removes it",
    resize: "Resize the focused node: arrows resize, Enter applies, Esc cancels",
    delete: "Delete the selection, or the focused item",
    freeEnd: "While connecting: place a free end instead, then arrows move it",
    moveContent:
      "Move the focused connection's label: Tab chooses one, arrows move it along, S changes the side",
    moveEdge:
      "Move the focused connection: arrows move it, Enter drops, Esc cancels (M again: its label)",
  },
}

// The merged messages, one per Root messages object
const editorMessagesCache = new WeakMap<BaseMessages, Messages>()

// Merges user messages over DEFAULT_EDITOR_MESSAGES (and shortcuts), cached per object
export function editorMessagesOf(messages: BaseMessages): Messages {
  let merged = editorMessagesCache.get(messages)
  if (!merged) {
    merged = {
      ...DEFAULT_EDITOR_MESSAGES,
      ...messages,
      shortcuts: {
        ...DEFAULT_EDITOR_MESSAGES.shortcuts,
        ...messages.shortcuts,
      },
    }
    editorMessagesCache.set(messages, merged)
  }
  return merged
}

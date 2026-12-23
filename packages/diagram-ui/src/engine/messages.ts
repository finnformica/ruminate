// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import type { Direction, ItemId, Messages, NodeId, PortId } from "../types"
import type { Engine } from "./types"

type Store = Engine["store"]

// The fields of the store's records that the announcements read. TODO(port): use the engine's record types once engine.ts declares them.
interface EdgeRecord {
  from: NodeId | null
  to: NodeId | null
  fromPort?: PortId | null
  toPort?: PortId | null
}

// "N item(s) selected."
const selectedCountMessage = (count: number): string =>
  `${count} ${count === 1 ? "item" : "items"} selected.`

// "N outgoing connection(s)"
const outgoingCountMessage = (count: number): string =>
  `${count} outgoing ${count === 1 ? "connection" : "connections"}`

// Joins names as "a, b and c"
function joinWithAnd(names: readonly string[]): string {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
}

// Direction to English phrase for the noNodeInDirection message
const DIRECTION_WORDS: Record<Direction, string> = {
  left: "to the left",
  right: "to the right",
  up: "above",
  down: "below",
}

// The default `pointEnd` message
export const POINT_END_MESSAGE = "a point"

/**
 * The Root's share of `Messages`: everything but the Editor's keys, which editor/editor-messages.ts
 * defaults. `shortcuts` describes only the keys that work without an Editor; the Editor's messages
 * describe the rest.
 */
type RootMessages = Pick<
  Messages,
  | "readOnly"
  | "helpHint"
  | "selected"
  | "edgeName"
  | "pointEnd"
  | "nodeSummary"
  | "portEnd"
  | "portSummary"
  | "itemSelected"
  | "itemDeselected"
  | "selectionChanged"
  | "selectionCleared"
  | "zoomed"
  | "panned"
  | "noNodeInDirection"
  | "noConnection"
  | "selectionToolbarHint"
  | "helpTitle"
  | "helpClose"
> & { shortcuts: Partial<Messages["shortcuts"]> }

// English defaults of the Root's `Messages` (read-only hint, summaries, selection, zoom/pan, help, the shortcut descriptions); the Editor's messages are defaulted in editor/editor-messages.ts
export const DEFAULT_MESSAGES: RootMessages = {
  readOnly: "Read-only.",
  helpHint: "Press question mark for keyboard shortcuts.",
  selected: "selected",
  edgeName: (from, to) => `Connection from ${from} to ${to}`,
  pointEnd: POINT_END_MESSAGE,
  nodeSummary: ({ selected, nested, outgoing, incoming, connectedTo }) => {
    const contains = nested > 0 ? `Contains ${nested} ${nested === 1 ? "node" : "nodes"}. ` : ""
    const prefix = `${selected ? "Selected. " : ""}${contains}`
    return outgoing === 0 && incoming === 0
      ? `${prefix}No connections.`
      : `${prefix}${outgoingCountMessage(outgoing)}, ${incoming} incoming, connected to ${joinWithAnd(connectedTo)}.`
  },
  portEnd: (port, node) => `${port} on ${node}`,
  portSummary: ({ node, outgoing, incoming, connectedTo }) =>
    outgoing === 0 && incoming === 0
      ? `On ${node}. No connections.`
      : `On ${node}. ${outgoingCountMessage(outgoing)}, ${incoming} incoming, connected to ${joinWithAnd(connectedTo)}.`,
  itemSelected: (label, count) =>
    count === 1 ? `${label} selected.` : `${label} selected. ${selectedCountMessage(count)}`,
  itemDeselected: (label, count) =>
    count === 0 ? `${label} deselected.` : `${label} deselected. ${selectedCountMessage(count)}`,
  selectionChanged: (count) => selectedCountMessage(count),
  selectionCleared: "Selection cleared.",
  zoomed: (percent) => `Zoom ${percent}%.`,
  panned: (direction) => `Panned ${direction}.`,
  noNodeInDirection: (direction) => `Nothing ${DIRECTION_WORDS[direction]}.`,
  noConnection: (kind) => `No ${kind} connections.`,
  selectionToolbarHint: "Actions available: Alt+F10.",
  helpTitle: "Keyboard shortcuts",
  helpClose: "Close",
  shortcuts: {
    navigate: "Move to the nearest item in that direction",
    navigateSelect: "Select the nearest item in that direction (Shift: add it)",
    followEdges: "Follow outgoing or incoming connections",
    cycleEdges: "Move through the node's connections (Shift goes back)",
    enter:
      "Move into the focused item: a node's ports, nested nodes or content, or an edge's controls; from the diagram itself, back to the items",
    back: "Back out one level, clear the selection, then focus the diagram itself",
    select: "Select or deselect the focused item",
    selectAll: "Select all",
    selectionToolbar: "Move to the selection toolbar (Esc comes back)",
    zoom: "Zoom in, zoom out, fit",
    pan: "Pan the view while the diagram itself has focus (Shift: further)",
    help: "Show these shortcuts",
  },
}

// Name of an edge's from/to end for announcements: the port or node name, or messages.pointEnd
export function edgeEndName(
  store: Store,
  messages: Pick<Messages, "pointEnd" | "portEnd">,
  edge: EdgeRecord,
  end: "from" | "to",
): string {
  const item = end === "from" ? (edge.fromPort ?? edge.from) : (edge.toPort ?? edge.to)
  return item === null ? messages.pointEnd : itemNameOf(store, messages, item)
}

// Name of a node or port for announcements: messages.portEnd(label, node label) for a port, the node label (or id) otherwise
export function itemNameOf(store: Store, messages: Pick<Messages, "portEnd">, id: ItemId): string {
  const port: { node: NodeId; label: string } | undefined = store.getPort(id)
  return port
    ? messages.portEnd(port.label, store.getNode(port.node)?.label ?? port.node)
    : (store.getNode(id)?.label ?? id)
}

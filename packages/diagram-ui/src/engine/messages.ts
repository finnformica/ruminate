// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// "N item(s) selected."
let selectedCountMessage = a => `${a} ${1 === a ? "item" : "items"} selected.`,
  outgoingCountMessage = a => `${a} outgoing ${1 === a ? "connection" : "connections"}`;
// Joins names as "a, b and c"
function joinWithAnd(a) {
  return a.length <= 1 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`;
}
// Direction to English phrase for the noNodeInDirection message
export let DIRECTION_WORDS = {
    left: "to the left",
    right: "to the right",
    up: "above",
    down: "below"
  },
  POINT_END_MESSAGE = "a point",
  DEFAULT_MESSAGES = {
    readOnly: "Read-only.",
    helpHint: "Press question mark for keyboard shortcuts.",
    selected: "selected",
    edgeName: (a, b) => `Connection from ${a} to ${b}`,
    pointEnd: POINT_END_MESSAGE,
    nodeSummary: ({
      selected: a,
      nested: b,
      outgoing: c,
      incoming: d,
      connectedTo: e
    }) => {
      let f = b > 0 ? `Contains ${b} ${1 === b ? "node" : "nodes"}. ` : "",
        g = `${a ? "Selected. " : ""}${f}`;
      return 0 === c && 0 === d ? `${g}No connections.` : `${g}${outgoingCountMessage(c)}, ${d} incoming, connected to ${joinWithAnd(e)}.`;
    },
    portEnd: (a, b) => `${a} on ${b}`,
    portSummary: ({
      node: a,
      outgoing: b,
      incoming: c,
      connectedTo: d
    }) => 0 === b && 0 === c ? `On ${a}. No connections.` : `On ${a}. ${outgoingCountMessage(b)}, ${c} incoming, connected to ${joinWithAnd(d)}.`,
    itemSelected: (a, b) => 1 === b ? `${a} selected.` : `${a} selected. ${selectedCountMessage(b)}`,
    itemDeselected: (a, b) => 0 === b ? `${a} deselected.` : `${a} deselected. ${selectedCountMessage(b)}`,
    selectionChanged: a => selectedCountMessage(a),
    selectionCleared: "Selection cleared.",
    zoomed: a => `Zoom ${a}%.`,
    panned: a => `Panned ${a}.`,
    noNodeInDirection: a => `Nothing ${DIRECTION_WORDS[a]}.`,
    noConnection: a => `No ${a} connections.`,
    selectionToolbarHint: "Actions available: Alt+F10.",
    helpTitle: "Keyboard shortcuts",
    helpClose: "Close",
    shortcuts: {
      navigate: "Move to the nearest item in that direction",
      navigateSelect: "Select the nearest item in that direction (Shift: add it)",
      followEdges: "Follow outgoing or incoming connections",
      cycleEdges: "Move through the node's connections (Shift goes back)",
      enter: "Move into the focused item: a node's ports, nested nodes or content, or an edge's controls; from the diagram itself, back to the items",
      back: "Back out one level, clear the selection, then focus the diagram itself",
      select: "Select or deselect the focused item",
      selectAll: "Select all",
      selectionToolbar: "Move to the selection toolbar (Esc comes back)",
      zoom: "Zoom in, zoom out, fit",
      pan: "Pan the view while the diagram itself has focus (Shift: further)",
      help: "Show these shortcuts"
    }
  };
// Name of an edge's from/to end for announcements: the port or node name, or messages.pointEnd
export function edgeEndName(a, b, c, d) {
  let e = "from" === d ? c.fromPort ?? c.from : c.toPort ?? c.to;
  return null === e ? b.pointEnd : itemNameOf(a, b, e);
}
// Name of a node or port for announcements: messages.portEnd(label, node label) for a port, the node label (or id) otherwise
export function itemNameOf(a, b, c) {
  let d = a.getPort(c);
  return d ? b.portEnd(d.label, a.getNode(d.node)?.label ?? d.node) : a.getNode(c)?.label ?? c;
}

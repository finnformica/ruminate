import type { Meta, StoryObj } from "@storybook/react"
import { Diagram, useSelection } from "@finnformica/whiteboard/diagram-ui"
import { markers } from "@finnformica/whiteboard/diagram-ui/markers"
import type { NodeChange } from "@finnformica/whiteboard/diagram-ui"
import { useState } from "react"

/**
 * The diagram-ui port (`@finnformica/whiteboard/diagram-ui`), as the library's own
 * docs introduce it: the three-node getting-started diagram, and the
 * StickyNote snippet of the Root page with selection, drag and resize on.
 * The classes are Tailwind's defaults, not the app's tokens: the stories
 * only show that the port renders and reacts.
 */
const meta = {
  title: "Vendor/diagram-ui",
  parameters: { layout: "fullscreen" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const frame = "h-[480px] w-full border border-gray-300 bg-white text-sm text-gray-900"

// ---- Getting started: https://diagram-ui.claudioscotto.it/docs/getting-started

const nodes = [
  { id: "web", name: "Web app", x: 0, y: 0 },
  { id: "api", name: "API", x: 240, y: 0 },
  { id: "db", name: "Database", x: 480, y: 0 },
]
const edges = [
  { id: "web-api", source: "web", target: "api" },
  { id: "api-db", source: "api", target: "db" },
]

function Architecture() {
  return (
    <Diagram.Root>
      <Diagram.Viewport aria-label="System architecture" defaultViewport="fit" className={frame}>
        <Diagram.Edges>
          {edges.map((e) => (
            <Diagram.Edge
              key={e.id}
              id={e.id}
              from={e.source}
              to={e.target}
              path="smoothStep"
              markerEnd={markers.arrow()}
              className="text-gray-500 data-focused:text-blue-600 data-selected:stroke-2 data-selected:text-blue-600"
            />
          ))}
        </Diagram.Edges>
        <Diagram.Nodes>
          {nodes.map((n) => (
            <Diagram.Node
              key={n.id}
              id={n.id}
              x={n.x}
              y={n.y}
              width={160}
              height={64}
              label={n.name}
              className="grid place-content-center rounded-lg border border-gray-300 bg-white px-3 text-center shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 data-selected:border-blue-600 data-selected:ring-1 data-selected:ring-blue-600"
            >
              {n.name}
            </Diagram.Node>
          ))}
        </Diagram.Nodes>
      </Diagram.Viewport>
    </Diagram.Root>
  )
}

export const GettingStarted: Story = {
  render: () => <Architecture />,
}

// ---- Sticky notes: the StickyNote snippet of https://diagram-ui.claudioscotto.it/docs/components/root

type Note = { id: string; text: string; x: number; y: number; width: number; height: number }

const initialNotes: Note[] = [
  { id: "n1", text: "Buy milk", x: 0, y: 0, width: 160, height: 120 },
  { id: "n2", text: "Call the plumber", x: 220, y: 40, width: 160, height: 120 },
  { id: "n3", text: "Read chapter 4", x: 80, y: 200, width: 160, height: 120 },
]

const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"] as const

/** The handles of the one selected note: a dot at each corner. */
function NoteHandles() {
  return (
    <>
      {CORNERS.map((position) => (
        <Diagram.ResizeHandle
          key={position}
          position={position}
          className="size-2.5 rounded-xs border border-blue-600 bg-white"
        />
      ))}
    </>
  )
}

function StickyNote({ id, text, x, y, width, height }: Note) {
  // Handles only when this note is the whole selection, as whiteboards do
  const only = useSelection((s) => s.ids.length === 1 && s.ids[0] === id)
  return (
    <Diagram.Node
      id={id}
      label={text}
      x={x}
      y={y}
      width={width}
      height={height}
      draggable
      resizable
      className="rounded-sm bg-amber-100 p-3 text-amber-950 shadow-sm select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 data-selected:ring-2 data-selected:ring-blue-600 data-dragging:shadow-lg"
    >
      {text}
      {only && <NoteHandles />}
    </Diagram.Node>
  )
}

/** Moves and resizes alike: each change spreads into its note. */
function applyChanges(notes: Note[], changes: readonly NodeChange[]): Note[] {
  return notes.map((note) => {
    const change = changes.find((c) => c.id === note.id)
    return change ? { ...note, ...change } : note
  })
}

function StickyNotes() {
  const [notes, setNotes] = useState(initialNotes)
  return (
    <Diagram.Root defaultSelection={["n1"]}>
      <Diagram.Editor
        onNodesDragEnd={(changes) => setNotes((all) => applyChanges(all, changes))}
        onNodeResizeEnd={(changes) => setNotes((all) => applyChanges(all, changes))}
      >
        <Diagram.Viewport aria-label="Sticky notes" defaultViewport="fit" className={frame}>
          <Diagram.Background variant="dots" className="text-gray-300" />
          <Diagram.Nodes>
            {notes.map((note) => (
              <StickyNote key={note.id} {...note} />
            ))}
          </Diagram.Nodes>
          <Diagram.SelectionBox className="border border-blue-600 bg-blue-600/10" />
        </Diagram.Viewport>
      </Diagram.Editor>
    </Diagram.Root>
  )
}

export const StickyNotesBoard: Story = {
  render: () => <StickyNotes />,
}

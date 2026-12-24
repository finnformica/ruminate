import type { Meta, StoryObj } from "@storybook/react"
import { Diagram, useDelete, useDiagram, useSelection } from "@finnformica/whiteboard/diagram-ui"
import type { Anchor, NodeChange } from "@finnformica/whiteboard/diagram-ui"
import { markers } from "@finnformica/whiteboard/diagram-ui/markers"
import { diamond, roundedRect } from "@finnformica/whiteboard/diagram-ui/shapes"
import { useState } from "react"
import "./diagram-ui-examples.css"

/**
 * Semi-complex diagrams on the ported diagram-ui package, styled like the
 * library's own Sticky notes demo (the whiteboard example on its home page):
 * its dots canvas, its rect, diamond and frame kinds, its connectors, labels,
 * selection ring, handles and style menu. The values are in
 * diagram-ui-examples.css, read from the site's stylesheets and bundle.
 */
const meta = {
  title: "Vendor/diagram-ui examples",
  parameters: { layout: "fullscreen" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

type Colour = "blue" | "violet" | "green" | "orange" | "yellow"

/** The demo's dots: three steps of 16, 32 and 64, each fading in with the zoom. */
function Dots() {
  return (
    <Diagram.Background
      variant="dots"
      steps={[
        { gap: 16, fadeIn: [0.5, 0.6] },
        { gap: 32, fadeIn: [0.25, 0.3] },
        { gap: 64, fadeIn: [0, 0.1] },
      ]}
      className="dx-dots"
    />
  )
}

type Box = { id: string; text: string; x: number; y: number; width: number; height: number }

/** The demo's shape node: an SVG outline in the palette colour behind the words. */
function ShapeNode({
  node,
  kind,
  colour = "blue",
  editable = false,
  children,
}: {
  node: Box
  kind: "rect" | "diamond"
  colour?: Colour
  editable?: boolean
  children?: React.ReactNode
}) {
  return (
    <Diagram.Node
      id={node.id}
      label={node.text}
      x={node.x}
      y={node.y}
      width={node.width}
      height={node.height}
      shape={kind === "diamond" ? diamond() : roundedRect(8)}
      draggable={editable}
      resizable={editable}
      className={`dx-shape dx-shape-${kind} dx-${colour}`}
    >
      {kind === "rect" ? (
        <svg aria-hidden className="dx-outline">
          <rect width="100%" height="100%" rx={8} />
        </svg>
      ) : (
        <svg aria-hidden className="dx-outline" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d="M50 0L100 50L50 100L0 50Z" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <span className="dx-words">{node.text}</span>
      {children}
    </Diagram.Node>
  )
}

type Wire = {
  id: string
  from: string
  to: string
  label?: string
  at?: number
  fromAnchor?: Anchor
  toAnchor?: Anchor
}

/** The demo's connector: the text ink, 2px, a 12px arrow, a label on the line. */
function Connectors({ edges, path = "straight" }: { edges: Wire[]; path?: "straight" | "elbow" }) {
  return (
    <Diagram.Edges>
      {edges.map((e) => (
        <Diagram.Edge
          key={e.id}
          id={e.id}
          from={e.from}
          to={e.to}
          fromAnchor={e.fromAnchor}
          toAnchor={e.toAnchor}
          label={`Connector from ${e.from} to ${e.to}${e.label ? `, ${e.label}` : ""}`}
          path={path === "elbow" ? { type: "smoothStep", radius: 12 } : "straight"}
          markerEnd={markers.arrow({ size: 12 })}
          className="dx-edge"
        >
          {e.label ? (
            <Diagram.EdgeContent at={e.at ?? 0.5} className="dx-edge-content">
              <Diagram.EdgeLabel className="dx-edge-label">{e.label}</Diagram.EdgeLabel>
            </Diagram.EdgeContent>
          ) : null}
        </Diagram.Edge>
      ))}
    </Diagram.Edges>
  )
}

// ---- EFT test flow: the flowchart of the feedback block, node for node and edge for edge

const eftNodes: Box[] = [
  { id: "propose", text: "Propose update to requirement", x: 70, y: 55, width: 240, height: 120 },
  {
    id: "implement",
    text: "Implement update to firmware/hardware",
    x: 570,
    y: 55,
    width: 240,
    height: 120,
  },
  { id: "run", text: "Run test", x: 1050, y: 55, width: 240, height: 120 },
  { id: "root", text: "Root cause analysis", x: 570, y: 415, width: 240, height: 120 },
  { id: "passfail", text: "Pass / fail ?", x: 1090, y: 395, width: 160, height: 160 },
  { id: "alert", text: "Alert relevant parties", x: 1450, y: 415, width: 240, height: 120 },
  {
    id: "other",
    text: "Run other tests to gather more data",
    x: 850,
    y: 635,
    width: 220,
    height: 100,
  },
  { id: "logs", text: "Logs, telemetry, teardown", x: 570, y: 755, width: 240, height: 120 },
]

const eftEdges: Wire[] = [
  { id: "propose-implement", from: "propose", to: "implement", label: "Jira" },
  { id: "implement-run", from: "implement", to: "run", label: "Jira (Flow Test has info)" },
  {
    id: "run-passfail",
    from: "run",
    to: "passfail",
    label: "File, result, observations to Flow Test",
    at: 0.4,
  },
  { id: "passfail-root", from: "passfail", to: "root", label: "Jira" },
  { id: "passfail-alert", from: "passfail", to: "alert", label: "Pass" },
  { id: "passfail-other", from: "passfail", to: "other", label: "Jira" },
  { id: "other-root", from: "other", to: "root", label: "Jira" },
  { id: "logs-root", from: "logs", to: "root" },
  { id: "root-implement", from: "root", to: "implement", label: "Jira" },
  { id: "root-propose", from: "root", to: "propose", label: "Jira", at: 0.4 },
]

const kindOf = (id: string) => (id === "passfail" ? "diamond" : "rect")

const frame = "dx h-[820px] w-full"

export const EftTestFlow: Story = {
  render: () => (
    <Diagram.Root>
      <Diagram.Viewport aria-label="EFT test flow" defaultViewport="fit" className={frame}>
        <Dots />
        <Connectors edges={eftEdges} />
        <Diagram.Nodes>
          {eftNodes.map((node) => (
            <ShapeNode key={node.id} node={node} kind={kindOf(node.id)} />
          ))}
        </Diagram.Nodes>
      </Diagram.Viewport>
    </Diagram.Root>
  ),
}

// ---- The same flow, editable: drag, resize, select, the demo's handles and style menu

const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"] as const

function Handles() {
  return (
    <>
      {CORNERS.map((position) => (
        <Diagram.ResizeHandle key={position} position={position} className="dx-handle" />
      ))}
    </>
  )
}

function EditableNode({ node }: { node: Box }) {
  // Handles only when this node is the whole selection
  const only = useSelection((s) => s.ids.length === 1 && s.ids[0] === node.id)
  return (
    <ShapeNode node={node} kind={kindOf(node.id)} editable>
      {only ? <Handles /> : null}
    </ShapeNode>
  )
}

function applyChanges(nodes: Box[], changes: readonly NodeChange[]): Box[] {
  return nodes.map((node) => {
    const change = changes.find((c) => c.id === node.id)
    return change ? { ...node, ...change } : node
  })
}

function SelectionActions() {
  const diagram = useDiagram()
  const { remove } = useDelete()
  return (
    <Diagram.SelectionToolbar.Root aria-label="Selection actions" className="dx-toolbar">
      <Diagram.SelectionToolbar.Button
        className="dx-toolbar-button"
        onClick={() => diagram.fitView()}
      >
        Fit
      </Diagram.SelectionToolbar.Button>
      <Diagram.SelectionToolbar.Separator className="dx-toolbar-separator" />
      <Diagram.SelectionToolbar.Button className="dx-toolbar-button" onClick={() => remove()}>
        Delete
      </Diagram.SelectionToolbar.Button>
    </Diagram.SelectionToolbar.Root>
  )
}

function EditableEftFlow() {
  const [nodes, setNodes] = useState(eftNodes)
  const [edges, setEdges] = useState(eftEdges)
  return (
    <Diagram.Root defaultSelection={["root"]}>
      <Diagram.Editor
        onNodesDragEnd={(changes) => setNodes((all) => applyChanges(all, changes))}
        onNodeResizeEnd={(changes) => setNodes((all) => applyChanges(all, changes))}
        onDelete={({ nodeIds, edgeIds }) => {
          const gone = new Set([...nodeIds, ...edgeIds])
          setNodes((all) => all.filter((n) => !gone.has(n.id)))
          setEdges((all) =>
            all.filter((e) => !gone.has(e.id) && !gone.has(e.from) && !gone.has(e.to)),
          )
        }}
      >
        <Diagram.Viewport
          aria-label="EFT test flow, editable"
          defaultViewport="fit"
          className={frame}
        >
          <Dots />
          <Connectors edges={edges} />
          <Diagram.Nodes>
            {nodes.map((node) => (
              <EditableNode key={node.id} node={node} />
            ))}
          </Diagram.Nodes>
          <Diagram.SelectionBox className="dx-selection-box" />
          <SelectionActions />
        </Diagram.Viewport>
      </Diagram.Editor>
    </Diagram.Root>
  )
}

export const EftTestFlowEditable: Story = {
  render: () => <EditableEftFlow />,
}

// ---- System design: the demo's frames around shape nodes, elbow connectors, 14 nodes

type Service = { id: string; text: string; x: number; y: number; group: string }

const groups: { id: string; text: string; colour: Colour }[] = [
  { id: "clients", text: "Clients", colour: "green" },
  { id: "edge", text: "Edge", colour: "orange" },
  { id: "services", text: "Services", colour: "blue" },
  { id: "data", text: "Data", colour: "violet" },
]

const services: Service[] = [
  { id: "web", text: "Web app", x: 40, y: 80, group: "clients" },
  { id: "mobile", text: "Mobile app", x: 40, y: 180, group: "clients" },
  { id: "cli", text: "CLI", x: 40, y: 280, group: "clients" },
  { id: "cdn", text: "CDN", x: 340, y: 80, group: "edge" },
  { id: "gateway", text: "API gateway", x: 340, y: 230, group: "edge" },
  { id: "auth", text: "Auth", x: 640, y: 40, group: "services" },
  { id: "api", text: "Notes API", x: 640, y: 160, group: "services" },
  { id: "sync", text: "Sync worker", x: 640, y: 280, group: "services" },
  { id: "search", text: "Search", x: 640, y: 400, group: "services" },
  { id: "postgres", text: "Postgres", x: 980, y: 60, group: "data" },
  { id: "redis", text: "Redis", x: 980, y: 180, group: "data" },
  { id: "blobs", text: "Blob store", x: 980, y: 300, group: "data" },
  { id: "queue", text: "Queue", x: 980, y: 420, group: "data" },
  { id: "monitor", text: "Monitoring", x: 340, y: 520, group: "" },
]

// The sides the connectors leave and enter by, so the elbows run in the gaps between the frames
const LEFT: Anchor = { x: 0, y: 0.5 }
const RIGHT: Anchor = { x: 1, y: 0.5 }
const TOP: Anchor = { x: 0.5, y: 0 }
const BOTTOM: Anchor = { x: 0.5, y: 1 }

const sideways = (from: string, to: string): Wire => ({
  id: `${from}-${to}`,
  from,
  to,
  fromAnchor: RIGHT,
  toAnchor: LEFT,
})

const links: Wire[] = [
  sideways("web", "cdn"),
  sideways("web", "gateway"),
  sideways("mobile", "gateway"),
  sideways("cli", "gateway"),
  sideways("cdn", "blobs"),
  sideways("gateway", "auth"),
  sideways("gateway", "api"),
  sideways("gateway", "search"),
  sideways("api", "postgres"),
  sideways("api", "redis"),
  sideways("api", "queue"),
  { id: "queue-sync", from: "queue", to: "sync", fromAnchor: LEFT, toAnchor: RIGHT },
  sideways("sync", "postgres"),
  { id: "sync-search", from: "sync", to: "search", fromAnchor: BOTTOM, toAnchor: TOP },
  sideways("auth", "redis"),
  { id: "api-monitor", from: "api", to: "monitor", fromAnchor: LEFT, toAnchor: TOP },
  { id: "sync-monitor", from: "sync", to: "monitor", fromAnchor: LEFT, toAnchor: TOP },
]

const serviceBox = (s: Service): Box => ({ ...s, width: 180, height: 64 })

/** A frame as the demo has it: a node behind its members (zIndex -1), its box the members' union plus 24px. */
function frameOf(group: string): Box {
  const members = services.filter((s) => s.group === group).map(serviceBox)
  const pad = 24
  const x = Math.min(...members.map((m) => m.x)) - pad
  const y = Math.min(...members.map((m) => m.y)) - pad
  const right = Math.max(...members.map((m) => m.x + m.width)) + pad
  const bottom = Math.max(...members.map((m) => m.y + m.height)) + pad
  return { id: group, text: group, x, y, width: right - x, height: bottom - y }
}

export const SystemDesign: Story = {
  render: () => (
    <Diagram.Root>
      <Diagram.Viewport aria-label="System design" defaultViewport="fit" className={frame}>
        <Dots />
        <Connectors edges={links} path="elbow" />
        <Diagram.Nodes>
          {groups.map((group) => {
            const box = frameOf(group.id)
            return (
              <Diagram.Node
                key={group.id}
                id={group.id}
                label={group.text}
                x={box.x}
                y={box.y}
                width={box.width}
                height={box.height}
                shape={roundedRect(12)}
                zIndex={-1}
                className={`dx-frame dx-${group.colour}`}
              >
                <span className="dx-frame-tab">{group.text}</span>
                {services
                  .filter((s) => s.group === group.id)
                  .map((s) => (
                    <ShapeNode
                      key={s.id}
                      node={{ ...serviceBox(s), x: s.x - box.x, y: s.y - box.y }}
                      kind="rect"
                      colour={group.colour}
                    />
                  ))}
              </Diagram.Node>
            )
          })}
          {services
            .filter((s) => s.group === "")
            .map((s) => (
              <ShapeNode key={s.id} node={serviceBox(s)} kind="rect" colour="yellow" />
            ))}
        </Diagram.Nodes>
      </Diagram.Viewport>
    </Diagram.Root>
  ),
}

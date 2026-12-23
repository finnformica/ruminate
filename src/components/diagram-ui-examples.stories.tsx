import type { Meta, StoryObj } from "@storybook/react"
import { Diagram, useDelete, useDiagram, useSelection } from "diagram-ui"
import type { NodeChange } from "diagram-ui"
import { markers } from "diagram-ui/markers"
import { diamond } from "diagram-ui/shapes"
import { useState } from "react"

/**
 * Semi-complex diagrams on the ported diagram-ui package, in the app's own
 * colours (`bg-bg`, `text-text`, `border-border`), so the light and the dark
 * theme both show: the EFT test flow of Finn's feedback block, read-only and
 * editable, and a system design with groups and smoothStep edges.
 */
const meta = {
  title: "Vendor/diagram-ui examples",
  parameters: { layout: "fullscreen" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const frame = "h-[820px] w-full bg-bg text-sm text-text"
const box =
  "grid place-content-center rounded-sm border border-text bg-bg px-3 text-center leading-snug select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-9)] data-selected:ring-2 data-selected:ring-[var(--accent-9)] data-dragging:shadow-lg"
const wire =
  "text-text data-focused:text-[var(--accent-9)] data-selected:stroke-2 data-selected:text-[var(--accent-9)]"
const tag = "rounded-xs bg-bg px-1 text-sm text-text"

// ---- EFT test flow: the flowchart of the feedback block, node for node and edge for edge

type Box = { id: string; text: string; x: number; y: number; width: number; height: number }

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

type Wire = { id: string; from: string; to: string; label?: string; at?: number }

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

function EftEdges({ edges }: { edges: Wire[] }) {
  return (
    <Diagram.Edges>
      {edges.map((e) => (
        <Diagram.Edge
          key={e.id}
          id={e.id}
          from={e.from}
          to={e.to}
          label={e.label ?? `${e.from} to ${e.to}`}
          path="straight"
          markerEnd={markers.arrow({ size: 10 })}
          className={wire}
        >
          {e.label ? (
            <Diagram.EdgeContent at={e.at ?? 0.5}>
              <Diagram.EdgeLabel className={tag}>{e.label}</Diagram.EdgeLabel>
            </Diagram.EdgeContent>
          ) : null}
        </Diagram.Edge>
      ))}
    </Diagram.Edges>
  )
}

/** The diamond's outline, drawn by hand: the shape only tells edges where the border is. */
function DiamondOutline() {
  return (
    <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
      <polygon
        points="50,0 100,50 50,100 0,50"
        vectorEffect="non-scaling-stroke"
        className="fill-bg stroke-text"
        style={{ transform: "scale(1.6)", transformOrigin: "0 0" }}
      />
    </svg>
  )
}

function EftNode({
  node,
  editable = false,
  children,
}: {
  node: Box
  editable?: boolean
  children?: React.ReactNode
}) {
  const isDiamond = node.id === "passfail"
  return (
    <Diagram.Node
      id={node.id}
      label={node.text}
      x={node.x}
      y={node.y}
      width={node.width}
      height={node.height}
      shape={isDiamond ? diamond() : undefined}
      draggable={editable}
      resizable={editable}
      className={isDiamond ? `${box} border-0 bg-transparent` : box}
    >
      {isDiamond ? <DiamondOutline /> : null}
      <span className="relative">{node.text}</span>
      {children}
    </Diagram.Node>
  )
}

function Grid() {
  return <Diagram.Background variant="lines" gap={20} className="text-border" />
}

export const EftTestFlow: Story = {
  render: () => (
    <Diagram.Root>
      <Diagram.Viewport aria-label="EFT test flow" defaultViewport="fit" className={frame}>
        <Grid />
        <EftEdges edges={eftEdges} />
        <Diagram.Nodes>
          {eftNodes.map((node) => (
            <EftNode key={node.id} node={node} />
          ))}
        </Diagram.Nodes>
      </Diagram.Viewport>
    </Diagram.Root>
  ),
}

// ---- The same flow, editable: drag, resize, select, a selection toolbar

const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"] as const

function Handles() {
  return (
    <>
      {CORNERS.map((position) => (
        <Diagram.ResizeHandle
          key={position}
          position={position}
          className="size-2.5 rounded-xs border border-[var(--accent-9)] bg-bg"
        />
      ))}
    </>
  )
}

function EditableNode({ node }: { node: Box }) {
  // Handles only when this node is the whole selection
  const only = useSelection((s) => s.ids.length === 1 && s.ids[0] === node.id)
  return (
    <EftNode node={node} editable>
      {only ? <Handles /> : null}
    </EftNode>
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
    <Diagram.SelectionToolbar.Root
      aria-label="Selection actions"
      className="flex gap-1 rounded-md border border-border bg-bg p-1 shadow-md"
    >
      <Diagram.SelectionToolbar.Button
        className="rounded-sm px-2 py-1 text-sm hover:bg-bg-hover"
        onClick={() => diagram.fitView()}
      >
        Fit
      </Diagram.SelectionToolbar.Button>
      <Diagram.SelectionToolbar.Separator className="w-px bg-border" />
      <Diagram.SelectionToolbar.Button
        className="rounded-sm px-2 py-1 text-sm hover:bg-bg-hover"
        onClick={() => remove()}
      >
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
          <Grid />
          <EftEdges edges={edges} />
          <Diagram.Nodes>
            {nodes.map((node) => (
              <EditableNode key={node.id} node={node} />
            ))}
          </Diagram.Nodes>
          <Diagram.SelectionBox className="border border-[var(--accent-9)] bg-[var(--accent-9)]/10" />
          <SelectionActions />
        </Diagram.Viewport>
      </Diagram.Editor>
    </Diagram.Root>
  )
}

export const EftTestFlowEditable: Story = {
  render: () => <EditableEftFlow />,
}

// ---- System design: groups, smoothStep edges, 14 nodes

type Service = { id: string; text: string; x: number; y: number; group: string }

const groups = [
  { id: "clients", text: "Clients" },
  { id: "edge", text: "Edge" },
  { id: "services", text: "Services" },
  { id: "data", text: "Data" },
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
  { id: "monitor", text: "Monitoring", x: 640, y: 560, group: "" },
]

const links: [string, string][] = [
  ["web", "cdn"],
  ["web", "gateway"],
  ["mobile", "gateway"],
  ["cli", "gateway"],
  ["cdn", "blobs"],
  ["gateway", "auth"],
  ["gateway", "api"],
  ["gateway", "search"],
  ["api", "postgres"],
  ["api", "redis"],
  ["api", "queue"],
  ["queue", "sync"],
  ["sync", "postgres"],
  ["sync", "search"],
  ["auth", "redis"],
  ["api", "monitor"],
  ["sync", "monitor"],
]

const card =
  "grid h-[64px] w-[180px] place-content-center rounded-lg border border-border bg-bg-secondary px-3 text-center select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-9)] data-selected:ring-2 data-selected:ring-[var(--accent-9)]"

export const SystemDesign: Story = {
  render: () => (
    <Diagram.Root>
      <Diagram.Viewport aria-label="System design" defaultViewport="fit" className={frame}>
        <Diagram.Background variant="dots" className="text-border" />
        <Diagram.Edges>
          {links.map(([from, to]) => (
            <Diagram.Edge
              key={`${from}-${to}`}
              id={`${from}-${to}`}
              from={from}
              to={to}
              path={{ type: "smoothStep", radius: 8 }}
              markerEnd={markers.arrow()}
              className="text-text-secondary data-focused:text-[var(--accent-9)] data-selected:stroke-2 data-selected:text-[var(--accent-9)]"
            />
          ))}
        </Diagram.Edges>
        <Diagram.Nodes>
          {groups.map((group) => (
            <Diagram.Group
              key={group.id}
              id={group.id}
              label={group.text}
              padding={{ top: 44, right: 20, bottom: 20, left: 20 }}
              className="rounded-xl border border-dashed border-text-secondary data-selected:border-solid data-selected:border-[var(--accent-9)]"
            >
              <span className="absolute top-3 left-5 font-semibold text-text-secondary">
                {group.text}
              </span>
              {services
                .filter((s) => s.group === group.id)
                .map((s) => (
                  <Diagram.Node
                    key={s.id}
                    id={s.id}
                    label={s.text}
                    x={s.x}
                    y={s.y}
                    width={180}
                    height={64}
                    className={card}
                  >
                    {s.text}
                  </Diagram.Node>
                ))}
            </Diagram.Group>
          ))}
          {services
            .filter((s) => s.group === "")
            .map((s) => (
              <Diagram.Node
                key={s.id}
                id={s.id}
                label={s.text}
                x={s.x}
                y={s.y}
                width={180}
                height={64}
                className={card}
              >
                {s.text}
              </Diagram.Node>
            ))}
        </Diagram.Nodes>
      </Diagram.Viewport>
    </Diagram.Root>
  ),
}

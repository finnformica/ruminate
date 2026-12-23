// Ported from the docs site's whiteboard example (module 19619): a connector
// as a diagram edge (d3 ConnectorEdge), its label editor (d6 LabelEditor), its
// end handles (d9 EndHandles), the bend handle of a straight route (eb
// BendHandle), the segment handles of an elbow route (ec ElbowHandles), the
// arrow drawn by the arrow tool (cY DrawingArrow), the busy check eM, and the
// classes d4, d5, d7, d8, ed.
import { Diagram, isPoint, useDiagram } from "diagram-ui"
import type { EdgeRoute, PathHandleMove, PathHandleRemove, Point } from "diagram-ui"
import { useImperativeHandle, useRef, useState } from "react"
import type { KeyboardEvent, MouseEvent, Ref } from "react"
import {
  ELBOW_PATH,
  WEIGHTS,
  arcPath,
  arcSpan,
  bendFromDrag,
  bendOf,
  chordFrame,
  connectorStyle,
  labelClearance,
  newConnector,
  pathOf,
  pointAlongPolyline,
  segmentHandlePosition,
} from "../model/connectors"
import { connectorLookOf } from "../model/connect"
import type { Look } from "../model/connect"
import { KINDS, labelFontSizeOf } from "../model/kinds"
import type { Connector, ConnectorEnd, Item } from "../model/types"
import { MARKERS } from "./markers"
import { blurIntoStyleMenu, focusAndSelect, useIsAlone } from "./item-node"

/** The outline of a selected label (d4). */
const LABEL_RING = "outline-2 outline-offset-2 outline-board-blue"
/** A label's box (d5). */
const LABEL_CLASS = "rounded-sm px-1.5 text-center leading-snug font-medium text-landing-text"
/** The dashed blue extension from a free end to its item (d7). */
export const EXTENSION_CLASS =
  "[stroke-dasharray:4_4] stroke-board-blue stroke-1 [vector-effect:non-scaling-stroke]"
/** A round white handle with a blue border (d8). */
export const ROUND_HANDLE_CLASS =
  "size-(--handle) rounded-full border-[length:calc(var(--handle)/6)] border-board-blue bg-[#fff]"
/** A segment handle of an elbow route: a pill across its axis (ed). */
const SEGMENT_HANDLE_CLASS =
  "pointer-events-auto rounded-full border-[length:calc(var(--handle)/6)] border-[#fff] bg-board-blue before:absolute before:-inset-[calc(var(--handle)*0.4)] before:rounded-full before:content-[''] in-data-connecting:invisible data-active:bg-board-blue-dark data-[axis=y]:h-[calc(var(--handle)*0.75)] data-[axis=y]:w-[calc(var(--handle)*1.5)] data-[axis=y]:cursor-ns-resize data-[axis=x]:w-[calc(var(--handle)*0.75)] data-[axis=x]:h-[calc(var(--handle)*1.5)] data-[axis=x]:cursor-ew-resize"

/** Whether the viewport is mid-gesture: connecting, dragging, resizing or editing a path (eM). */
export function isViewportBusy(viewport: Element | null): boolean {
  return (
    !!viewport &&
    (viewport.matches("[data-connecting]") ||
      viewport.querySelector("[data-dragging], [data-resizing], [data-editing-path]") !== null)
  )
}

/** Where a label sits along its route and how much room it takes, for the handles to keep clear of. */
type LabelPlace = ReturnType<typeof labelClearance>

export interface ConnectorEdgeProps {
  connector: Connector
  /** The board's items by id, for the ends' names. */
  byId: Map<string, Item>
  /** Whether the label is being edited. */
  labelling: boolean
  onLabel: () => void
  /** `focus` says whether to put focus back on the connector. */
  onLabelSave: (text: string, focus: boolean) => void
  onLabelCancel: () => void
  onLabelMove: (position: { at: number; side: "left" | "on" | "right" }) => void
}

/** A connector as a diagram edge: its path, markers, handles and label (d3). */
export function ConnectorEdge({
  connector,
  byId,
  labelling,
  onLabel,
  onLabelSave,
  onLabelCancel,
  onLabelMove,
}: ConnectorEdgeProps) {
  const alone = useIsAlone(connector.id)
  const nameOf = (end: ConnectorEnd) => {
    if (isPoint(end)) return "a point"
    const item = byId.get(end)
    return item && (item.text || KINDS[item.kind].name)
  }
  const fromName = nameOf(connector.from)
  const toName = nameOf(connector.to)
  if (!fromName || !toName) return null
  const label = labelClearance(connector)
  return (
    <Diagram.Edge
      id={connector.id}
      from={connector.from}
      to={connector.to}
      {...(connector.fromAnchor ? { fromAnchor: connector.fromAnchor } : {})}
      {...(connector.toAnchor ? { toAnchor: connector.toAnchor } : {})}
      label={`Connector from ${fromName} to ${toName}${connector.label ? `, ${connector.label}` : ""}`}
      path={pathOf(connector)}
      markerStart={MARKERS[connector.start].spec?.[connector.weight]}
      markerEnd={MARKERS[connector.end].spec?.[connector.weight]}
      style={connectorStyle(connector)}
      draggable={isPoint(connector.from) || isPoint(connector.to)}
      className="outline-none data-draggable:[&_[data-diagram-edge-hit]]:cursor-move"
      onKeyDown={(event: KeyboardEvent<SVGGElement>) => {
        if (
          event.key === "F2" &&
          event.target === event.currentTarget &&
          !isViewportBusy(event.currentTarget.closest("[data-diagram-viewport]")) &&
          !event.currentTarget.hasAttribute("data-dragging")
        ) {
          event.preventDefault()
          onLabel()
        }
      }}
      onDoubleClick={(event: MouseEvent<SVGGElement>) => {
        event.stopPropagation()
        if (
          !(event.target as Element).closest(
            "[data-diagram-path-handle], [data-diagram-edge-handle], textarea",
          )
        )
          onLabel()
      }}
    >
      <Diagram.EdgePath />
      <Diagram.EdgePath
        markerStart={undefined}
        markerEnd={undefined}
        className="invisible [stroke-dasharray:none] stroke-1 [stroke:#3b8df5] [vector-effect:non-scaling-stroke] in-data-focused:visible in-data-reconnecting:hidden in-data-selected:visible in-data-selection-preview:visible"
      />
      <Diagram.EdgeExtension
        className={`${EXTENSION_CLASS} invisible data-focused:visible data-selected:visible data-selection-preview:visible`}
      />
      {labelling ? null : <EndHandles id={connector.id} />}
      {connector.route !== "straight" || labelling ? null : (
        <BendHandle id={connector.id} label={label} />
      )}
      {connector.route !== "elbow" || labelling ? null : (
        <ElbowHandles id={connector.id} label={label} />
      )}
      {connector.label || labelling ? (
        <Diagram.EdgeContent
          at={connector.labelAt ?? 0.5}
          side={connector.labelSide ?? "on"}
          onPositionChange={labelling ? undefined : onLabelMove}
          className="p-1.5 data-draggable:cursor-grab data-dragging:cursor-grabbing"
        >
          {labelling ? (
            <div
              className={`${LABEL_CLASS} ${LABEL_RING}`}
              style={{ fontSize: labelFontSizeOf(connector) }}
            >
              <LabelEditor
                text={connector.label ?? ""}
                onSave={onLabelSave}
                onCancel={onLabelCancel}
              />
            </div>
          ) : (
            <Diagram.EdgeLabel
              className={`block whitespace-pre-wrap ${LABEL_CLASS} ${alone ? LABEL_RING : ""}`}
              style={{ fontSize: labelFontSizeOf(connector) }}
            >
              {connector.label}
            </Diagram.EdgeLabel>
          )}
        </Diagram.EdgeContent>
      ) : null}
    </Diagram.Edge>
  )
}

interface LabelEditorProps {
  text: string
  onSave: (text: string, focus: boolean) => void
  onCancel: () => void
}

/** The textarea that edits a connector's label; it settles once, on Enter, Escape or blur (d6). */
function LabelEditor({ text, onSave, onCancel }: LabelEditorProps) {
  const settled = useRef(false)
  const once = (run: () => void) => {
    if (settled.current) return
    settled.current = true
    run()
  }
  return (
    <textarea
      aria-label="Label of connector"
      defaultValue={text}
      rows={1}
      ref={focusAndSelect}
      onBlur={(event) => {
        if (blurIntoStyleMenu(event)) return
        const value = event.target.value
        once(() => onSave(value, false))
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault()
          const value = event.currentTarget.value
          once(() => onSave(value, true))
        } else if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          once(onCancel)
        }
      }}
      placeholder="Label"
      className="block field-sizing-content resize-none bg-transparent text-center outline-none placeholder:opacity-45"
    />
  )
}

/** The handles on both ends of the one selected connector, to move an end (d9). */
function EndHandles({ id }: { id: string }) {
  return useIsAlone(id)
    ? (["from", "to"] as const).map((end) => (
        <Diagram.EdgeHandle key={end} end={end} className={`cursor-grab ${ROUND_HANDLE_CLASS}`} />
      ))
    : null
}

/** The handle in the middle of a straight route that bends it into an arc (eb). */
function BendHandle({ id, label }: { id: string; label: LabelPlace }) {
  const api = useDiagram()
  return useIsAlone(id) ? (
    <Diagram.EdgePathHandles>
      {() => (
        <Diagram.EdgePathHandle
          position={({ path, points }) => {
            const [first, last] = [points[0], points[points.length - 1]]
            if (!first || !last) return null
            // An end that sits inside a marker is moved onto the drawn path
            const onPath = (point: Point) => {
              const nearest = api.nearestOnEdge(id, point)
              return nearest && nearest.distance > WEIGHTS.thick.marker ? nearest.point : point
            }
            const { length, at } = arcSpan(points, bendOf(path), onPath(first), onPath(last))
            // Keep the handle clear of the label: step to the side of it that fits
            const labelOffset = label ? (label.at - 0.5) * length : 0
            const clear = (label?.clear ?? 0) + 12
            const reach = length / 2 - 12
            const shift =
              label && Math.abs(labelOffset) < clear
                ? ([
                    labelOffset + (labelOffset > 0 ? -1 : 1) * clear,
                    labelOffset + (labelOffset > 0 ? 1 : -1) * clear,
                  ].find((candidate) => Math.abs(candidate) <= reach) ?? 0)
                : 0
            return at(0.5 + (shift && shift / length))
          }}
          onMove={({ points, start, at }: PathHandleMove) => {
            const { locate } = chordFrame(points)
            const bend = bendFromDrag(points, { ahead: locate(start).ahead, out: locate(at).out })
            return arcPath(Math.abs(bend) < 0.03 ? 0 : bend)
          }}
          onRemove={() => arcPath(0)}
          className="pointer-events-auto size-[calc(var(--handle)*0.85)] cursor-move rounded-full before:absolute before:-inset-[calc(var(--handle)*0.5)] before:rounded-full before:content-[''] border-[length:calc(var(--handle)/6)] border-[#fff] bg-board-blue in-data-connecting:invisible"
        />
      )}
    </Diagram.EdgePathHandles>
  ) : null
}

/** A handle on each straight segment of an elbow route, to move it across its axis (ec). */
function ElbowHandles({ id, label }: { id: string; label: LabelPlace }) {
  return useIsAlone(id) ? (
    <Diagram.EdgePathHandles>
      {({ segments }: EdgeRoute) => {
        const corners = segments[0]
          ? [segments[0].start, ...segments.map((segment) => segment.end)]
          : []
        const placed = label && { ...label, at: pointAlongPolyline(corners, label.at) }
        return segments
          .filter((segment) => segment.axis && segment.length >= 24)
          .map((segment) => (
            <Diagram.PathSegmentHandle
              key={segment.key}
              segment={segment}
              position={segmentHandlePosition(segment, placed)}
              onRemove={({ path }: PathHandleRemove) =>
                path.type === "smoothStep" && path.points?.length ? ELBOW_PATH : null
              }
              className={SEGMENT_HANDLE_CLASS}
            />
          ))
      }}
    </Diagram.EdgePathHandles>
  ) : null
}

/** What the editor tells the drawing arrow: where to draw, and to clear. */
export interface DrawingArrowHandle {
  draw(from: Point, to: ConnectorEnd): void
  clear(): void
}

/** The arrow the arrow tool draws while the pointer is down, in the current look (cY). */
export function DrawingArrow({ ref, look }: { ref: Ref<DrawingArrowHandle>; look: Look }) {
  const [line, setLine] = useState<{ from: Point; to: ConnectorEnd } | null>(null)
  useImperativeHandle(
    ref,
    () => ({ draw: (from, to) => setLine({ from, to }), clear: () => setLine(null) }),
    [],
  )
  if (!line) return null
  const connector = newConnector("drawing", line.from, line.to, connectorLookOf(look, true))
  return (
    <Diagram.Edge
      id="drawing-arrow"
      from={connector.from}
      to={connector.to}
      path={pathOf(connector)}
      markerStart={MARKERS[connector.start].spec?.[connector.weight]}
      markerEnd={MARKERS[connector.end].spec?.[connector.weight]}
      style={connectorStyle(connector)}
      selectable={false}
      aria-hidden="true"
      className="pointer-events-none"
    >
      <Diagram.EdgePath />
      <Diagram.EdgeExtension className={EXTENSION_CLASS} />
    </Diagram.Edge>
  )
}

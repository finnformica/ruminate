// Ported from diagram-ui's docs-site bundle (module 12344). See README.md.
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { VISUALLY_HIDDEN_STYLE } from "./selection-box"
import { useEffectEvent } from "../compat/use-effect-event"
import type { BaseMessages } from "../editor/editor-messages"
import { itemAccessibleName, onNextFrame, timerAfter } from "../editor/node-drag-helpers"
import { EngineContext, GridSizeContext } from "../engine/contexts"
import { createEngine } from "../engine/engine"
import { DEFAULT_MESSAGES, POINT_END_MESSAGE, itemNameOf } from "../engine/messages"
import type { SelectionChange } from "../engine/selection-store"
import type { Announcer, Engine } from "../engine/types"
import type {
  FocusChangeReason,
  ItemId,
  Messages,
  NodeId,
  NodeSummary,
  PortId,
  PortSummary,
  SelectionChangeDetails,
  SelectionChangeReason,
} from "../types"

/** A diagram is read-only (navigable and selectable) unless a `Diagram.Editor` inside the Root adds editing. */
export interface RootProps {
  children: ReactNode
  // selection
  selection?: ItemId[]
  defaultSelection?: ItemId[]
  onSelectionChange?: (ids: ItemId[], details: SelectionChangeDetails) => void
  /** @default 'multiple' */
  selectionMode?: "multiple" | "single" | "none"
  // focus
  /**
   * The focused node, edge or port, or null when focus leaves the diagram, with what moved it:
   * `'keyboard'`, `'pointer'`, `'api'` or `'unmount'`.
   */
  onFocusChange?: (id: ItemId | null, details: { reason: FocusChangeReason }) => void
  // grid; also read by snapToGrid() from diagram-ui/modifiers
  /** @default 16 */
  gridSize?: number
  // i18n; the Root always renders the live region
  /** `shortcuts` may also be partial. */
  messages?: Partial<Omit<Messages, "shortcuts">> & { shortcuts?: Partial<Messages["shortcuts"]> }
}

interface AnnouncerOptions {
  write(text: string): void
  /** setTimeout returning its clear function; `timerAfter` by default (tests inject a fake). */
  setTimer?: typeof timerAfter
  /** `onNextFrame` by default. */
  nextFrame?: typeof onNextFrame
}

// Merges the app's `messages` over the defaults: shallow, with `shortcuts` merged one level deeper; undefined values are skipped
function mergeMessages(messages: RootProps["messages"]): BaseMessages {
  if (!messages) return DEFAULT_MESSAGES
  const { shortcuts, ...rest } = messages
  const merged: Record<string, unknown> = {
    ...DEFAULT_MESSAGES,
  }
  for (const [key, value] of Object.entries(rest)) if (undefined !== value) merged[key] = value
  const mergedShortcuts: Record<string, string | undefined> = {
    ...DEFAULT_MESSAGES.shortcuts,
  }
  merged.shortcuts = mergedShortcuts
  for (const [key, value] of Object.entries(shortcuts ?? {}))
    if (undefined !== value) mergedShortcuts[key] = value
  return merged as BaseMessages
}

// The announcer: a 150ms timer collects one pending message per kind (newest kind last) into one write; identical text is blanked and rewritten next frame so it is re-read; dispose stops everything
function createAnnouncer(options: AnnouncerOptions): Announcer {
  const setTimer = options.setTimer ?? timerAfter
  const nextFrame = options.nextFrame ?? onNextFrame
  const pending = new Map<string, string>()
  let cancelTimer: (() => void) | null = null
  let lastText = ""
  let disposed = false
  function flush() {
    cancelTimer = null
    if (disposed || 0 === pending.size) return
    const text = [...pending.values()].join(" ")
    pending.clear()
    if (text === lastText) {
      options.write("")
      nextFrame(() => {
        if (!disposed) options.write(text)
      })
    } else options.write(text)
    lastText = text
  }
  return {
    announce(channel, message) {
      if (!disposed && message) {
        pending.delete(channel)
        pending.set(channel, message)
        cancelTimer ??= setTimer(flush, 150)
      }
    },
    withdraw(channel) {
      pending.delete(channel)
    },
    dispose() {
      disposed = true
      cancelTimer?.()
      cancelTimer = null
      pending.clear()
    },
  }
}

// The announcement for a selection change: itemSelected / itemDeselected by label for a single add or remove, selectionCleared for none, otherwise selectionChanged with the count (always a count for navigation)
function selectionMessageOf(
  messages: BaseMessages,
  change: SelectionChange,
  nameOf: (id: ItemId) => string,
): string {
  const count = change.ids.length
  if (0 === count) return messages.selectionCleared
  if (change.navigation) return messages.selectionChanged(count)
  const [added] = change.added
  const [removed] = change.removed
  if (1 === change.added.length && 0 === change.removed.length && undefined !== added)
    return messages.itemSelected(nameOf(added), count)
  if (1 === change.removed.length && 0 === change.added.length && undefined !== removed)
    return messages.itemDeselected(nameOf(removed), count)
  return messages.selectionChanged(count)
}

// The focused node's summary: selected, nested (its children), outgoing/incoming edge counts, and the labels it connects to (a free end is `pointEnd`)
function nodeSummaryOf(
  store: Engine["store"],
  id: NodeId,
  selected: boolean,
  pointEnd: string = POINT_END_MESSAGE,
): NodeSummary {
  let outgoing = 0
  let incoming = 0
  const connectedTo: string[] = []
  const seen = new Set<ItemId | null>()
  for (const edgeId of store.edgesOf(id)) {
    const edge = store.getEdge(edgeId)
    if (!edge) continue
    if (edge.from === id) outgoing++
    if (edge.to === id) incoming++
    const other: ItemId | null = edge.from === id ? edge.to : edge.from
    if (other !== id && !seen.has(other)) {
      seen.add(other)
      connectedTo.push(null === other ? pointEnd : (store.getNode(other)?.label ?? other))
    }
  }
  return {
    selected,
    nested: store.childrenOf(id).size,
    outgoing,
    incoming,
    connectedTo,
  }
}

// The focused port's summary: its node's label, outgoing/incoming counts over its node's edges at this port, and the names of the other ends (portEnd naming through itemNameOf; a free end is `pointEnd`)
function portSummaryOf(
  store: Engine["store"],
  messages: BaseMessages,
  portId: PortId,
): PortSummary {
  const port = store.getPort(portId)
  const summary: PortSummary = {
    node: port ? (store.getNode(port.node)?.label ?? port.node) : "",
    outgoing: 0,
    incoming: 0,
    connectedTo: [],
  }
  if (!port) return summary
  const seen = new Set<ItemId | null>()
  for (const edgeId of store.edgesOf(port.node)) {
    const edge = store.getEdge(edgeId)
    if (!edge || (edge.fromPort !== portId && edge.toPort !== portId)) continue
    const outgoing = edge.fromPort === portId
    if (outgoing) summary.outgoing++
    else summary.incoming++
    const other: ItemId | null = outgoing ? (edge.toPort ?? edge.to) : (edge.fromPort ?? edge.from)
    if (other !== portId && !seen.has(other)) {
      seen.add(other)
      summary.connectedTo.push(
        null === other ? messages.pointEnd : itemNameOf(store, messages, other),
      )
    }
  }
  return summary
}

// Diagram.Root, L15686-15894: creates the engine once (with the initial selection and a `diagram-summary<useId>` id), merges `messages` over the defaults into engine.messages every render, pushes the selection options (controlled, mode, onChange -> onSelectionChange) and a controlled `selection` in a deps-less layout effect, builds the announcer and announces selection changes, tracks the focus reason with window-capture listeners, calls onFocusChange and writes the shared summary element; renders the engine and gridSize contexts around the children, then the polite live region and the hidden summary div.
export function Root({
  children,
  selection,
  defaultSelection,
  onSelectionChange,
  selectionMode = "multiple",
  onFocusChange,
  gridSize = 16,
  messages,
}: RootProps) {
  const summaryId = `diagram-summary${useId().replace(/[^\w-]/g, "")}`
  const [engine] = useState(() => createEngine(selection ?? defaultSelection ?? [], summaryId))
  const controlled = undefined !== selection
  const mergedMessages = useMemo(() => mergeMessages(messages), [messages])
  // TODO(port): the engine's slot is typed `Messages`, but the Root's object has no editor keys until Diagram.Editor's `editorMessagesOf` fills them
  engine.messages.current = mergedMessages as Messages
  useLayoutEffect(() => {
    engine.selection.setOptions({
      controlled,
      mode: selectionMode,
      onChange: (change: SelectionChange) =>
        onSelectionChange?.(change.ids, {
          // `request()` always names a reason; only a controlled `setValue` commits without one
          reason: change.reason as SelectionChangeReason,
          added: change.added,
          removed: change.removed,
        }),
    })
    if (selection) engine.selection.setValue(selection)
    engine.store.flush()
    engine.shortcuts.refresh()
  })
  const announcerRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const announcer = createAnnouncer({
      write(text) {
        if (announcerRef.current) announcerRef.current.textContent = text
      },
    })
    engine.announcer.current = announcer
    const unsubscribe = engine.selection.subscribeAll((change: SelectionChange) => {
      if ("unmount" !== change.reason)
        announcer.announce(
          "selection",
          selectionMessageOf(engine.messages.current, change, (id) =>
            itemAccessibleName(engine, id),
          ),
        )
    })
    return () => {
      unsubscribe()
      engine.announcer.current = null
      announcer.dispose()
    }
  }, [engine, announcerRef])
  const summaryRef = useRef<HTMLDivElement>(null)
  const focusChangeEvent = useEffectEvent((id: ItemId | null, reason: FocusChangeReason) =>
    onFocusChange?.(id, {
      reason,
    }),
  )
  useLayoutEffect(() => {
    const { focus, store, selection: selectionStore, focusReason } = engine
    let lastFocused: ItemId | null = null
    const update = () => {
      const focused: ItemId | null = focus.getFocused()
      if (focused !== lastFocused) {
        const unmounted = null !== lastFocused && null === focused && !store.has(lastFocused)
        lastFocused = focused
        focusChangeEvent(focused, unmounted ? "unmount" : focusReason.current)
      }
      if (null === focused || !summaryRef.current) return
      const { messages: liveMessages } = engine
      if (store.getNode(focused))
        summaryRef.current.textContent = liveMessages.current.nodeSummary(
          nodeSummaryOf(
            store,
            focused,
            selectionStore.isSelected(focused),
            liveMessages.current.pointEnd,
          ),
        )
      else if (store.getPort(focused))
        summaryRef.current.textContent = liveMessages.current.portSummary(
          portSummaryOf(store, liveMessages.current, focused),
        )
    }
    const onPointerDown = () => {
      focusReason.current = "pointer"
    }
    const onKeyDown = () => {
      focusReason.current = "keyboard"
    }
    window.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("keydown", onKeyDown, true)
    const unsubscribeFocus = focus.subscribeAll(update)
    const unsubscribeStore = store.subscribe(update)
    const unsubscribeSelection = selectionStore.subscribeAll(update)
    update()
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("keydown", onKeyDown, true)
      unsubscribeFocus()
      unsubscribeStore()
      unsubscribeSelection()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- focusChangeEvent is an effect event (stable)
  }, [engine, summaryRef])
  return (
    <EngineContext.Provider value={engine}>
      <GridSizeContext.Provider value={gridSize}>{children}</GridSizeContext.Provider>
      <div
        ref={announcerRef}
        aria-live="polite"
        aria-atomic="true"
        data-diagram-announcer=""
        style={VISUALLY_HIDDEN_STYLE}
      />
      <div ref={summaryRef} id={engine.summaryId} hidden data-diagram-summary="" />
    </EngineContext.Provider>
  )
}

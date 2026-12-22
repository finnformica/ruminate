// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
// Moving a Diagram.EdgeContent along its edge and to a side: by pointer on the
// content, or M on a focused edge with Tab, the arrow keys and S, committed
// through the content's `onPositionChange`.
import { CONTENT_SIDE_SIGN, signedSideDistance } from "../components/edge-content-placement"
import { CONTROL_SELECTOR, isItemOrContainer } from "../components/item-selectors"
import { selectionAfterClick } from "../engine/selection-utils"
import type { Engine } from "../engine/types"
import { closestPointOnPath, flattenSegments, pointDistance } from "../motion/path-geometry"
import type { EdgeContentPosition, EdgeId, Point, Segment } from "../types"
import { ARROW_ALONG_SIGN, CONTENT_SIDE_CYCLE } from "./edge-move-helpers"
import {
  diagramPointerTracker,
  markElementPending,
  nextFrame,
  onEscapeCapture,
  suppressNativeDrag,
} from "./editor-dom-utils"
import { editorMessagesOf } from "./editor-messages"
import type { EdgeContentEntry } from "../components/edge-cutout"
import type { ContentMoveHandler, EditorFrameRef, HandlerInstall } from "./editor-types"
import { itemAccessibleName } from "./node-drag-helpers"
import { isThenable } from "./thenable"

interface ContentMoveState {
  edge: EdgeId
  reason: "pointer" | "keyboard"
  entries: EdgeContentEntry[]
  /** Which entry the keys move (Tab cycles it). */
  index: number
  starts: Map<EdgeContentEntry, EdgeContentPosition>
  origin: Element | null
  off: (() => void) | null
  unpin: () => void
}

// The text of an element without the text of its controls, whitespace collapsed
function textWithoutControls(element: HTMLElement): string {
  let text = ""
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const control = node.parentElement?.closest(CONTROL_SELECTOR)
    if (!(control && element.contains(control))) text += node.textContent ?? ""
  }
  return text.replace(/\s+/g, " ").trim()
}

// The content's position after the pointer moved from `from` to `to`: `at` shifts by the distance along the path, the side by the signed distance from it (leaving a side needs 1.25 × the threshold more)
function positionAfterPointerMove(
  segments: Segment[],
  start: EdgeContentPosition,
  from: Point,
  to: Point,
  threshold: number,
): EdgeContentPosition {
  const fromOnPath = closestPointOnPath(segments, from)
  const toOnPath = closestPointOnPath(segments, to)
  if (!fromOnPath || !toOnPath) return start
  const at = Math.min(1, Math.max(0, start.at + toOnPath.at - fromOnPath.at))
  let distance = signedSideDistance(segments, to, toOnPath)
  const sign = CONTENT_SIDE_SIGN[start.side]
  if (sign !== 0 && sign * distance >= 0) {
    const startDistance = sign * signedSideDistance(segments, from, fromOnPath)
    distance += sign * Math.max(0, 1.25 * threshold - startDistance)
  }
  return Math.abs(distance) <= threshold
    ? { at, side: "on" }
    : { at, side: distance > 0 ? "left" : "right" }
}

// Length of a path's flattened polyline
function pathLength(segments: Segment[]): number {
  const points = flattenSegments(segments)
  let length = 0
  for (let index = 1; index < points.length; index++)
    length += pointDistance(points[index - 1], points[index])
  return length
}

// Installs the edge-content move handler: pointer drags on a content, M/Tab/arrows/S on a focused edge
export function installContentMove(
  engine: Engine,
  frame: EditorFrameRef,
): HandlerInstall<ContentMoveHandler> {
  const { store, culler, selection, interaction, viewport, edges, contents } = engine
  let active: ContentMoveState | null = null
  const positionOf = (entry: EdgeContentEntry): EdgeContentPosition =>
    entry.live ?? entry.props.current
  const isMovable = (entry: EdgeContentEntry): boolean =>
    entry.element.current !== null && entry.props.current.onPositionChange !== undefined
  const segmentsOf = (edgeId: EdgeId): Segment[] => edges.get(edgeId)?.segments ?? []

  function nameOf(entry: EdgeContentEntry): string {
    const element = entry.element.current
    return (
      element?.getAttribute("aria-label")?.trim() ||
      (element && textWithoutControls(element)) ||
      editorMessagesOf(engine.messages.current).edgeContent
    )
  }
  const positionText = (position: EdgeContentPosition): string =>
    editorMessagesOf(engine.messages.current).contentPosition(
      Math.round(100 * position.at),
      position.side,
    )

  function setLive(entry: EdgeContentEntry, position: EdgeContentPosition): void {
    entry.live = position
    entry.place()
  }
  function setDragging(entry: EdgeContentEntry | undefined, on: boolean): void {
    const element = entry?.element.current
    if (element) {
      if (on) element.setAttribute("data-dragging", "")
      else element.removeAttribute("data-dragging")
    }
  }

  function startMove(
    edgeId: EdgeId,
    reason: "pointer" | "keyboard",
    entries: EdgeContentEntry[],
    event: PointerEvent | KeyboardEvent,
  ): ContentMoveState {
    store.flush()
    const mode = selection.getMode()
    if (
      reason === "pointer" &&
      !selection.get().includes(edgeId) &&
      mode !== "none" &&
      selection.isSelectable(edgeId)
    ) {
      const extend = event.shiftKey || event.metaKey || event.ctrlKey
      selection.request(selectionAfterClick(selection.get(), edgeId, extend, mode), "pointer")
    }
    const state: ContentMoveState = {
      edge: edgeId,
      reason,
      entries,
      index: 0,
      starts: new Map(entries.map((entry) => [entry, positionOf(entry)])),
      origin: null,
      off: null,
      unpin: culler.pin(edgeId),
    }
    setDragging(entries[0], true)
    interaction.set("content", true)
    active = state
    return state
  }

  function endMove(state: ContentMoveState, commit: boolean): void {
    if (active !== state) return
    active = null
    state.off?.()
    for (const entry of state.entries) setDragging(entry, false)
    interaction.set("content", false)
    const changed = commit
      ? state.entries.filter((entry) => {
          const start = state.starts.get(entry)
          return (
            entry.live !== null &&
            start !== undefined &&
            (entry.live.at !== start.at || entry.live.side !== start.side)
          )
        })
      : []
    for (const entry of state.entries) {
      if (!changed.includes(entry)) {
        entry.live = null
        entry.place()
      }
    }
    if (!commit) {
      state.unpin()
      engine.announce("drag", editorMessagesOf(engine.messages.current).moveCanceled)
      return
    }
    const current = state.entries.slice(state.index, state.index + 1)
    const text = (changed.length > 0 ? changed : current)
      .map((entry) => {
        const { at, side } = positionOf(entry)
        return editorMessagesOf(engine.messages.current).contentMoved(
          nameOf(entry),
          Math.round(100 * at),
          side,
        )
      })
      .join(" ")
    engine.announce("drag", text)
    let remaining = changed.length
    const onSettled = (): void => {
      remaining -= 1
      if (remaining === 0) state.unpin()
    }
    if (remaining === 0) state.unpin()
    for (const entry of changed) commitEntry(entry, onSettled)
  }

  // Reports one content's new position; it keeps the live position until the props show it (or the Promise settles)
  function commitEntry(entry: EdgeContentEntry, done: () => void): void {
    const live = entry.live
    if (!live) {
      done()
      return
    }
    const restore = (): void =>
      nextFrame(() => {
        if (entry.live === live) {
          entry.live = null
          entry.place()
        }
        done()
      })
    let result: unknown
    try {
      result = entry.props.current.onPositionChange?.({ at: live.at, side: live.side })
    } finally {
      if (isThenable(result)) {
        const clearPending = markElementPending(entry.element.current)
        const settle = (): void => {
          clearPending()
          restore()
        }
        result.then(settle, settle)
      } else restore()
    }
  }

  // The movable content entry under a press, if the press is inside the container
  function pressedEntry(event: PointerEvent, container: HTMLElement): EdgeContentEntry | null {
    const target = event.target as Element | null
    const element = target?.closest?.("[data-diagram-edge-content]")
    if (!element || !container.contains(element)) return null
    const edgeId = element.getAttribute("data-diagram-edge-content")
    if (edgeId === null) return null
    for (const entry of contents.get(edgeId) ?? []) {
      if (entry.element.current === element) return isMovable(entry) ? entry : null
    }
    return null
  }

  // Tab: the next (or previous) content of the edge becomes the one the keys move
  function cycleEntry(state: ContentMoveState, backward: boolean): void {
    const count = state.entries.length
    setDragging(state.entries[state.index], false)
    state.index = (state.index + (backward ? count - 1 : 1)) % count
    const next = state.entries[state.index]
    if (next) {
      setDragging(next, true)
      engine.announce("drag", `${nameOf(next)}: ${positionText(positionOf(next))}`)
    }
  }

  // S cycles the side; an arrow moves the content one grid step along the path (four with Shift)
  function moveEntryByKey(
    state: ContentMoveState,
    entry: EdgeContentEntry,
    event: KeyboardEvent,
  ): void {
    const position = positionOf(entry)
    if (event.key === "s" || event.key === "S") {
      const side =
        CONTENT_SIDE_CYCLE[
          (CONTENT_SIDE_CYCLE.indexOf(position.side) + 1) % CONTENT_SIDE_CYCLE.length
        ] ?? "on"
      setLive(entry, { at: position.at, side })
    } else {
      const sign = ARROW_ALONG_SIGN[event.key]
      if (sign === undefined) return
      const distance = sign * frame.current.gridSize * (event.shiftKey ? 4 : 1)
      const segments = segmentsOf(state.edge)
      const length = pathLength(segments)
      setLive(entry, {
        at: length === 0 ? position.at : Math.min(1, Math.max(0, position.at + distance / length)),
        side: position.side,
      })
    }
    engine.announce("drag", positionText(positionOf(entry)))
  }

  // M on a focused edge starts moving its first movable content
  function startByKey(event: KeyboardEvent, container: HTMLElement): boolean {
    if (
      (event.key !== "m" && event.key !== "M") ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.repeat ||
      active
    )
      return false
    const target = event.target as Element
    if (
      target === container ||
      !isItemOrContainer(target, container) ||
      !target.matches("[data-diagram-edge]")
    )
      return false
    const edgeId = target.getAttribute("data-id")
    if (edgeId === null) return false
    const movable = [...(contents.get(edgeId) ?? [])].filter(isMovable)
    const first = movable[0]
    if (!first) return false
    event.preventDefault()
    startMove(edgeId, "keyboard", movable, event).origin = target
    const text = `${editorMessagesOf(engine.messages.current).contentMoveStarted(
      nameOf(first),
      itemAccessibleName(engine, edgeId),
    )} ${positionText(positionOf(first))}`
    engine.announce("drag", text)
    return true
  }

  return {
    handle: {
      claim(event, container) {
        if (active?.reason === "keyboard") endMove(active, false)
        if (event.button !== 0 || active || event.defaultPrevented || interaction.has("connect"))
          return null
        const entry = pressedEntry(event, container)
        if (!entry) return null
        const edgeId = entry.element.current?.getAttribute("data-diagram-edge-content")
        if (!edgeId) return null
        const pressAt = { x: event.clientX, y: event.clientY }
        const track = diagramPointerTracker(engine, event)
        let state: ContentMoveState | null = null
        let finished = false
        const releaseNativeDrag = suppressNativeDrag(() => state !== null)
        return {
          move(moveEvent) {
            if (finished) return false
            if (!state) {
              if (Math.hypot(moveEvent.clientX - pressAt.x, moveEvent.clientY - pressAt.y) <= 3)
                return false
              state = startMove(edgeId, "pointer", [entry], event)
              window.getSelection?.()?.removeAllRanges()
              const started = state
              started.off = onEscapeCapture(() => {
                finished = true
                releaseNativeDrag()
                endMove(started, false)
              })
            }
            if (active !== state) return false
            const start = state.starts.get(entry)
            if (!start) return false
            const threshold = 16 / viewport.get().zoom
            setLive(
              entry,
              positionAfterPointerMove(
                segmentsOf(edgeId),
                start,
                track.at,
                track(moveEvent).pointer,
                threshold,
              ),
            )
            return true
          },
          end(commit) {
            if (!finished) {
              finished = true
              releaseNativeDrag()
              if (state) endMove(state, commit)
            }
          },
        }
      },
      key(event, container) {
        const state = active
        if (state?.reason === "keyboard") {
          if (event.ctrlKey || event.metaKey || event.altKey || event.key === "?") return false
          event.preventDefault()
          const entry = state.entries[state.index]
          if (!entry) return true
          if (event.key === "Escape" || event.key === "Enter") endMove(state, event.key === "Enter")
          else if (event.key === "Tab") cycleEntry(state, event.shiftKey)
          else moveEntryByKey(state, entry, event)
          return true
        }
        return startByKey(event, container)
      },
      blur(element) {
        if (active?.reason === "keyboard" && element === active.origin) endMove(active, false)
      },
    },
    cancel() {
      if (active) endMove(active, false)
    },
  }
}

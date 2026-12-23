// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useLayoutEffect, type RefObject } from "react"
import { useEngine } from "../engine/contexts"
import type { Engine } from "../engine/types"
import type { ItemId, NodeId } from "../types"

/** An item's roving-focus state, as the engine's `focus` store reports it. */
interface ItemFocusState {
  /** The item is the one the diagram's Tab stop lands on. */
  tabStop: boolean
  focused: boolean
}

/** Which ends of an edge a state applies to. */
type EdgeEndsFlag = "from" | "to" | "both" | null

/** An edge's end state, as the engine's `ends` store reports it: which ends' nodes are selected or focused. */
export interface EdgeEndState {
  selected: EdgeEndsFlag
  focused: EdgeEndsFlag
}

/** The roving-focus attributes an item element carries. */
export interface ItemFocusAttrs {
  tabIndex: number
  "data-focused": "" | undefined
  "aria-describedby": string | undefined
}

/** The selection attributes an item element carries. */
export interface ItemSelectionAttrs {
  "data-selected": "" | undefined
  "aria-description": string | undefined
}

// tabIndex, data-focused and aria-describedby for an item's roving-focus state
function focusAttrsOf(
  state: ItemFocusState,
  describedBy: string | undefined,
  summaryId: string | null,
): ItemFocusAttrs {
  let describedByIds = describedBy
  if (state.focused && summaryId) {
    describedByIds = describedBy ? `${describedBy} ${summaryId}` : summaryId
  }
  return {
    tabIndex: state.tabStop ? 0 : -1,
    "data-focused": state.focused ? "" : undefined,
    "aria-describedby": describedByIds,
  }
}

// Writes the roving-focus attributes onto an element
function applyFocusAttrs(element: Element | null, attrs: ItemFocusAttrs): void {
  if (!element) return
  element.setAttribute("tabindex", String(attrs.tabIndex))
  if (attrs["data-focused"] === undefined) element.removeAttribute("data-focused")
  else element.setAttribute("data-focused", "")
  const describedBy = attrs["aria-describedby"]
  if (describedBy === undefined) element.removeAttribute("aria-describedby")
  else element.setAttribute("aria-describedby", describedBy)
}

// Hook: registers the item element, mirrors focus state to the DOM, returns the initial focus attributes
export function useItemFocusAttrs(
  name: string,
  id: ItemId,
  elementRef: RefObject<Element | null>,
  enabled: boolean,
  describedBy: string | undefined,
  describeWithSummary: boolean,
): ItemFocusAttrs {
  const { focus, items, summaryId }: Engine = useEngine(name)
  const summary: string | null = describeWithSummary ? summaryId : null
  useLayoutEffect(() => {
    const element = elementRef.current
    if (!enabled || !element) return
    applyFocusAttrs(element, focusAttrsOf(focus.getState(id), describedBy, summary))
    const unsubscribe = focus.subscribe(id, (state: ItemFocusState) =>
      applyFocusAttrs(element, focusAttrsOf(state, describedBy, summary)),
    )
    // TODO(port): items.register is typed for HTMLElement; an Edge registers its SVG <g>
    const unregister = items.register(id, element as HTMLElement)
    return () => {
      unsubscribe()
      unregister()
    }
  }, [focus, items, id, elementRef, enabled, summary, describedBy])
  return focusAttrsOf(focus.getState(id), describedBy, summary)
}

// Selects an item from the keyboard, extending in multi mode (shift), never a port
export function selectByKeyboard(
  engine: Engine,
  id: ItemId,
  extend: boolean,
  onlyWhenNothingSelected?: boolean,
): void {
  const { selection, store } = engine
  if (store.getPort(id) || !selection.isSelectable(id)) return
  if (onlyWhenNothingSelected && selection.get().length > 0) return
  const selected: ItemId[] = selection.get()
  const mode: string = selection.getMode()
  let next: ItemId[]
  if (mode === "none") next = selected
  else if (extend && mode !== "single") next = selected.includes(id) ? selected : [...selected, id]
  else next = [id]
  selection.request(next, "keyboard", true)
}

// The nearest ancestor (up to 64 levels) that passes the test; undefined when the item itself passes
function nearestAncestorPassing(
  id: NodeId,
  parentOf: (id: NodeId) => NodeId | undefined,
  passes: (id: NodeId) => boolean,
): NodeId | undefined {
  if (passes(id)) return
  let ancestor = parentOf(id)
  for (let depth = 0; ancestor !== undefined && depth <= 64; depth++) {
    if (passes(ancestor)) return ancestor
    ancestor = parentOf(ancestor)
  }
}

// The node itself if selectable, else its nearest selectable ancestor (up to 64 levels)
// TODO(port): the code returns undefined when the node itself is selectable, and only an
// ancestor's id when it is not; the summary above (from the naming pass) says otherwise. Kept as the code.
export function selectableAncestorOf(engine: Engine, id: NodeId): NodeId | undefined {
  const { store, selection } = engine
  if (store.getNode(id)) {
    return nearestAncestorPassing(
      id,
      (nodeId) => store.getNode(nodeId)?.parentId,
      selection.isSelectable,
    )
  }
}

// Curried predicate: a node has a selectable self or ancestor
export const isSelectableOrInSelectable =
  (engine: Engine) =>
  (id: NodeId): boolean =>
    selectableAncestorOf(engine, id) !== undefined

// Appends the 'selected' message to an aria-description when selected
function joinSelectedDescription(
  selected: boolean,
  description: string | undefined,
  selectedWord: string,
): string | undefined {
  if (!selected) return description
  return description ? `${description}, ${selectedWord}` : selectedWord
}

// Writes data-selected and aria-description onto an element
function applySelectionAttrs(
  element: Element | null,
  selected: boolean,
  description: string | undefined,
  selectedWord: string,
): void {
  if (!element) return
  if (selected) element.setAttribute("data-selected", "")
  else element.removeAttribute("data-selected")
  const fullDescription = joinSelectedDescription(selected, description, selectedWord)
  if (fullDescription === undefined) element.removeAttribute("aria-description")
  else element.setAttribute("aria-description", fullDescription)
}

// Writes data-end-selected and data-end-focused from the edge ends store state
export function applyEndStateAttrs(element: Element | null | undefined, state: EdgeEndState): void {
  const write = (name: string, value: string | null) => {
    if (value === null) element?.removeAttribute(name)
    else element?.setAttribute(name, value)
  }
  write("data-end-selected", state.selected)
  write("data-end-focused", state.focused)
}

// Hook: registers selectability, mirrors selected/preview/end state to the DOM, returns initial attributes
export function useItemSelectionAttrs(
  name: string,
  id: ItemId,
  selectable: boolean,
  elementRef: RefObject<Element | null>,
  enabled: boolean,
  description: string | undefined,
  ends?: Engine["ends"],
  container?: Element | null,
): ItemSelectionAttrs {
  const { selection, messages }: Engine = useEngine(name)
  useLayoutEffect(() => selection.setSelectable(id, selectable), [selection, id, selectable])
  useLayoutEffect(() => {
    if (!enabled) return
    applySelectionAttrs(
      elementRef.current,
      selection.isSelected(id),
      description,
      messages.current.selected,
    )
    const setPreviewed = (previewed: boolean) =>
      elementRef.current?.toggleAttribute("data-selection-preview", previewed)
    setPreviewed(selection.isPreviewed(id))
    const unsubscribeSelected = selection.subscribe(id, (selected: boolean) =>
      applySelectionAttrs(elementRef.current, selected, description, messages.current.selected),
    )
    const unsubscribePreview = selection.subscribePreview(id, setPreviewed)
    if (ends) applyEndStateAttrs(elementRef.current, ends.getState(id))
    const unsubscribeEnds = ends?.subscribe(id, (state: EdgeEndState) =>
      applyEndStateAttrs(elementRef.current, state),
    )
    return () => {
      unsubscribeSelected()
      unsubscribePreview()
      unsubscribeEnds?.()
    }
  }, [selection, messages, id, elementRef, enabled, description, ends, container])
  const selected: boolean = selection.isSelected(id)
  return {
    "data-selected": selected ? "" : undefined,
    "aria-description": joinSelectedDescription(selected, description, messages.current.selected),
  }
}

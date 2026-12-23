// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useLayoutEffect, type RefObject } from "react"
import { applyEndStateAttrs } from "./item-state-attrs"
import type { EdgeGeometry, EdgeGeometryStore } from "../engine/edge-geometry-store"
import type { Engine } from "../engine/types"
import type { EdgeId } from "../types"

/** The CSS transition variables read from an edge's element. */
export interface TransitionVars {
  duration?: string
  easing?: string
}

// Reads --diagram-transition-duration/easing from an element's computed style
export function transitionVarsOf(element: Element | null): TransitionVars {
  if (!element) return {}
  const style = getComputedStyle(element)
  return {
    duration: style.getPropertyValue("--diagram-transition-duration"),
    easing: style.getPropertyValue("--diagram-transition-easing"),
  }
}

// Hook: subscribes to an edge's geometry in the edges store while enabled
export function useEdgeGeometrySubscription(
  edges: EdgeGeometryStore,
  id: EdgeId,
  enabled: boolean,
  onGeometry: (geometry: EdgeGeometry) => void,
  dependency?: unknown,
): void {
  useLayoutEffect(
    () => {
      if (enabled) {
        return edges.subscribe(id, (geometry) => {
          if (geometry) onGeometry(geometry)
        })
      }
    },
    // The listener is read once per subscription, as the original did; `dependency` re-subscribes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [edges, id, enabled, dependency],
  )
}

// Sets an empty attribute or removes it
function toggleBooleanAttr(element: Element, name: string, present: boolean): void {
  if (present) element.setAttribute(name, "")
  else element.removeAttribute(name)
}

// Hook: mirrors an edge's selected, focused, selection-preview and end state attributes onto a detached element
export function useMirroredEdgeState(
  selection: Engine["selection"],
  focus: Engine["focus"],
  ends: Engine["ends"],
  id: EdgeId,
  elementRef: RefObject<Element | null>,
  container: Element | null,
): void {
  useLayoutEffect(() => {
    const element = elementRef.current
    if (!container || !element) return
    const setSelected = (selected: boolean) => toggleBooleanAttr(element, "data-selected", selected)
    const setPreviewed = (previewed: boolean) =>
      toggleBooleanAttr(element, "data-selection-preview", previewed)
    setSelected(selection.isSelected(id))
    toggleBooleanAttr(element, "data-focused", focus.getState(id).focused)
    setPreviewed(selection.isPreviewed(id))
    applyEndStateAttrs(element, ends.getState(id))
    const unsubscribeSelected = selection.subscribe(id, setSelected)
    const unsubscribeFocus = focus.subscribe(id, (state: { focused: boolean }) =>
      toggleBooleanAttr(element, "data-focused", state.focused),
    )
    const unsubscribePreview = selection.subscribePreview(id, setPreviewed)
    const unsubscribeEnds = ends.subscribe(id, (state: Parameters<typeof applyEndStateAttrs>[1]) =>
      applyEndStateAttrs(element, state),
    )
    return () => {
      unsubscribeSelected()
      unsubscribeFocus()
      unsubscribePreview()
      unsubscribeEnds()
    }
  }, [selection, focus, ends, id, elementRef, container])
}

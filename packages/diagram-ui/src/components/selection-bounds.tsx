// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { useContext, useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react"
import { withRef } from "../compat/with-ref"
import { withoutDescendants } from "../editor/resize-math"
import {
  EditorContext,
  InsideViewportContext,
  ParentNodeContext,
  useEngine,
} from "../engine/contexts"
import { boundsOfItems } from "../engine/item-bounds"
import { useMergedRefs } from "../engine/react-utils"
import type { NodeId } from "../types"
import { InsideSelectionBoundsContext } from "./resize-handle"
import { Slot } from "./slot"

/**
 * A box the library places around the selected nodes, in diagram coordinates, for resizing them
 * together: put `Diagram.ResizeHandle`s in it. It has `data-state="open"` while two or more
 * top-level nodes are selected (`"closed"`, and hidden, otherwise), `data-disabled` when one of
 * them isn't `resizable`, and `data-resizing` while it resizes. It's `aria-hidden`.
 */
export interface SelectionBoundsProps extends ComponentPropsWithoutRef<"div"> {
  asChild?: boolean
}

/** What this component reads from the Editor's context. TODO(port): import the Editor's own type once it is exported. */
interface SelectionBoundsEditor {
  enabled: boolean
  resize: boolean
  /** The resizable node ids; adding or removing one notifies `resizableChanges`. */
  resizable: Set<NodeId>
  resizableChanges: Set<() => void>
  /** The mounted SelectionBounds elements, for `data-resizing`. */
  selectionBounds: Set<HTMLElement>
}

// 'Diagram.SelectionBounds' display name
const SELECTION_BOUNDS_NAME = "Diagram.SelectionBounds"

// The Diagram.SelectionBounds component: a box drawn around two or more selected top-level nodes, kept in step with selection/store/motion/edges outside React, data-state and data-disabled
export const SelectionBounds = withRef<HTMLDivElement, SelectionBoundsProps>(
  SELECTION_BOUNDS_NAME,
  function SelectionBounds({ ref, asChild = false, style, children, ...rest }) {
    const engine = useEngine(SELECTION_BOUNDS_NAME)
    if (!useContext(InsideViewportContext)) {
      throw Error(`[diagram-ui] ${SELECTION_BOUNDS_NAME} must be rendered inside Diagram.Viewport.`)
    }
    const editor = useContext(EditorContext) as SelectionBoundsEditor | null
    // TODO(port): the bundle reads the parent node context and discards it; probably a development-only check whose body was stripped
    useContext(ParentNodeContext)
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    const active = !!editor && editor.enabled && editor.resize
    useLayoutEffect(() => {
      const element = elementRef.current
      if (!element || !editor) return
      const { selection, store, motion, edges } = engine
      // The selected top-level nodes, their descendants (to depth 64) and their ancestors: whose motion moves the box
      let watched = new Set<NodeId>()
      let scheduled = false
      let disposed = false
      const draw = () => {
        scheduled = false
        const topLevel: NodeId[] = active ? withoutDescendants(store, selection.get()) : []
        const bounds = topLevel.length >= 2 ? boundsOfItems(topLevel, edges, store) : null
        if (!bounds) {
          element.style.display = "none"
          element.setAttribute("data-state", "closed")
          element.removeAttribute("data-disabled")
          return
        }
        element.style.display = ""
        element.style.translate = `${bounds.x}px ${bounds.y}px`
        element.style.width = `${bounds.width}px`
        element.style.height = `${bounds.height}px`
        element.setAttribute("data-state", "open")
        if (topLevel.every((id) => editor.resizable.has(id)))
          element.removeAttribute("data-disabled")
        else element.setAttribute("data-disabled", "")
      }
      const scheduleDraw = () => {
        if (scheduled || disposed) return
        scheduled = true
        queueMicrotask(() => {
          if (scheduled && !disposed) draw()
        })
      }
      const collectWatched = () => {
        watched = new Set()
        if (!active) return
        const addSubtree = (id: NodeId, depth: number) => {
          watched.add(id)
          if (depth < 64) for (const child of store.childrenOf(id)) addSubtree(child, depth + 1)
        }
        for (const id of withoutDescendants(store, selection.get())) {
          addSubtree(id, 0)
          let parent: NodeId | undefined = store.getNode(id)?.parentId
          for (let depth = 0; parent !== undefined && depth < 64; depth++) {
            watched.add(parent)
            parent = store.getNode(parent)?.parentId
          }
        }
      }
      const recollectAndDraw = () => {
        collectWatched()
        draw()
      }
      recollectAndDraw()
      editor.selectionBounds.add(element)
      editor.resizableChanges.add(scheduleDraw)
      const unsubscribes: (() => void)[] = [
        selection.subscribeAll(recollectAndDraw),
        store.subscribe(recollectAndDraw),
        motion.subscribeAll((id: NodeId) => {
          if (watched.has(id)) scheduleDraw()
        }),
        edges.subscribeChanges(scheduleDraw),
        () => editor.resizableChanges.delete(scheduleDraw),
      ]
      return () => {
        disposed = true
        editor.selectionBounds.delete(element)
        for (const unsubscribe of unsubscribes) unsubscribe()
      }
    }, [engine, editor, elementRef, active])
    const Component = asChild ? Slot : "div"
    return (
      <InsideSelectionBoundsContext.Provider value>
        <Component
          ref={mergedRef}
          aria-hidden
          data-diagram-selection-bounds=""
          data-state="closed"
          {...rest}
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            boxSizing: "border-box",
            pointerEvents: "none",
            zIndex: 0x7fffffff,
            display: "none",
            ...style,
          }}
        >
          {children}
        </Component>
      </InsideSelectionBoundsContext.Provider>
    )
  },
)

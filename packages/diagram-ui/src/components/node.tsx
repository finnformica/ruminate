// Ported from diagram-ui's docs-site bundle (module 3665). See README.md.
import {
  memo,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type RefObject,
} from "react"
import { transitionVarsOf } from "./edge-dom-hooks"
import { useItemFocusAttrs, useItemSelectionAttrs } from "./item-state-attrs"
import { lerpNumber, translateOf, useSweepPorts } from "./node-shared"
import { Slot, type AsChild } from "./slot"
import { withRef } from "../compat/with-ref"
import {
  EditorContext,
  InsideNodesContext,
  ParentNodeContext,
  ParentOffsetContext,
  offsetWithinGroup,
  useEngine,
  type ParentOffset,
} from "../engine/contexts"
import { memoComparator } from "../engine/memo-compare"
import { useMergedRefs } from "../engine/react-utils"
import type { Engine } from "../engine/types"
import type { LiveOverride } from "../geometry/live-geometry"
import { normalizeInsets } from "../motion/geometry"
import { defaultAnimationEnv, runTransition } from "../motion/transitions"
import type { Insets, NodeId, ShapeSpec, Transition } from "../types"
import { isNumberKind } from "../util/number-guards"

export interface NodeProps extends Omit<ComponentPropsWithoutRef<"div">, "draggable">, AsChild {
  id: NodeId
  /**
   * The node's name, required: announcements, edge names ("Connection from A to B"), the node
   * summary and `snapshot()` use it, and it's the element's accessible name. `aria-label` or
   * `aria-labelledby` override only what assistive technology hears on the element itself.
   */
  label: string
  /** Its position, relative to its nearest ancestor that isn't a `Diagram.Group`. */
  x: number
  y: number
  /** Omit both for auto-sizing: rendered and measured once, then culled normally. */
  width?: number
  height?: number
  /** @default rect() */
  shape?: ShapeSpec
  /** Room inside the node's edges where its nested nodes start. @default 0 */
  insets?: number | { top?: number; right?: number; bottom?: number; left?: number }
  /** `false` opts it out of selection. @default true */
  selectable?: boolean
  /** Whether users can move the node, inside a `Diagram.Editor`. @default false */
  draggable?: boolean
  /** Whether users can resize the node, inside a `Diagram.Editor` with `onNodeResizeEnd`. @default false */
  resizable?: boolean
  /** Stacking against every node and edge in the Viewport. @default 0 */
  zIndex?: number
  /** Focus this node when it first mounts, even off-screen (it's revealed). */
  autoFocus?: boolean
  /** Animates changes to `x`, `y`, `width` and `height` from where the node is on screen. */
  transition?: Transition
}

/** A registry of node ids the editor keeps (its draggable/resizable sets). */
interface NodeIdRegistry {
  add(id: NodeId): unknown
  delete(id: NodeId): unknown
}
/** The editor's record of which axes of a resizable node are auto-sized. */
interface AutoSizeRegistry {
  set(id: NodeId, axes: { width: boolean; height: boolean }): unknown
  delete(id: NodeId): unknown
}
/** The geometry a Node hands its lifecycle hook: its props' box and the parent offset it is measured from. */
interface NodeBox {
  x: number
  y: number
  width: number | undefined
  height: number | undefined
  offset: ParentOffset
}
/** A node's live position (and size) while a transition moves it: the motion store's override, marked `transition`. */
interface MotionFrame extends LiveOverride {
  transition?: boolean
}
/** What the store is told about a node: its props' geometry, before the measured size fills in a missing dimension. */
interface NodeRecord {
  x: number
  y: number
  width: number | undefined
  height: number | undefined
  shape: ShapeSpec
  label: string
  parentId: NodeId | undefined
  insets: Insets
}
type NodeRegistration = ReturnType<Engine["store"]["registerNode"]>

interface NodeLifecycleInput {
  store: Engine["store"]
  motion: Engine["motion"]
  groups: Engine["groups"]
  id: NodeId
  box: NodeBox
  shape: ShapeSpec
  label: string
  parentId: NodeId | undefined
  insets: Insets
  element: RefObject<HTMLDivElement>
  visible: boolean
  autoSized: boolean
  draggables: NodeIdRegistry | undefined
  draggable: boolean
  resizables: NodeIdRegistry | undefined
  resizable: boolean
  autoSizes: AutoSizeRegistry | undefined
  transition: Transition | undefined
  /** The editor's check that a prop change is a drop landing (then the node is not animated). */
  dropArrived: Engine["dropArrived"]
}

// The Node's default `shape` prop: { kind: 'rect' }
const DEFAULT_NODE_SHAPE: ShapeSpec = {
  kind: "rect",
}
// { display: 'none' }: style merged onto a culled node that still has children to render
const HIDDEN_NODE_STYLE: CSSProperties = {
  display: "none",
}

// The Diagram.Node component (memo with a shape/insets-aware comparator): registers the node, keeps its DOM translate/size in step with motion and group offsets, culls, exposes role=group aria-roledescription=node
export const Node = memo(
  withRef<HTMLDivElement, NodeProps>("Diagram.Node", function Node({ ref, ...props }) {
    const {
      id,
      label,
      x,
      y,
      width,
      height,
      shape = DEFAULT_NODE_SHAPE,
      insets,
      asChild = false,
      zIndex,
      selectable = true,
      draggable = false,
      resizable = false,
      autoFocus = false,
      transition,
      style,
      children,
      ...rest
    } = props
    const checkedWidth = checkNodeSize(width, "width", id)
    const checkedHeight = checkNodeSize(height, "height", id)
    const engine = useEngine("Diagram.Node")
    const { store, culler, motion, groups } = engine
    const parentId: NodeId | undefined = useContext(ParentNodeContext)
    const parentOffset: ParentOffset = useContext(ParentOffsetContext)
    const normalizedInsets: Insets = normalizeInsets(insets, "")
    const childOffset = useMemo(
      () => ({
        x: normalizedInsets.left,
        y: normalizedInsets.top,
      }),
      [normalizedInsets.left, normalizedInsets.top],
    )
    const editor = useContext(EditorContext)
    const insideNodes: boolean = useContext(InsideNodesContext)
    if (undefined === parentId && !insideNodes)
      throw Error(
        "[diagram-ui] Diagram.Node must be rendered inside Diagram.Nodes or another Diagram.Node.",
      )
    const elementRef = useRef<HTMLDivElement>(null)
    const mergedRef = useMergedRefs(ref, elementRef)
    const subscribeVisibility = useCallback(
      (listener: () => void) => culler.subscribe(id, listener),
      [culler, id],
    )
    const visible: boolean = useSyncExternalStore(
      subscribeVisibility,
      () => culler.isVisible(id),
      () => true,
    )
    useNodeLifecycle({
      store,
      motion,
      groups,
      id,
      box: {
        x,
        y,
        width: checkedWidth,
        height: checkedHeight,
        offset: parentOffset,
      },
      shape,
      label,
      parentId,
      insets: normalizedInsets,
      element: elementRef,
      visible,
      autoSized: undefined === checkedWidth || undefined === checkedHeight,
      draggables: editor?.draggable,
      draggable,
      resizables: editor?.resizable,
      resizable,
      autoSizes: editor?.autoSize,
      transition,
      dropArrived: engine.dropArrived,
    })
    const selectionAttrs = useItemSelectionAttrs(
      "Diagram.Node",
      id,
      selectable,
      elementRef,
      visible,
      rest["aria-description"],
    )
    const focusAttrs = useItemFocusAttrs(
      "Diagram.Node",
      id,
      elementRef,
      visible,
      rest["aria-describedby"],
      true,
    )
    useSweepPorts(store, id, visible)
    const focusItem = engine.focusItem
    useLayoutEffect(() => {
      if (autoFocus) focusItem(id)
      // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on mount, as the bundle does
    }, [])
    const hiddenWithChildren = !visible && store.childrenOf(id).size > 0
    if (!visible && !hiddenWithChildren) return null
    const Component = asChild ? Slot : "div"
    const groupOffset = offsetWithinGroup(groups, parentOffset)
    const nodeStyle: CSSProperties = {
      position: "absolute",
      left: 0,
      top: 0,
      translate: translateOf({
        x: x + groupOffset.x,
        y: y + groupOffset.y,
      }),
      width: checkedWidth,
      height: checkedHeight,
      zIndex,
      ...style,
      ...(hiddenWithChildren ? HIDDEN_NODE_STYLE : undefined),
    }
    return (
      <ParentNodeContext.Provider value={id}>
        <ParentOffsetContext.Provider value={childOffset}>
          <Component
            ref={mergedRef}
            role="group"
            aria-roledescription="node"
            aria-label={rest["aria-labelledby"] ? undefined : label}
            data-id={id}
            data-diagram-node=""
            data-draggable={draggable && editor?.enabled ? "" : undefined}
            data-resizable={resizable && editor?.enabled && editor.resize ? "" : undefined}
            {...rest}
            {...selectionAttrs}
            {...focusAttrs}
            style={nodeStyle}
          >
            {children}
          </Component>
        </ParentOffsetContext.Provider>
      </ParentNodeContext.Provider>
    )
  }),
  memoComparator("Diagram.Node", ["shape", "insets"]),
)

// The Node's lifecycle (inlined by the minifier): registers it in the store, joins the editor's registries, measures an auto-sized node, writes its translate/size from the motion and groups stores, and animates prop changes with `transition`.
function useNodeLifecycle(input: NodeLifecycleInput): void {
  const { store, motion, groups, id, box, shape, label, parentId, insets, element, visible } = input
  const { draggables, draggable, resizables, resizable, autoSizes } = input
  const { x, y, width, height } = box
  const widthAuto = undefined === width
  const heightAuto = undefined === height
  const measure = visible && input.autoSized
  const registrationRef = useRef<NodeRegistration | null>(null)
  const measuredRef = useRef<{ width: number; height: number } | null>(null)
  const transitionRef = useRef<{ stop(): void } | null>(null)
  const boxRef = useRef<NodeBox>(box)
  const previousBoxRef = useRef<NodeBox>(box)
  const recordRef = useRef<NodeRecord | null>(null)
  const withMeasuredSize = (record: NodeRecord): NodeRecord => ({
    ...record,
    width: record.width ?? measuredRef.current?.width,
    height: record.height ?? measuredRef.current?.height,
  })
  const applyFrame = (node: HTMLElement, frame: LiveOverride | null | undefined) => {
    const position = frame ?? boxRef.current
    const groupOffset = offsetWithinGroup(groups, boxRef.current.offset)
    node.style.translate = translateOf({
      x: position.x + groupOffset.x,
      y: position.y + groupOffset.y,
    })
    const frameWidth = frame?.width ?? boxRef.current.width
    const frameHeight = frame?.height ?? boxRef.current.height
    node.style.width = undefined === frameWidth ? "" : `${frameWidth}px`
    node.style.height = undefined === frameHeight ? "" : `${frameHeight}px`
  }
  useLayoutEffect(() => {
    recordRef.current = {
      x,
      y,
      width,
      height,
      shape,
      label,
      parentId,
      insets,
    }
    const registration = store.registerNode(id, withMeasuredSize(recordRef.current))
    registrationRef.current = registration
    return () => {
      registration.unregister()
      if (registrationRef.current === registration) registrationRef.current = null
      transitionRef.current?.stop()
      transitionRef.current = null
      motion.set(id, undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- registers once per store/id; the record is kept fresh by the effect below
  }, [store, motion, id])
  useLayoutEffect(() => {
    const dragRegistry = draggables && draggable ? draggables : null
    const resizeRegistry = resizables && resizable ? resizables : null
    if (!dragRegistry && !resizeRegistry) return
    const autoSizeRegistry = resizeRegistry && (widthAuto || heightAuto) ? autoSizes : undefined
    dragRegistry?.add(id)
    resizeRegistry?.add(id)
    autoSizeRegistry?.set(id, {
      width: widthAuto,
      height: heightAuto,
    })
    return () => {
      dragRegistry?.delete(id)
      resizeRegistry?.delete(id)
      autoSizeRegistry?.delete(id)
    }
  }, [draggables, resizables, autoSizes, id, draggable, resizable, widthAuto, heightAuto])
  useLayoutEffect(() => {
    recordRef.current = {
      x,
      y,
      width,
      height,
      shape,
      label,
      parentId,
      insets,
    }
    registrationRef.current?.update(withMeasuredSize(recordRef.current))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the record's fields are the deps
  }, [x, y, width, height, shape, label, parentId, insets])
  useLayoutEffect(() => {
    const node = element.current
    if (!measure || !node) return
    const readSize = () => {
      const size = {
        width: node.offsetWidth,
        height: node.offsetHeight,
      }
      const previous = measuredRef.current
      if (!previous || previous.width !== size.width || previous.height !== size.height) {
        measuredRef.current = size
        if (recordRef.current) registrationRef.current?.update(withMeasuredSize(recordRef.current))
      }
    }
    readSize()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(readSize)
    observer?.observe(node)
    return () => observer?.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-measures when the element or the auto-size flag changes
  }, [element, measure])
  useLayoutEffect(() => {
    boxRef.current = box
    const frame = motion.get(id)
    if ((frame || undefined !== box.offset.group) && element.current)
      applyFrame(element.current, frame)
  })
  const groupId = box.offset.group
  useLayoutEffect(() => {
    if (!visible) return
    const unsubscribeMotion = motion.subscribe(id, (frame: LiveOverride | null | undefined) => {
      if (element.current) applyFrame(element.current, frame)
    })
    const unsubscribeGroup =
      undefined === groupId
        ? undefined
        : groups.subscribe(groupId, () => {
            if (element.current) applyFrame(element.current, motion.get(id))
          })
    return () => {
      unsubscribeMotion()
      unsubscribeGroup?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applyFrame reads refs only
  }, [motion, groups, groupId, id, visible, element])
  useLayoutEffect(() => {
    const previous = previousBoxRef.current
    previousBoxRef.current = box
    if (
      previous.x === x &&
      previous.y === y &&
      previous.width === width &&
      previous.height === height
    )
      return
    transitionRef.current?.stop()
    transitionRef.current = null
    const { transition, dropArrived } = input
    if (
      dropArrived.current?.(id, {
        x,
        y,
        width,
        height,
      })
    )
      return
    const frame = motion.get(id)
    const start = {
      x: frame?.x ?? previous.x,
      y: frame?.y ?? previous.y,
      width: frame?.width ?? previous.width,
      height: frame?.height ?? previous.height,
    }
    const { width: startWidth, height: startHeight } = start
    // Size animates between fixed sizes only
    const sizeRange =
      undefined !== startWidth &&
      undefined !== startHeight &&
      undefined !== width &&
      undefined !== height
        ? { fromWidth: startWidth, fromHeight: startHeight, toWidth: width, toHeight: height }
        : null
    const frameAt = (t: number): MotionFrame => {
      const position = {
        x: lerpNumber(start.x, x, t),
        y: lerpNumber(start.y, y, t),
        transition: true,
      }
      return sizeRange
        ? {
            ...position,
            width: lerpNumber(sizeRange.fromWidth, sizeRange.toWidth, t),
            height: lerpNumber(sizeRange.fromHeight, sizeRange.toHeight, t),
          }
        : position
    }
    const running = transition
      ? runTransition(
          transition,
          0,
          1,
          (t: number) => motion.set(id, frameAt(t)),
          () => {
            transitionRef.current = null
            motion.set(id, undefined)
          },
          defaultAnimationEnv,
          () => transitionVarsOf(element.current),
        )
      : null
    if (running) {
      transitionRef.current = running
      motion.set(id, frameAt(0))
    } else if (frame) motion.set(id, undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- animates only when the box changes
  }, [x, y, width, height])
}

// Returns the width/height prop as is after a dev-only nonNegative check (the dimension name and node id arguments are unused after minification)
function checkNodeSize(
  value: number | undefined,
  _dimension: "width" | "height",
  _id: NodeId,
): number | undefined {
  if (undefined === value || isNumberKind(value, "nonNegative")) return value
  return undefined
}

// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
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
import { useItemFocusAttrs, useItemSelectionAttrs } from "./item-state-attrs"
import {
  GROUP_RECT_SHAPE,
  isRegisteredWithoutBounds,
  translateOf,
  useSweepPorts,
} from "./node-shared"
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
import type { Insets, NodeId, Point, Rect } from "../types"

export interface GroupProps extends Omit<ComponentPropsWithoutRef<"div">, "draggable">, AsChild {
  id: NodeId
  /**
   * The group's name, required: announcements, edge names, the node summary and `snapshot()` use
   * it, and it's the element's accessible name, as a node's `label` is.
   */
  label: string
  /** Room around the members inside the group's box. @default 0 */
  padding?: number | { top?: number; right?: number; bottom?: number; left?: number }
  /** `false` opts it out of selection. @default true */
  selectable?: boolean
  /** Whether users can move the group, and so its members, inside a `Diagram.Editor`. @default false */
  draggable?: boolean
  /** Whether users can resize the group inside a `Diagram.Editor` with `onNodeResizeEnd`. @default false */
  resizable?: boolean
}

/** A registry of node ids the editor keeps (its draggable/resizable sets). */
interface NodeIdRegistry {
  add(id: NodeId): unknown
  delete(id: NodeId): unknown
}
type NodeRegistration = ReturnType<Engine["store"]["registerNode"]>

interface GroupLifecycleInput {
  store: Engine["store"]
  motion: Engine["motion"]
  groups: Engine["groups"]
  id: NodeId
  label: string
  parentId: NodeId | undefined
  parentOffset: ParentOffset
  padding: Insets
  element: RefObject<HTMLDivElement>
  visibility: CSSProperties["visibility"]
  visible: boolean
  draggables: NodeIdRegistry | undefined
  draggable: boolean
  resizables: NodeIdRegistry | undefined
  resizable: boolean
}

// { display: "none" }: applied to a culled Group that still has children.
const DISPLAY_NONE_STYLE: CSSProperties = {
  display: "none",
}

// Diagram.Group: a node with no box of its own, sized by the store to its members plus padding; registers as a group node, keeps its translate/size/visibility in step with the groups and motion stores, culls, exposes role=group aria-roledescription=group
export const Group = memo(
  withRef<HTMLDivElement, GroupProps>("Diagram.Group", function Group({ ref, ...props }) {
    const {
      id,
      label,
      padding,
      asChild = false,
      selectable = true,
      draggable = false,
      resizable = false,
      style,
      children,
      ...rest
    } = props
    const { store, culler, motion, groups } = useEngine("Diagram.Group")
    const parentId: NodeId | undefined = useContext(ParentNodeContext)
    const parentOffset: ParentOffset = useContext(ParentOffsetContext)
    const editor = useContext(EditorContext)
    const insideNodes: boolean = useContext(InsideNodesContext)
    if (undefined === parentId && !insideNodes)
      throw Error(
        "[diagram-ui] Diagram.Group must be rendered inside Diagram.Nodes or a Diagram.Node.",
      )
    const { top, right, bottom, left }: Insets = normalizeInsets(padding, "", "padding")
    const normalizedPadding = useMemo(
      () => ({
        top,
        right,
        bottom,
        left,
      }),
      [top, right, bottom, left],
    )
    const childOffset = useMemo(
      (): ParentOffset => ({
        x: 0,
        y: 0,
        group: id,
      }),
      [id],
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
    useGroupLifecycle({
      store,
      motion,
      groups,
      id,
      label,
      parentId,
      parentOffset,
      padding: normalizedPadding,
      element: elementRef,
      visibility: style?.visibility,
      visible,
      draggables: editor?.draggable,
      draggable,
      resizables: editor?.resizable,
      resizable,
    })
    const selectionAttrs = useItemSelectionAttrs(
      "Diagram.Group",
      id,
      selectable,
      elementRef,
      visible,
      rest["aria-description"],
    )
    const focusAttrs = useItemFocusAttrs(
      "Diagram.Group",
      id,
      elementRef,
      visible,
      rest["aria-describedby"],
      true,
    )
    useSweepPorts(store, id, visible)
    const hiddenWithChildren = !visible && store.childrenOf(id).size > 0
    if (!visible && !hiddenWithChildren) return null
    const Component = asChild ? Slot : "div"
    const bounds: Rect | undefined = groups.get(id)
    const frame: LiveOverride | undefined = motion.get(id)
    const groupOffset = offsetWithinGroup(groups, parentOffset)
    const groupStyle: CSSProperties = {
      position: "absolute",
      left: 0,
      top: 0,
      translate: translateOf({
        x: (frame?.x ?? 0) + groupOffset.x + (bounds?.x ?? 0),
        y: (frame?.y ?? 0) + groupOffset.y + (bounds?.y ?? 0),
      }),
      width: bounds?.width,
      height: bounds?.height,
      ...style,
      ...(isRegisteredWithoutBounds(store, id, bounds)
        ? {
            visibility: "hidden",
          }
        : undefined),
      ...(hiddenWithChildren ? DISPLAY_NONE_STYLE : undefined),
    }
    return (
      <ParentNodeContext.Provider value={id}>
        <ParentOffsetContext.Provider value={childOffset}>
          <Component
            ref={mergedRef}
            role="group"
            aria-roledescription="group"
            aria-label={rest["aria-labelledby"] ? undefined : label}
            data-id={id}
            data-diagram-node=""
            data-diagram-group=""
            data-draggable={draggable && editor?.enabled ? "" : undefined}
            data-resizable={resizable && editor?.enabled && editor.resize ? "" : undefined}
            {...rest}
            {...selectionAttrs}
            {...focusAttrs}
            style={groupStyle}
          >
            {children}
          </Component>
        </ParentOffsetContext.Provider>
      </ParentNodeContext.Provider>
    )
  }),
  memoComparator("Diagram.Group", ["padding"]),
)

// Writes a group's translate (motion frame + parent offset + store box), its box size, and its visibility (hidden while it has no box)
function writeGroupStyle(
  element: HTMLElement,
  bounds: Rect | undefined,
  frame: LiveOverride | undefined,
  offset: Point,
  hidden: boolean,
  visibility: string = "",
) {
  const x = (frame?.x ?? 0) + offset.x + (bounds?.x ?? 0)
  const y = (frame?.y ?? 0) + offset.y + (bounds?.y ?? 0)
  element.style.translate = translateOf({
    x,
    y,
  })
  element.style.width = bounds ? `${bounds.width}px` : ""
  element.style.height = bounds ? `${bounds.height}px` : ""
  element.style.visibility = hidden ? "hidden" : visibility
}

// The Group's lifecycle (inlined by the minifier): registers it as a group node, joins the editor's registries, and writes its style from the groups and motion stores on every render and on their changes while visible.
function useGroupLifecycle(input: GroupLifecycleInput): void {
  const { store, motion, groups, id, label, parentId, padding, element, visible } = input
  const { draggables, draggable, resizables, resizable } = input
  const registrationRef = useRef<NodeRegistration | null>(null)
  const parentOffsetRef = useRef<ParentOffset>(input.parentOffset)
  parentOffsetRef.current = input.parentOffset
  const visibilityRef = useRef<CSSProperties["visibility"]>(input.visibility)
  visibilityRef.current = input.visibility
  const applyLayout = () => {
    const node = element.current
    const bounds: Rect | undefined = groups.get(id)
    if (node)
      writeGroupStyle(
        node,
        bounds,
        motion.get(id),
        offsetWithinGroup(groups, parentOffsetRef.current),
        isRegisteredWithoutBounds(store, id, bounds),
        visibilityRef.current,
      )
  }
  const groupId = input.parentOffset.group
  const recordOf = () => ({
    x: 0,
    y: 0,
    shape: GROUP_RECT_SHAPE,
    label,
    parentId,
    group: true,
    padding,
  })
  useLayoutEffect(() => {
    const registration = store.registerNode(id, recordOf())
    registrationRef.current = registration
    return () => {
      registration.unregister()
      if (registrationRef.current === registration) registrationRef.current = null
      motion.set(id, undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- registers once per store/id; the record is kept fresh by the effect below
  }, [store, motion, id])
  useLayoutEffect(() => {
    registrationRef.current?.update(recordOf())
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the record's fields are the deps
  }, [label, parentId, padding])
  useLayoutEffect(() => {
    const dragRegistry = draggables && draggable ? draggables : null
    const resizeRegistry = resizables && resizable ? resizables : null
    dragRegistry?.add(id)
    resizeRegistry?.add(id)
    return () => {
      dragRegistry?.delete(id)
      resizeRegistry?.delete(id)
    }
  }, [draggables, resizables, id, draggable, resizable])
  useLayoutEffect(applyLayout)
  useLayoutEffect(() => {
    if (!visible) return
    const unsubscribeGroup = groups.subscribe(id, applyLayout)
    const unsubscribeMotion = motion.subscribe(id, applyLayout)
    const unsubscribeParentGroup =
      undefined === groupId ? undefined : groups.subscribe(groupId, applyLayout)
    return () => {
      unsubscribeGroup()
      unsubscribeMotion()
      unsubscribeParentGroup?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applyLayout reads refs only
  }, [groups, motion, id, visible, groupId])
}

// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
// Diagram.Editor: provides the editor context (the registries of draggable and
// resizable nodes, handles, guides, previews, and one enabled flag per
// callback) and installs the drag, resize, connect, content-move, edge-move
// and delete handlers on the engine in layout effects, each torn down when its
// callback is removed or the editor is disabled. The handlers themselves live
// in node-drag.ts, node-resize.ts, connect.ts, content-move.ts, edge-move.ts
// and delete.ts.
import { useContext, useLayoutEffect, useMemo, useRef, useState } from "react"
import { EditorContext, GridSizeContext, useEngine } from "../engine/contexts"
import { useMountEffect } from "../engine/react-utils"
import type { DeleteRequest, NodeChange, NodeId, Point, Rect } from "../types"
import { installConnect } from "./connect"
import { installContentMove } from "./content-move"
import { installDelete } from "./delete"
import { createDropHolds } from "./drop-holds"
import { installEdgeMove } from "./edge-move"
import { editorMessagesOf } from "./editor-messages"
import type { EditorContextValue, EditorFrame, EditorProps, EditorRegistry } from "./editor-types"
import { installNodeDrag } from "./node-drag"
import { installNodeResize } from "./node-resize"

export type { EditorContextValue, EditorProps } from "./editor-types"

// The registries, created once per Editor; `resizable` is a Set whose add and delete notify `resizableChanges`
function createEditorRegistry(props: EditorProps, gridSize: number): EditorRegistry {
  const resizableChanges = new Set<() => void>()
  const resizable = new Set<NodeId>()
  const baseAdd = resizable.add.bind(resizable)
  const baseDelete = resizable.delete.bind(resizable)
  const notify = (): void => {
    for (const listener of resizableChanges) listener()
  }
  resizable.add = (id) => {
    if (!resizable.has(id)) {
      baseAdd(id)
      notify()
    }
    return resizable
  }
  resizable.delete = (id) => {
    const removed = baseDelete(id)
    if (removed) notify()
    return removed
  }
  return {
    draggable: new Set(),
    draggableEdges: new Set(),
    resizable,
    resizableChanges,
    autoSize: new Map(),
    selectionBounds: new Set(),
    handles: new Map(),
    listeners: new Set(),
    guides: new Set(),
    previews: new Set(),
    previewPath: { current: null },
    startConnect: { current: null },
    remove: { current: null },
    props: { current: props },
    gridSize: { current: gridSize },
    pathHandles: new Map(),
    pathUsers: { count: 0, cancel: null },
    messages: editorMessagesOf,
  }
}

// Diagram.Editor: the editor context and every editing interaction, installed on the engine while enabled
export function Editor(props: EditorProps) {
  const {
    children,
    disabled = false,
    onConnect,
    onReconnect,
    onEdgePathChange,
    onNodeResizeEnd,
    onDelete,
    onEdgeMove,
    canConnect,
  } = props
  const engine = useEngine("Diagram.Editor")
  const gridSize = useContext(GridSizeContext)
  const [registry] = useState(() => createEditorRegistry(props, gridSize))
  registry.props.current = props
  registry.gridSize.current = gridSize
  const [holds] = useState(() => createDropHolds(engine.motion))
  const hasConnect = onConnect !== undefined
  const hasReconnect = onReconnect !== undefined
  const hasEditPath = onEdgePathChange !== undefined
  const hasResize = onNodeResizeEnd !== undefined
  const hasDelete = onDelete !== undefined
  const hasEdgeMove = onEdgeMove !== undefined
  const hasCanConnect = canConnect !== undefined
  const context = useMemo<EditorContextValue>(
    () => ({
      ...registry,
      enabled: !disabled,
      connect: hasConnect,
      reconnect: hasReconnect,
      editPath: hasEditPath,
      resize: hasResize,
      delete: hasDelete,
      moveEdge: hasEdgeMove,
      freeEnd: hasCanConnect,
    }),
    [
      registry,
      disabled,
      hasConnect,
      hasReconnect,
      hasEditPath,
      hasResize,
      hasDelete,
      hasEdgeMove,
      hasCanConnect,
    ],
  )

  // A node's props arrived: the drop holder decides whether its hold stays
  useLayoutEffect(() => {
    const arrive = (id: NodeId, box: Omit<NodeChange, "id">): boolean => holds.arrive(id, box)
    engine.dropArrived.current = arrive
    return () => {
      if (engine.dropArrived.current === arrive) engine.dropArrived.current = null
    }
  }, [engine, holds])

  const dragFrame: EditorFrame = { props, gridSize }
  const dragFrameRef = useRef(dragFrame)
  dragFrameRef.current = dragFrame
  useLayoutEffect(() => {
    if (disabled) return
    const install = installNodeDrag(engine, context, holds, dragFrameRef)
    engine.nodeDrag.current = install.handle
    return () => {
      install.cancel()
      if (engine.nodeDrag.current === install.handle) engine.nodeDrag.current = null
    }
  }, [engine, context, holds, disabled])

  const resizeEnabled = !disabled && hasResize
  const resizeFrame: EditorFrame = { props, gridSize }
  const resizeFrameRef = useRef(resizeFrame)
  resizeFrameRef.current = resizeFrame
  useLayoutEffect(() => {
    if (!resizeEnabled) return
    const install = installNodeResize(engine, context, holds, resizeFrameRef)
    engine.nodeResize.current = install.handle
    return () => {
      install.cancel()
      if (engine.nodeResize.current === install.handle) engine.nodeResize.current = null
    }
  }, [engine, context, holds, resizeEnabled])

  const connectEnabled = !disabled && (hasConnect || hasReconnect)
  const connectFrame = { props }
  const connectFrameRef = useRef(connectFrame)
  connectFrameRef.current = connectFrame
  useLayoutEffect(() => {
    if (!connectEnabled) return
    const install = installConnect(engine, context, connectFrameRef)
    engine.connect.current = install.handle
    context.startConnect.current = install.start
    return () => {
      install.cancel()
      if (engine.connect.current === install.handle) engine.connect.current = null
      if (context.startConnect.current === install.start) context.startConnect.current = null
    }
  }, [engine, context, connectEnabled])

  const contentMoveEnabled = !disabled
  const contentFrame: EditorFrame = { props, gridSize }
  const contentFrameRef = useRef(contentFrame)
  contentFrameRef.current = contentFrame
  useLayoutEffect(() => {
    if (!contentMoveEnabled) return
    const install = installContentMove(engine, contentFrameRef)
    engine.contentMove.current = install.handle
    return () => {
      install.cancel()
      if (engine.contentMove.current === install.handle) engine.contentMove.current = null
    }
  }, [engine, contentMoveEnabled])

  const edgeMoveEnabled = !disabled && onEdgeMove !== undefined
  const edgeMoveFrame: EditorFrame = { props, gridSize }
  const edgeMoveFrameRef = useRef(edgeMoveFrame)
  edgeMoveFrameRef.current = edgeMoveFrame
  useLayoutEffect(() => {
    if (!edgeMoveEnabled) return
    const install = installEdgeMove(engine, context, edgeMoveFrameRef)
    engine.edgeMove.current = install.handle
    return () => {
      install.cancel()
      if (engine.edgeMove.current === install.handle) engine.edgeMove.current = null
    }
  }, [engine, context, edgeMoveEnabled])

  const deleteEnabled = !disabled && hasDelete
  const onDeleteRef = useRef<(request: DeleteRequest) => void | Promise<void>>(
    onDelete ?? (() => {}),
  )
  if (onDelete) onDeleteRef.current = onDelete
  useLayoutEffect(() => {
    if (!deleteEnabled) return
    const install = installDelete(engine, onDeleteRef)
    engine.deleteKey.current = install.key
    context.remove.current = install.remove
    return () => {
      install.dispose()
      if (engine.deleteKey.current === install.key) engine.deleteKey.current = null
      if (context.remove.current === install.remove) context.remove.current = null
    }
  }, [engine, context, deleteEnabled])

  // TODO(port): a no-op mount effect in the bundle; its purpose is unclear
  useMountEffect(() => {})
  return <EditorContext.Provider value={context}>{children}</EditorContext.Provider>
}
Editor.displayName = "Diagram.Editor"

// The rect spanning two points (min corner, absolute width/height). Also used by DrawLayer's box and SelectionBox.
export function rectBetweenPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  }
}

// Whether rect `outer` fully contains rect `inner`. Used by SelectionBox's contain mode.
export function rectContainsRect(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

// Liang-Barsky test: whether the segment from `a` to `b` crosses or lies inside `rect`. Used by SelectionBox's intersect mode on edge hit segments.
export function segmentIntersectsRect(a: Point, b: Point, rect: Rect): boolean {
  const dx = b.x - a.x
  const dy = b.y - a.y
  let enter = 0
  let exit = 1
  const edges: [number, number][] = [
    [-dx, a.x - rect.x],
    [dx, rect.x + rect.width - a.x],
    [-dy, a.y - rect.y],
    [dy, rect.y + rect.height - a.y],
  ]
  for (const [direction, distance] of edges) {
    if (direction === 0) {
      if (distance < 0) return false
      continue
    }
    const t = distance / direction
    if (direction < 0) enter = Math.max(enter, t)
    else exit = Math.min(exit, t)
    if (enter > exit) return false
  }
  return true
}

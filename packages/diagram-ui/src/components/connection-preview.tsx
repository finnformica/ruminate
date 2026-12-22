// Ported from diagram-ui's docs-site bundle (module 1668). See README.md.
import { useContext, useId, useLayoutEffect, useRef } from "react"
import { MarkerDef } from "./marker-def"
import { withRef } from "../compat/with-ref"
import { useConnectionPreviewState, type ConnectionPreviewRegistry } from "../editor/connect-state"
import { routePreviewPath } from "../editor/connect-targets"
import {
  EditorContext,
  InsideViewportContext,
  ParentNodeContext,
  useEngine,
} from "../engine/contexts"
import type { InsideParts } from "../engine/edge-geometry-store"
import { useMergedRefs } from "../engine/react-utils"
import type { Engine } from "../engine/types"
import { insideLineSegments } from "../paths/edge-ends"
import { normalizePathConfig } from "../paths/path-config"
import { segmentsToPathData } from "../paths/path-data"
import type { MarkerSpec, PathConfig, PathType } from "../types"

/**
 * The line drawn while making a new connection, in diagram coordinates. While an edge's end
 * moves, it draws nothing: the edge itself is drawn with its end moved. Other props are passed
 * to the path. TODO(port): the docs do not print this interface; the props are read from the code.
 */
export interface ConnectionPreviewProps extends Omit<
  React.ComponentPropsWithoutRef<"path">,
  "path" | "markerStart" | "markerEnd"
> {
  /** The path config of the edges `onConnect` makes, so the line is drawn where the edge will be. @default "straight" */
  path?: PathConfig | PathType
  markerStart?: MarkerSpec
  markerEnd?: MarkerSpec
}

/**
 * A new connection's line inside its nodes, as `Diagram.EdgeExtension` draws an edge's, following
 * the `path` of the `Diagram.ConnectionPreview` beside it. Sets `data-state` like the preview.
 */
export type ConnectionPreviewExtensionProps = React.ComponentPropsWithoutRef<"path">

// 'Diagram.ConnectionPreview'
const CONNECTION_PREVIEW_NAME = "Diagram.ConnectionPreview"

// Diagram.ConnectionPreview: SVG path drawn while making a new connection, with its path config and markers
export const ConnectionPreview = withRef<SVGPathElement, ConnectionPreviewProps>(
  CONNECTION_PREVIEW_NAME,
  function ConnectionPreview({ path = "straight", markerStart, markerEnd, ref, ...props }) {
    const { store }: Engine = useEngine(CONNECTION_PREVIEW_NAME)
    if (!useContext(InsideViewportContext)) {
      throw Error(
        `[diagram-ui] ${CONNECTION_PREVIEW_NAME} must be rendered inside Diagram.Viewport.`,
      )
    }
    const editor = useContext(EditorContext)
    useContext(ParentNodeContext) // read for its subscription only; the value is unused
    const pathRef = useRef<SVGPathElement>(null)
    const mergedRef = useMergedRefs(ref, pathRef)
    const svgRef = useRef<SVGSVGElement>(null)
    const pathConfig = normalizePathConfig(path)
    useLayoutEffect(() => {
      if (!editor) return
      const previewPath = editor.previewPath
      previewPath.current = pathConfig
      return () => {
        if (previewPath.current === pathConfig) previewPath.current = null
      }
    }, [editor, pathConfig])
    const markerLengths = { start: markerStart?.length ?? 0, end: markerEnd?.length ?? 0 }
    const markerIdBase = `diagram-preview-marker${useId().replace(/[^\w-]/g, "")}`
    // TODO(port): EditorState.previews is Set<unknown> in engine/contexts.ts; the registry wants the listener type
    useConnectionPreviewState(
      editor as ConnectionPreviewRegistry | null,
      pathRef,
      (element, state) => {
        const route =
          state && state.edge === null
            ? routePreviewPath(
                store,
                state.fixed,
                state.moving,
                state.side,
                pathConfig,
                markerLengths,
              )
            : null
        const open = route !== null
        if (svgRef.current) svgRef.current.style.display = open ? "" : "none"
        element.setAttribute("data-state", open ? "open" : "closed")
        if (state?.pending) element.setAttribute("data-pending", "")
        else element.removeAttribute("data-pending")
        if (route) element.setAttribute("d", segmentsToPathData(route.segments))
      },
    )
    return (
      <svg
        ref={svgRef}
        aria-hidden
        data-diagram-connection-preview-layer=""
        stroke="currentColor"
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 1,
          height: 1,
          overflow: "visible",
          pointerEvents: "none",
          display: "none",
        }}
      >
        {markerStart || markerEnd ? (
          <defs>
            {markerStart ? <MarkerDef id={`${markerIdBase}-start`} spec={markerStart} /> : null}
            {markerEnd ? <MarkerDef id={`${markerIdBase}-end`} spec={markerEnd} /> : null}
          </defs>
        ) : null}
        <path
          ref={mergedRef}
          fill="none"
          data-diagram-connection-preview=""
          data-state="closed"
          markerStart={markerStart ? `url(#${markerIdBase}-start)` : undefined}
          markerEnd={markerEnd ? `url(#${markerIdBase}-end)` : undefined}
          {...props}
        />
      </svg>
    )
  },
)

// Path d of an edge's inside-the-nodes segments (from and to), for extensions
export function insidePathD(inside: InsideParts | undefined): string {
  if (!inside) return ""
  return segmentsToPathData([...insideLineSegments(inside.from), ...insideLineSegments(inside.to)])
}

// 'Diagram.ConnectionPreviewExtension'
const CONNECTION_PREVIEW_EXTENSION_NAME = "Diagram.ConnectionPreviewExtension"

// { type: 'straight' } fallback when no ConnectionPreview set a path
const STRAIGHT_PATH_CONFIG: PathConfig = { type: "straight" }

// Diagram.ConnectionPreviewExtension: the preview's route inside its nodes
export const ConnectionPreviewExtension = withRef<SVGPathElement, ConnectionPreviewExtensionProps>(
  CONNECTION_PREVIEW_EXTENSION_NAME,
  function ConnectionPreviewExtension({ ref, ...props }) {
    const { store }: Engine = useEngine(CONNECTION_PREVIEW_EXTENSION_NAME)
    if (!useContext(InsideViewportContext)) {
      throw Error(
        `[diagram-ui] ${CONNECTION_PREVIEW_EXTENSION_NAME} must be rendered inside Diagram.Viewport.`,
      )
    }
    const editor = useContext(EditorContext)
    useContext(ParentNodeContext) // read for its subscription only; the value is unused
    const pathRef = useRef<SVGPathElement>(null)
    const mergedRef = useMergedRefs(ref, pathRef)
    const svgRef = useRef<SVGSVGElement>(null)
    // TODO(port): EditorState.previews is Set<unknown> in engine/contexts.ts; the registry wants the listener type
    useConnectionPreviewState(
      editor as ConnectionPreviewRegistry | null,
      pathRef,
      (element, state) => {
        const pathConfig = editor?.previewPath.current ?? STRAIGHT_PATH_CONFIG
        const route =
          state && state.edge === null
            ? routePreviewPath(store, state.fixed, state.moving, state.side, pathConfig)
            : null
        const open = route !== null
        if (svgRef.current) svgRef.current.style.display = open ? "" : "none"
        element.setAttribute("data-state", open ? "open" : "closed")
        if (state?.pending) element.setAttribute("data-pending", "")
        else element.removeAttribute("data-pending")
        element.setAttribute("d", insidePathD(route?.inside))
      },
    )
    return (
      <svg
        ref={svgRef}
        aria-hidden
        data-diagram-connection-preview-extension-layer=""
        stroke="currentColor"
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 1,
          height: 1,
          overflow: "visible",
          pointerEvents: "none",
          display: "none",
        }}
      >
        <path
          ref={mergedRef}
          fill="none"
          data-diagram-connection-preview-extension=""
          data-state="closed"
          {...props}
        />
      </svg>
    )
  },
)

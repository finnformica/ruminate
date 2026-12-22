# diagram-ui (port)

A port of Claudio Scotto's unreleased **diagram-ui** React library into readable, typed
TypeScript, transcribed from the minified bundle of its documentation site. It is a stand-in:
Ruminate builds its sticky-notes board on it now, and swaps to the real npm package when it ships.

## What it is

diagram-ui is a headless library of Radix-style compound parts for diagrams: `Diagram.Root`,
`Viewport`, `Background`, `Nodes`, `Node`, `Edges`, `Edge`, `Port`, `Group`, `Editor`, `Toolbar`,
`SelectionBox`, `SelectionToolbar`, `Minimap` and the resize, connect and path handles, with the
hooks `useDiagram`, `useSelection`, `useIsSelected`, `useViewport`, and the utilities under
`diagram-ui/paths`, `/shapes`, `/markers`, `/background`, `/transitions`, `/modifiers` and
`/collisions`. The app owns the model: the library never adds, removes or moves anything itself.
Pan, zoom, drag and selection write to the DOM directly. Nodes are divs, edges are SVG paths.
The API reference is the library's documentation at https://diagram-ui.claudioscotto.it/docs/.

## Provenance and permission

- The source is the docs site's JavaScript, downloaded on **2026-12-22** from
  `https://diagram-ui.claudioscotto.it/_next/static/immutable/chunks/`. The library is the
  Turbopack chunk **`lazy_172jode27chfl.js`** (287 KB, minified, no source map). Six small
  modules of the library sit in the page chunks `lazy_1mo4v7jexxqkl.js` and
  `lazy_0u28v4he1a5x5.js` (markers, shapes, transitions, modifiers, `useDelete`); the module ids
  are in the table below.
- The React build the site shipped was `19.3.0-canary-89d7b2b4-20261123`. The library targets
  React 19.2 and later; Ruminate is on React 18.3, so a few React 19 APIs are shimmed in
  `src/compat/` (see below).
- Claudio Scotto gave Finn Formica his **personal permission** to port the bundle, because he has
  no time to release the package yet. **No licence is published** for diagram-ui, and this folder
  carries none: it is here under that personal permission only, and it is to be replaced by the
  npm package.
- Identifiers in the bundle were mangled; string literals, prop names, data attributes, messages
  and the public export names survived. Names in this port come from those, from the documentation,
  and from reading the code. Where a name or a meaning is a guess, the code says so with a
  `TODO(port)` comment; they are listed at the end of this file.

## How Ruminate uses it

The package is an npm workspace (`packages/*` in the root `package.json`); the root depends on
`"diagram-ui": "*"`, which npm links to this folder. It ships source: the `exports` map in
`package.json` points at the `.ts`/`.tsx` files, so Vite, Vitest and Storybook consume it with no
build step, and `tsc` type-checks it through the imports. Ruminate's `tsconfig.json` uses the old
`node` module resolution, which ignores `exports`, so the package also sets `main`, `types` and a
`typesVersions` map for the subpaths; the npm package will bring its own. Its own check is
`npm run check:diagram-ui`.

```tsx
import { Diagram, useDiagram } from "diagram-ui"
import { markers } from "diagram-ui/markers"
```

### Swapping to the npm package

1. In the root `package.json`, change the dependency to the published version:
   `"diagram-ui": "^0.1.0"`.
2. Delete this folder: `git rm -r packages/diagram-ui` (and drop `packages/*` from `workspaces`
   and `packages/diagram-ui` from `knip.json` and the `lint` script if nothing else uses them).
3. Run `npm install`, then `npm run build` and `npm test`.

Ruminate imports only the names the docs publish, so the swap needs no code change. If React
is still 18 at that time the published package will not run (it needs React 19.2); upgrade
React first.

## Layout

```
src/
  index.ts              the package index: Diagram, the hooks, isPoint, the types
  types.ts              the public types, as the docs' Types page prints them
  hooks.ts              useDiagram, useSelection, useIsSelected, useViewport, ...
  use-delete.ts         useDelete
  components/           the Diagram.* parts (diagram.ts is the namespace)
  editor/               Diagram.Editor and the editing interactions
  engine/               the stores: nodes and edges, viewport, selection, edge geometry, focus
  geometry/             anchors, bounds, the spatial index, live (mid-drag) geometry
  motion/               transitions, rect maths, path geometry, pathBuilder
  paths/                edge routing (straight, bezier, smoothStep, polyline, custom) and the path utilities
  shapes/               node shapes: geometry and the constructors
  markers/              edge markers
  background/           adaptive() and the grid maths
  transitions/          spring(), tween(), css()
  modifiers/            drag, resize and connect modifiers
  collisions/           pointerWithin, shapeIntersection, pointerOnEdge
  compat/               React 18 shims for the React 19 APIs the bundle uses
  util/                 number guards
```

## Module map

The bundle merges the library into one Turbopack factory; each original module ends in an
`a.s([...exports], <id>)` call, which is how the boundaries were found. One merged module can hold
several original source files, so a module maps to several files here, split by meaning.

| Module id | Lines of the prettified chunk | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 25715     | 20–29                         | `util/number-guards.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 84362     | 30–132                        | `background/background-grid.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 19156     | 133–812                       | `motion/transitions.ts`, `motion/geometry.ts`, `motion/edge-compare.ts`, `motion/path-geometry.ts`, `motion/path-builder.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 40663     | 813–1213                      | `shapes/shape-geometry.ts`, `shapes/shape-primitives.ts`, `shapes/shape-outlines.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 80391     | 1214–2180                     | `paths/path-config.ts`, `paths/edge-route.ts`, `paths/smooth-step-route.ts`, `paths/edge-ends.ts`, `paths/path-segments.ts`, `paths/orthogonal-route.ts`, `paths/path-data.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 64000     | 2181–2197                     | `geometry/anchor.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 43809     | 2198–2528                     | `geometry/spatial-index.ts`, `geometry/node-tree-geometry.ts`, `geometry/graph-diff-equality.ts`, `geometry/live-geometry.ts`, `geometry/edge-geometry.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 48670     | 2529–5533                     | `engine/*` (the stores in `engine.ts` and its split files, the contexts, messages, shortcuts, the wheel interpreter, spatial navigation, memo compare, react utils, background pattern)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 1668      | 5534–7852                     | `components/background.tsx`, `components/edge*.tsx`, `components/edge-content.tsx`, `components/anchor-indicator.tsx`, `components/connect-handle.tsx`, `components/connection-preview.tsx`, `components/alignment-guides.tsx`, `components/drag-handle.tsx`, `components/slot.tsx`, `components/marker-def.tsx`, `components/edge-dom-hooks.ts`, `components/edge-cutout.ts`, `components/edge-content-placement.ts`, `components/item-selectors.ts`, `components/item-state-attrs.ts`, `editor/connect-targets.ts`, `editor/edge-end-refs.ts`, `editor/editor-messages.ts`, `editor/held-bounds.ts`, `editor/editor-dom-utils.ts`, `editor/connect-state.ts`, `editor/node-drag-helpers.ts`, `editor/edge-move-helpers.ts`, `editor/resize-math.ts` |
| 81244     | 7853–7962                     | `collisions/collisions.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 47814     | 7963–12131                    | `editor/drag-copy.ts`, `editor/editor.tsx` (and its split files), `components/draw-layer.tsx`, `components/items-containers.tsx`, `components/node-shared.ts`, `components/group.tsx`, `components/minimap.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 3665      | 12132–12768                   | `components/node.tsx`, `paths/path-points.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 25461     | 12769–14445                   | `components/edge-path-handle.tsx`, `components/edge-path-handles.tsx`, `components/path-handles.tsx`, `components/port.tsx`, `components/resize-handle.tsx`, `components/selection-bounds.tsx`, `components/selection-box.tsx`, `components/toolbar.tsx`, `components/selection-toolbar.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 18700     | 14446–14559                   | `hooks.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 44572     | 14560–14640                   | `components/shortcut-help.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 12344     | 14641–15918                   | `components/viewport.tsx`, `components/edges.tsx`, `components/nodes.tsx`, `components/root.tsx`, `components/diagram.ts` (the `Diagram` namespace)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 29686     | page chunk                    | `markers/index.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 41715     | page chunk                    | `shapes/index.ts` (the constructors)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 71064     | page chunk                    | `transitions/index.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 97915     | page chunk                    | `modifiers/drag-modifiers.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 41078     | page chunk                    | `modifiers/connect-modifiers.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 58491     | page chunk                    | `use-delete.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

The six facade modules 34906, 65389, 66577, 88023, 15611 and 75846 each re-export the index as
the `Diagram` namespace for one docs page; they have no counterpart here.

## React 19 APIs in the bundle, and how each is handled

Ruminate is on React 18.3. The bundle uses these React 19 features; each has a small shim in
`src/compat/` and nothing else changed:

| In the bundle                                           | Where                                                                                                                         | Handling                                                                                                                                                                                         |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `useEffectEvent` (React 19.2)                           | 21 call sites: Background, Root, Viewport, the hooks, the handles, the toolbars, the help dialog, the minimap, the draw layer | `compat/use-effect-event.ts`: the latest callback in a ref, updated in a layout effect, behind one stable function. The one difference: the ref updates in `useLayoutEffect`, not during commit. |
| `ref` as a plain prop (`function X({ ref, ...props })`) | every component with a DOM element (Viewport, Node, Edge, Port, Group, the handles, the toolbars, the minimap parts, ...)     | `compat/with-ref.ts`: `withRef(displayName, render)` wraps the body in `forwardRef` and puts the ref back into the props the body reads.                                                         |
| `element.props.ref`                                     | the asChild `Slot`                                                                                                            | `compat/element-ref.ts`: reads `props.ref`, then `element.ref`.                                                                                                                                  |
| A callback ref that returns a cleanup function          | ConnectHandle                                                                                                                 | Rewritten as a ref plus a layout effect with the same bodies.                                                                                                                                    |

Not used by the bundle: `use()`, actions, `useOptimistic`, rendering a Context as a provider,
`React.act`. The bundle's scheduling is all its own (requestAnimationFrame and timers), so no
React 19 scheduler behaviour is relied on.

## What the docs describe that the bundle does not contain

The docs are the designed API and say that some parts do not exist yet. The bundle is the truth
for what exists. These documented names are **absent** from the bundle, so they are absent here:

- `diagram-ui/collisions`: `rectIntersection` and `closestCenter({ maxDistance })`. Only
  `pointerWithin`, `shapeIntersection` and `pointerOnEdge` exist.
- Hooks: `useBoundsListener` and `useDragListener`.
- `Diagram.PathPointHandle` and `Diagram.PathInsertHandle` have display names in the code but
  the index does not export them; `Diagram.SmoothStepHandles`, `PolylineHandles` and
  `CustomPathHandles` exist only as inline functions inside `PathHandles`.
- The development warnings the docs mention (a viewport without size, unknown props, a
  `fromAnchor` inside a Port, a port id in `select()`) are stripped from this production build.

Behaviour the code has that the docs do not state (kept as is):

- `onFocusChange` reports `'unmount'` only when focus goes to nothing and the item is gone; focus
  that moves from a removed item straight to another item reports the last input kind.
- The announcer re-orders kinds so the latest is spoken last, and blanks then rewrites an
  identical message so screen readers repeat it; a selection change with reason `'unmount'` is not
  announced.
- `useViewport()` without a selector returns the settled viewport; with a selector it follows
  every frame.
- The wheel interpreter's heuristics (150 ms gesture window, integer deltas mean a mouse, Ctrl
  means pinch, Shift swaps axes), the culler's chunking (24 items per frame under a 12 ms budget,
  a margin of half the view, 80–125% zoom hysteresis), the 1.2 zoom step of `zoomIn`/`zoomOut`,
  `focus()` waiting up to one second for an unregistered id, the minimap's 200 ms framing tween
  and 150 ms wheel settle, the spatial index options, and the 64-level nesting cap.
- Extra data attributes: `data-diagram-background-step`/`data-gap` on background steps,
  `data-diagram-node`, `data-draggable`/`data-resizable` on nodes, `data-draggable` on edges,
  `data-app-shortcut` on help lines.
- `SelectionBox` fires a cancelable `CustomEvent("diagram.selectionBoxStart")` to `onBoxStart`;
  `SelectionToolbar.Root` forwards wheel events to the viewport and cancels keyboard moves on
  click.
- A culled but non-empty `Group` stays mounted with `display: none` so its children stay
  registered.

## Dead code dropped

The bundle's export chains left a few values that nothing reads. The port removed these rather than
keep unused declarations: a `DEFAULT_BACKGROUND_GAP = 16` constant (module 84362's export `s`),
a stray `new WeakSet()` statement after `PathHandles.displayName` (a tree-shaken leftover), and
imports the split left in `geometry/edge-geometry.ts`, `shapes/shape-outlines.ts` and
`engine/background-pattern.ts`. Nothing else was removed; every other unused export lost only its
`export` keyword.

## Size

The prettified chunk is 15,947 lines (287 KB minified). The port is 124 source files and
29,369 lines of TypeScript under `src/` (comments and types included; 793 of them are `types.ts`,
57 the compat shims), plus 161 lines of tests. The growth over the chunk is the unrolled minified
idioms, the names, the types and the comments.

## Places the port is unsure about

Every one is a `TODO(port)` comment in the code. `grep -rn "TODO(port)" packages/diagram-ui/src`
lists them; the list at the time of the port:

- `engine/shortcuts.ts:19`: these keys are the code's shortcut ids; `ShortcutId` in types.ts is the docs' list, which names them differently
- `engine/react-utils.ts:90`: name is a guess
- `engine/types.ts:99`: these are read from how viewport.tsx calls them and editor.tsx builds them.
- `engine/item-bounds.ts:10`: use the engine's record types once engine.ts declares them.
- `engine/edge-geometry-store.ts:751`: geometry/live-geometry.ts's `LiveOverride` lacks the `transition` flag.
- `engine/messages.ts:7`: use the engine's record types once engine.ts declares them.
- `engine/spatial-navigation.ts:17`: use the engine's record types once engine.ts declares them.
- `engine/viewport-store.ts:85`: the Viewport passes a third `reason` argument that this store ignores.
- `components/edge.tsx:80`: the docs do not print this interface; it is read from the code and the
- `components/item-state-attrs.ts:82`: items.register is typed for HTMLElement; an Edge registers its SVG <g>
- `components/item-state-attrs.ts:126`: the code returns undefined when the node itself is selectable, and only an
- `components/selection-bounds.tsx:27`: import the Editor's own type once it is exported.
- `components/selection-bounds.tsx:50`: the bundle reads the parent node context and discards it; probably a development-only check whose body was stripped
- `components/drag-handle.tsx:40`: belongs with `editor/node-drag-helpers.ts`, which imports it from here.
- `components/connection-preview.tsx:24`: the docs do not print this interface; the props are read from the code.
- `components/connection-preview.tsx:71`: EditorState.previews is Set<unknown> in engine/contexts.ts; the registry wants the listener type
- `components/connection-preview.tsx:159`: EditorState.previews is Set<unknown> in engine/contexts.ts; the registry wants the listener type
- `components/edge-path-handles.tsx:63`: import the Editor's own type once it is exported.
- `components/root.tsx:209`: the engine's slot is typed `Messages`, but the Root's object has no editor keys until Diagram.Editor's `editorMessagesOf` fills them
- `components/resize-handle.tsx:44`: the bundle reads both contexts and discards the results; probably development-only checks whose bodies were stripped
- `components/anchor-indicator.tsx:40`: EditorState.previews is Set<unknown> in engine/contexts.ts; the registry wants the listener type
- `components/path-handles.tsx:119`: the route read here is the settled one (`EdgePathHandlesView.route`), not the draft; the bundle reads the same
- `components/path-handles.tsx:219`: the bundle had a stray `new WeakSet()` after this displayName statement, with no binding (a tree-shaken leftover); dropped.
- `shapes/shape-geometry.ts:49`: built anew on every call, unlike the cached geometries above; whether callers rely on identity is unknown.
- `shapes/shape-geometry.ts:133`: 0.12 matches the outline's lid at y=12 of 100.
- `editor/node-drag.ts:580`: types.ts's DragContext lists `ids`, which neither the docs' declaration nor the code has
- `editor/edge-move.ts:86`: types.ts's DragContext lists `ids`, which neither the docs' declaration nor the code has
- `editor/editor.tsx:216`: a no-op mount effect in the bundle; its purpose is unclear
- `editor/held-bounds.ts:84`: DragQuery.children takes NodeId | undefined (undefined: the top-level nodes, as childrenOf(undefined) reads them); groupMembersOf's signature is narrower
- `types.ts:4`: where the
- `types.ts:122`: the docs print no declaration for this type; the shape is read from the code.
- `types.ts:739`: the docs print `Record<ShortcutId, string>`, but the code's keys (`tabOrder`,
- `geometry/graph-diff-equality.ts:8`: the store itself (in engine/engine.ts) owns the full shapes; these are the subsets this folder reads.
- `geometry/edge-geometry.ts:8`: paths/edge-ends.ts (`insideLinesOf`) owns this shape.
- `geometry/node-tree-geometry.ts:7`: the store is built inside engine/engine.ts; this is the subset this folder reads.

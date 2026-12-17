# Diagrams

Drawings in notes, made with [Excalidraw](https://github.com/excalidraw/excalidraw)
(MIT, pinned at 0.18.1). Type `/diagram` on a line: a diagram is made in a
note, as an image is, and the New menu does not offer one (Finn,
2026-12-17: "it should operate much the same as the image"). Requested by
Finn, 2026-12-16: "Add in excalidraw, to ruminate, have it simple and
usable".

This is phase 1: view, open and edit. There are no pictures inside a diagram
and no blocks inside a diagram yet.

## The block

A diagram is one block of type `diagram` (`src/blocks/registry.ts`,
`src/blocks/diagram.ts`). It is not a note type and has no route of its own.

| field   | holds                                                        |
| ------- | ------------------------------------------------------------ |
| `type`  | `diagram`                                                    |
| `text`  | the title on its own page, and the caption in a note         |
| `props` | the drawing, one key per element (below); `align` and `size` |

- **Nested in a note**, a diagram is a figure (`src/blocks/figure.ts`): its
  drawing in the figure frame (below, "The preview"), with its title as the
  caption. It behaves as
  an image row: a click on the preview (or the placeholder card) selects the
  row and opens the diagram in its editor, over the note (below), as a
  picture's click opens its lightbox; so does Enter on its selected row. A
  click on the row beside the preview is the row's, as on any row (Finn,
  2026-12-17). It opens as its page (the focused view, `?block=<id>`) from
  the row's focus action (`f`).
- **Held by the root** (promoted, or written by an agent), a diagram is a
  note (docs/tenant-root.md): the notes page lists it, and `/notes/<id>`
  opens it as its page. No menu makes one. Untitled, the lists name it
  "Empty diagram" (`noteFromNode`).
- **Focused**, a diagram's text is the page title (`titlesFocus`), as a
  heading's is. A childless one gets the editor's usual empty row beneath
  it on entry (`ensureFocusChild`), which is then a real child.

In markdown (export, copy) a diagram is its title alone. A round trip reads
that back as a paragraph: the drawing is the graph's, not the markdown's, and
no picture of it is stored.

## Storage: one key per element

The drawing is stored **element by element**, as props keys of the block:

| key               | holds                                                                  |
| ----------------- | ---------------------------------------------------------------------- |
| `xel.<elementId>` | one live element, Excalidraw's own JSON (a deleted element has no key) |
| `xel_meta`        | `{ v: 1, appState: { viewBackgroundColor?, gridSize? } }`              |

Every props key is a register of its own in the event log
(docs/event-sourcing.md, "Per-key events"), a last-writer-wins register by
HLC stamp. So:

- **An edit writes only the elements it changed.** A settled edit is one
  `setProps` op, and `opsToKeyEvents` turns it into one event per changed key
  (`src/data/key-events.ts`). On a 50-element scene (22.4 KB of elements), one
  shape moved is 1 event of 654 bytes; a select-all move is 50 events, 32.8 KB
  (`src/blocks/diagram.test.ts`, "the log cost of a settle").
- **Two devices merge element by element.** An edit to one shape on one
  device and to another shape on another keeps both. The same shape edited on
  both: the later stamp wins that shape.
- **No selection, scroll, zoom or files are stored.** They are one reader's
  view, not the drawing. `files` (pictures inside a diagram) is phase 1b.

The order of the elements is each element's own fractional `index`
(Excalidraw's). On read, the elements are sorted by it, and
`restoreElements(…, { repairBindings: true })` makes invalid indices good
(`syncInvalidIndices`) and repairs bindings that a merge left out of step
(an arrow's `startBinding` against the box's `boundElements`).

The cost of this layout: a diagram is one `events_log_cache` row per element,
and a removed element leaves a row with a null value (the cache is the fold of
the log, key by key). The in-memory snapshot holds a block's props as one JSON
string either way (`derivedProps`).

### The checks

- `props.xel.<id>` is held to an element by prefix (`propShapeOf` in
  `src/data/key-events.ts`): an object with `id`, `type`, `version` and
  `versionNonce`, whose `id` is the key's. `validateProps` checks the same.
- `xel_meta` and the figure layout are in `BLOCK_PROP_SCHEMAS.diagram`.

### What is written where

- **Only the diagram's page writes the drawing.** A save of the outline (the
  doc, `docToOps`) keeps the graph's drawing keys on a diagram node
  (`withHeldDrawing` in `src/data/ops.ts`). An outline undo puts back a doc
  from before the last drawing edit, and must never write an older drawing
  back. Undo inside the editor is Excalidraw's own; the outline's undo does
  not undo a drawing session.
- **The blank rule**: a diagram with at least one element is not blank, so
  removing its row unlinks it rather than deleting it.

## The first screen

A root-held diagram is a note, and a new device reads every row of every note
in its first screen (`readFirstScreenRows`, `worker/handlers/cache-reads.ts`).
The element keys are left out there (`key NOT GLOB 'props.xel.*'`); the
snapshot brings them. `noteFromNode` skips them in its date scan.

## The settle

The canvas reports every change as it happens; the log keeps every write. So
the canvas writes only when an edit has **settled**
(`src/components/diagram/settle.ts`):

- one second after the last change, with no pointer down;
- at once when edit mode ends, the canvas closes, the window loses focus or
  the tab is hidden.

A change that is not the drawing's (a selection, a scroll, a zoom) is left
out by the scene version and the two app state parts. The write is the
**settle diff** (`settledProps`): an element whose `version` or
`versionNonce` differs from its stored copy, or that is new, is set; a stored
element that is gone from the canvas, or deleted on it, is unset; nothing
changed, no op.

## Pulls

When the drawing changes underneath an open canvas (another device, an
agent), the canvas merges it in with `reconcileElements` and
`updateScene({ captureUpdate: NEVER })`, as Excalidraw's own collaboration
does. An element the last drawing held and the new one does not was removed
elsewhere, and goes from the canvas too.

## Size

The size is the total of the element keys' values (`drawingBytes`). Past
500 KB the editor says so once; past 1.5 MB the drawing opens read-only (each
edit costs the log, and D1 refuses one value over 2 MB).

## The preview

The row in a note draws the drawing itself, as an SVG made from the block's
elements when the row first comes near the screen (`diagram-figure.tsx`,
Finn, 2026-12-17: "is there a way to render it dynamically instead of
generating an image? And then the dynamic render can be based on the app
theme?"). Nothing is stored for it: no picture, no upload.

- **Drawn by** Excalidraw's own export, `exportToSvg` (`diagram-render.ts`):
  the same elements the editor reads (sorted by index, `restoreElements`),
  16 px of padding, on no ground of its own (`exportBackground: false`), so
  the figure sits on the page's background in both themes. In the dark
  theme `exportWithDarkMode` puts on the SVG the filter Excalidraw's own dark
  canvas has (`invert(93%) hue-rotate(180deg)`), so the row and the open
  canvas show the same colours.
- **Fonts:** not inlined (`skipInliningFonts`: no subsetting worker). The
  SVG's text names Excalidraw's families, and `excalidraw-fonts.css` (made
  from the package's own font lists) gives the page `@font-face` rules for
  the self-hosted files, so a file downloads only when a drawing's text
  uses it.
- **In the page as an element:** a copy of the SVG element, appended to the
  figure, never an `<img>` or a data URL. It fills the figure's width, at
  most 20rem high, its shape kept by its `viewBox`; the figure is the
  drawing's natural width at most. A link inside the drawing takes no click:
  the figure's click opens the editor.
- **Only when seen** (Finn: "it should render ONLY when the diagram block is
  visible, if collapse it shouldn't like the rest of them"): the figure is
  watched as a lazy picture is (`useNearView`, a screenful's margin). A row
  under a fold is not in the page at all, so nothing is loaded or exported
  for it; nor for one far down the page until a scroll brings it near. The
  export module (Excalidraw) loads once per page, when the first figure
  needs it; until the SVG is there, a placeholder card stands in.
- **Built once:** each diagram's last SVG is kept by its block id with what
  it was made from, the theme and the drawing's signature (each element's
  id, version and version nonce, and the settings, `drawingSignature`).
  Scrolled away and back, or mounted again, a row draws it at once with no
  export. It is built again only when an element changes or the theme
  flips, and the old SVG stays on screen until the new one is there. After
  the editor closes, the row shows the new drawing without a reload.

## The page and the editor

`DiagramEditor` (`src/components/diagram/diagram-editor.tsx`) is the canvas
in edit mode over everything, with **Done**: a modal over the note from
640 px up, the whole screen below that. A click on a diagram's preview in a
note opens it (Finn, 2026-12-17: "clicking on the actual diagram preview
should open in a modal similar to how the image block works").
Escape with nothing selected, Done, or a click on the scrim closes it; the
canvas settles, and the row draws the drawing as written.

`DiagramPage` (`src/components/diagram/diagram-page.tsx`) draws the canvas in
view mode (pan and zoom) between the title and the outline of the block's
children. **Edit** opens edit mode: in place from 640 px up, and below that
the same `DiagramEditor`. An empty drawing opens in edit mode on a wide
screen. Escape with nothing selected leaves edit mode.

Both share the writes (`use-diagram.ts`): the settle and the size rule.

The canvas (`src/components/diagram/excalidraw-canvas.tsx`) is Excalidraw with
its UI turned off by props, and no editor UI of our own:

```tsx
<Excalidraw
  viewModeEnabled={!editing}
  aiEnabled={false}
  UIOptions={{
    canvasActions: {
      changeViewBackgroundColor: false,
      clearCanvas: false,
      export: false,
      loadScene: false,
      saveToActiveFile: false,
      toggleTheme: false,
      saveAsImage: false,
    },
    tools: { image: false },
  }}
>
  <MainMenu />
</Excalidraw>
```

No `WelcomeScreen` and no `Footer` child. A pasted or dropped picture is
refused. No zen mode: on a wide canvas (the editor's modal, where Excalidraw
uses its full layout) it hides the panel of a selected element and undo and
redo, which stay.

What no prop turns off is hidden by one small rule,
`src/components/diagram/excalidraw-chrome.css` (Finn's call, 2026-12-17; flip
it by deleting its import):

- the menu button, whose menu is empty;
- the bottom bar in view mode, which holds only the menu button there;
- the extra-tools button (frame, web embed, laser pointer, Mermaid) and the
  toolbar's divider.

What stays: the canvas, the shape toolbar, and in edit mode undo and redo,
and for a selected element its colours, duplicate and delete. On a narrow
canvas (the page, a phone) Excalidraw draws these in a bottom bar, with a
side bar (library, lock, hand); on a wide one (the modal) in a side panel and
a footer, with zoom and a help button. The tools' keyboard shortcuts still
work.

The canvas wrapper stops `keydown` from reaching the outline and the app's
shortcuts, as the code language field does (`code-language.tsx`).

## Loading and offline

- Excalidraw is the app's one `React.lazy` chunk (`diagram-canvas.tsx`, and
  `diagram-render.ts` for a row's SVG, which shares it). The service worker
  precaches it with the rest of the build, so a diagram opens and draws
  offline. Its optional parts — about 50 language packs, the Mermaid
  converter behind the text-to-diagram tool, the font subsetting of an SVG
  export — are left out of the precache (`optionalChunksPlugin` in
  `vite.config.ts`, from the module graph: what only Excalidraw's own lazy
  imports reach). They load from the network if ever used.
- Its fonts are served from the app, `public/excalidraw/fonts/`
  (`window.EXCALIDRAW_ASSET_PATH = "/excalidraw/"`), copied from the package
  without Xiaolai (13 MB of CJK glyphs, which falls back to Excalidraw's CDN).
  Excalifont, Nunito and Comic Shanns are precached; the others load when a
  drawing uses them. Copy them again when the package version changes.
- `vite.config.ts` sets `optimizeDeps.esbuildOptions.target: "es2022"` (the
  package is ESM only) and defines `process.env.IS_PREACT`. `tsconfig.json`
  maps Excalidraw's type subpaths (`paths`), which `node` resolution cannot
  follow.

## MCP

`read_note`, `list_children`, `list_parents` and `get_block` read a diagram's
drawing as one summary key, `props.drawing: { elements, bytes }`
(`trimDrawing`). `get_block` with `include_scene: true` returns the element
keys. `update_block` may set elements (`set_props: { "xel.<id>": … }`), held
to the element check; `props` handed back with the summary keeps the drawing
(`keepDrawing`). Search hits carry no props.

## Not yet

- Pictures inside a diagram (phase 1b: upload through the image pipeline,
  `fileId` to the `img_` id, `addFiles` on open).
- Blocks inside a diagram (phase 2: embeddable elements, one child link each).

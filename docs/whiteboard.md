# The whiteboard

`src/whiteboard/` is the sticky-notes whiteboard of diagram-ui's docs site, ported into Ruminate
as a standalone component on the ported library (`packages/diagram-ui`, docs in its README). Step
1 was the library, step 2 the component, step 3 the **diagram block** that puts a board in a note
(below).

```tsx
import { Whiteboard } from "../whiteboard/whiteboard"
import type { Board } from "../whiteboard/model/types"

;<Whiteboard board={board} onChange={(next) => save(next)} standalone />
```

`board` is read once, when the component mounts; after that the component holds its own history
(undo and redo included) and calls `onChange` with the whole board after every change.
`standalone` draws the full board (the main menu, history and zoom bars, tools at the bottom);
`false` draws the docs site's landing embed, with the tools in a corner.

## The diagram block

A block of type `diagram` (`src/blocks/registry.ts`) holds a board. **/diagram** or
**/whiteboard** in the slash menu makes the row a diagram; it is not offered by Turn into, since a
line of text has no board to become.

- **Storage.** The whole board is ONE props key, `diagram`, whose value is
  `{ "version": 1, "board": <Board> }` (`src/blocks/diagram.ts`). A save writes the key again:
  one value change in the event log, as any block edit is. Nothing in the data layer knows the
  type; the props validation takes any JSON value for a key no schema names.
  - `board` is the whiteboard's own model (`src/whiteboard/model/types.ts`: `Board`, `Item`,
    `Connector`, `Group`, below), never anything of diagram-ui's own. Its one type from the
    library is `Point`, which is `{ x, y }`. So the swap of `packages/diagram-ui` for the
    published package changes no stored data and needs no migration.
  - `version` is the shape's schema version (`DIAGRAM_VERSION`). A later change to the shape
    takes the next number and reads older values by theirs. A value with a version this build
    does not know draws as a notice, has no Open, and is never saved over. A value that is not
    a diagram's shape (no version, or a broken board) draws as blank.
- **In the note.** A diagram is a figure (`src/blocks/figure.ts`): the frame, the `align` and
  `size` handles and the caption (the block's text) are the ones a picture has. The board is
  drawn live and read-only by `DiagramView` (`components/block-editor/diagram-view.tsx`): the
  whiteboard's own `ItemNode`, `GroupNode` and `ConnectorEdge` in a `Diagram.Viewport` with no
  `Diagram.Editor`, which is diagram-ui's read-only mode. It is fitted to the board when it mounts
  (never past 100%), takes no pointer or focus (`inert`), and is drawn again when the board or
  the panel's width changes. Its colours are the whiteboard's tokens, which follow the theme.
- **Open.** The **Open** button in the panel's corner (it fades in on hover or on focus inside
  the figure, and stays shown on a touch screen) goes to
  `/diagrams/<id>` (`src/routes/_appRoot.diagrams.$.tsx`): the full `Whiteboard` under the page
  header, as the "Whiteboard in Ruminate" story mounts it. The page reads the board once and
  saves every change (`useSaveDiagram`, `src/hooks/diagram.ts`) as one `setProps` op, keeping the
  block's other keys. Back returns to the note, whose render already shows the change. A host
  passes `onOpenDiagram` to the editor (the note page, the Unassigned basket); without it, or in
  a read-only view, there is no Open.
- **Copy and paste.** Within Ruminate a paste links the block itself, read from the graph as it
  is (`resolveBlockSubtrees`), so its board comes with it. Markdown and a foreign app get the
  caption alone.

Not built yet: a board stored one key per element (finer sync, smaller events), and a board
that follows another device's save while it is open.

## The board

The board is plain JSON: three arrays. This is the shape a diagram block stores as the `board`
of its `diagram` key.

```ts
interface Board {
  items: Item[]
  connectors: Connector[]
  groups: Group[]
}
```

### Items

An item is a frame, a sticky note, a text, or one of eight shapes.

| Field             | Type                                                                                           | Notes                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `id`              | string                                                                                         | Unique on the board. New items get `new-<kind>-N`, copies `new-copy-N`, frames `new-frame-N`.   |
| `kind`            | `frame` `sticky` `rect` `ellipse` `diamond` `triangle` `star` `cylinder` `pill` `heart` `text` | A frame holds other items; the eight from `rect` to `heart` are the shapes.                     |
| `x`, `y`          | number                                                                                         | Position in the coordinates of the frame it sits in (`parent`), else of the board.              |
| `width`, `height` | number                                                                                         | The defaults per kind are in `model/kinds.ts` (`KINDS`).                                        |
| `text`            | string                                                                                         | A frame's name, a note's or shape's body, a text item's text.                                   |
| `colour`          | `black` `white` `yellow` `orange` `pink` `green` `blue` `violet`                               | A sticky's fill, a shape's fill, a frame's outline, a text's ink (`model/kinds.ts`, `COLOURS`). |
| `size`            | `S` `M` `L`                                                                                    | Text size.                                                                                      |
| `parent`          | string?                                                                                        | The frame or group that holds it.                                                               |
| `author`          | string?                                                                                        | A sticky note's author line.                                                                    |
| `align`           | `left` `centre` `right`?                                                                       | A shape's text alignment (default `centre`).                                                    |
| `stroke`          | Colour?                                                                                        | A shape's stroke colour when it differs from its fill.                                          |
| `line`            | `solid` `dashed` `dotted` `none`?                                                              | A shape's stroke style (default `solid`).                                                       |
| `weight`          | `thin` `medium` `thick`?                                                                       | A shape's stroke width (default `thin`).                                                        |
| `fit`             | `both` `height`?                                                                               | A text item sizes itself to its text in both directions, or in height only after a resize.      |

### Groups

A group has no geometry: it is a name over its members, which point at it with `parent`. Groups
nest, and a group may sit inside a frame. A group with fewer than two members is dissolved
(`pruneGroups`).

```ts
interface Group {
  id: string
  parent?: string
}
```

### Connectors

A connector runs between two ends: an item's id, or a free point `{ x, y }` on the board.

| Field                    | Type                                           | Notes                                                                              |
| ------------------------ | ---------------------------------------------- | ---------------------------------------------------------------------------------- |
| `id`                     | string                                         | New ones get `new-link-N` (drawn from an item) or `new-arrow-N` (drawn free).      |
| `from`, `to`             | string or `{ x, y }`                           |                                                                                    |
| `fromAnchor`, `toAnchor` | `{ x, y }`?                                    | Where it attaches on the item, as fractions of its box; absent aims at the centre. |
| `colour`                 | Colour                                         |                                                                                    |
| `line`                   | `solid` `dashed` `dotted`                      |                                                                                    |
| `weight`                 | `thin` `medium` `thick`                        |                                                                                    |
| `start`, `end`           | `none` `open` `arrow` `circle` `diamond` `bar` | The markers.                                                                       |
| `route`                  | `curved` `straight` `elbow`                    |                                                                                    |
| `hop`                    | `none` `arc` `gap`                             | How it crosses other connectors, on straight and elbow routes.                     |
| `bend`                   | number?                                        | A straight route's curvature, as a fraction of its chord.                          |
| `points`                 | `{ x, y }[]`?                                  | An elbow route's corners once a handle moved one; absent routes itself.            |
| `label`                  | string?                                        |                                                                                    |
| `labelAt`                | number?                                        | Where along the route, 0 to 1 (default 0.5).                                       |
| `labelSide`              | `left` `on` `right`?                           | Default `on`.                                                                      |
| `size`                   | `S` `M` `L`?                                   | The label's text size.                                                             |

The demo's own board is `SEED_BOARD` in `model/seed.ts`; `EMPTY_BOARD` is the blank one.

## Where things are

| Folder or file          | What it holds                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `model/types.ts`        | The shapes above.                                                                             |
| `model/kinds.ts`        | The kinds, their defaults, outlines and connect sides; the colours; text sizes; snapping.     |
| `model/connectors.ts`   | Routes, weights, line styles, the arc route, label geometry.                                  |
| `model/tree.ts`         | The parent tree: frames, groups, nesting and un-nesting, the open group.                      |
| `model/history.ts`      | Undo and redo as pure functions, and the hook over them.                                      |
| `model/clipboard.ts`    | Copy and paste with offsets and name mapping.                                                 |
| `model/arrange.ts`      | Bring forward and back, align, distribute.                                                    |
| `model/drop.ts`         | Drops into frames, removal, resize, connector moves.                                          |
| `model/connect.ts`      | Connecting into empty space, kind changes with re-anchoring, the draw tools' boxes, the look. |
| `ui/`                   | The parts: items, connectors, the toolbars and menus, the shortcut help, the frame.           |
| `whiteboard-editor.tsx` | The editor: every gesture and key.                                                            |
| `whiteboard.tsx`        | The component.                                                                                |
| `whiteboard.css`        | The demo's tokens, scoped under `.landing`.                                                   |

The README in `src/whiteboard/` has the module map against the bundle and the list of guesses.

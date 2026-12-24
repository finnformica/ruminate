# The whiteboard

The sticky-notes whiteboard and the diagram-ui library under it come from the private package
`@finnformica/whiteboard`. Its source is `packages/whiteboard/` in `finnformica/utilities`, with its
own docs (`packages/whiteboard/README.md`, `docs/whiteboard-package.md`). Ruminate has no copy of
that code: change the board in utilities, publish a version, then bump it here (below). The
**diagram block** puts a board in a note (below).

```tsx
import { Whiteboard, type Board } from "@finnformica/whiteboard"

;<Whiteboard board={board} onChange={(next) => save(next)} standalone />
```

- `@finnformica/whiteboard` exports the component, the board model (`Board`, `Item`,
  `Connector`, `Group`), the model helpers (`treeOf`, `groupLabelOf`, `frameOfConnector`) and the
  read-only parts (`ItemNode`, `GroupNode`, `ConnectorEdge`, `EXAMPLE_ROOT`).
- `@finnformica/whiteboard/diagram-ui` and `@finnformica/whiteboard/diagram-ui/<name>` are the
  diagram-ui port (`markers`, `shapes`, and the other subpaths).
- `@finnformica/whiteboard/styles.css` is the board's CSS. `src/styles/index.css` imports it
  before Tailwind. It holds its own `@source` line, so Tailwind scans the package's classes.
- `tsconfig.json` maps the `diagram-ui` subpaths to their `.d.ts` files with `paths`: its
  `"node"` module resolution does not read the package's `exports`.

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
  - `board` is the whiteboard's own model (`Board`, `Item`, `Connector`, `Group` of the
    package, below), never anything of diagram-ui's own. Its one type from the library is
    `Point`, which is `{ x, y }`. The move to the package changed no stored data.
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

The demo's own board is `SEED_BOARD`; `EMPTY_BOARD` is the blank one. Both are exports of the
package. The stories (`src/components/whiteboard/`) also draw `EFT_BOARD`, Finn's EFT test flow.

## The package

`@finnformica/whiteboard` is on GitHub Packages (`https://npm.pkg.github.com`), with restricted
access. `.npmrc` sends the `@finnformica` scope there and reads the token from
`NODE_AUTH_TOKEN`. The file holds no secret: this repo is public, so never commit a token.

### Set up a machine

1. Make a GitHub personal access token (classic) with the scope `read:packages`. GitHub
   Packages accepts only classic tokens for npm.
2. Set it as `NODE_AUTH_TOKEN` in your shell profile: `export NODE_AUTH_TOKEN=<token>`.
3. Run `npm ci`.

Without the token, `npm ci` and `npm install` fail with a 401 on the package. CI reads the
repo secret `NODE_AUTH_TOKEN` in each `npm ci` step (`.github/workflows/`). The Workers Build has
the same variable. A pull request from a fork gets no secrets, so its install fails.

### Take a new version

1. Publish the version from utilities (`docs/whiteboard-package.md` there).
2. Change the range of `@finnformica/whiteboard` in `package.json`, for example to `^0.2.0`.
3. Run `npm install`.
4. Commit `package.json` and `package-lock.json` together.

A patch or minor version inside the current range comes with `npm install` alone. The lockfile
still pins the exact version, so commit it in each case.

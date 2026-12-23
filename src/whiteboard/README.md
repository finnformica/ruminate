# The whiteboard (port)

The docs site of Claudio Scotto's **diagram-ui** carries a "Sticky notes" example: a whiteboard
of frames, sticky notes, shapes, text and connectors with a full toolbar, menus, undo and redo,
copy and paste, groups and keyboard shortcuts. This folder is that example, transcribed from the
site's minified bundle into readable, typed TypeScript, on the ported library in
`packages/diagram-ui` (PR #354). It is step 2 of three; step 3 puts the board into a note.
The data shape is in docs/whiteboard.md.

## Provenance

- The source is the site's JavaScript, downloaded on **2026-12-22**: the lazy chunk
  `lazy_0tzny3mnrlzy1.js` (105 KB, minified, no source map: module **19619**, the whole
  example, and 98061, its lazy entry), loaded with `lazy_14xekodqvxdwd.js` (the site's own
  helpers: tool buttons, tooltip wrappers, key glyphs, the history hook and buttons, the
  shortcut help) and `lazy_1mo4v7jexxqkl.js` (the per-import re-exports of the library, the
  Radix dropdown menu and the lucide icons). Two small modules come from the shared chunk
  `1v869mznf9j6w.js`: the example frame and the shared class strings.
- The chunk was read, split and transcribed, never executed. Public prop names, strings,
  data attributes, class strings and messages survived minification and are used as they are;
  local names are new. Where a name or a meaning is a guess, the code says so with a
  `TODO(port)` comment; they are listed at the end.
- Permission: the same personal permission Claudio Scotto gave for the library port
  (see `packages/diagram-ui/README.md`). No licence is published.

## Why `src/whiteboard/`, not a package

The library in `packages/diagram-ui` is a stand-in for an npm package and will be deleted at the
swap. The whiteboard is not: it is app code Ruminate owns and will adapt (step 3 binds it to a
block). An app folder keeps it in the app's lint, type-check and test runs with nothing to wire,
and lets step 3 move files without a package boundary in the way. A `packages/` folder would only
make sense if another app were to consume it; none is.

## Module map (chunk → files)

| Module (chunk)                      | Lines of the prettified chunk    | Files                                                                                                                                      |
| ----------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 19619 (`lazy_0tzny3mnrlzy1`)        | 54–332 (icons)                   | `ui/icons.tsx` (the lucide icons, `MenuIcon`, the shape and tool tables)                                                                   |
|                                     | 335–368 (`bn`, `bo`, `bp`, `bq`) | `ui/dropdown.tsx` (the main menu on Radix DropdownMenu)                                                                                    |
|                                     | 369–487 (`br`–`bu`)              | `model/kinds.ts` (the shape outlines and their connect sides)                                                                              |
|                                     | 495–700 (`bz`–`b9`)              | `model/kinds.ts` (kinds, colours, text sizes), `model/connectors.ts` (routes, weights, lines, the arc route), `model/seed.ts` (`cb`, `cc`) |
|                                     | 700–760 (`cd`–`cz`)              | `whiteboard-editor.tsx` (modifiers, collision, the chrome contexts), `ui/frame.tsx` (`cz`)                                                 |
|                                     | 761–2090 (`cA`)                  | `whiteboard-editor.tsx` (the editor)                                                                                                       |
|                                     | 2091–2290 (`cB`–`cJ`)            | `ui/main-menu.tsx` (the menu's sections), `whiteboard-editor.tsx` (settings)                                                               |
|                                     | 2290–2480 (`cK`–`cX`)            | `model/kinds.ts` (snapping), `model/connect.ts` (connecting into empty space), `model/tree.ts` (absolute positions, routed points)         |
|                                     | 2480–2560 (`cY`–`c3`)            | `ui/connector-edge.tsx` (`DrawingArrow`), `model/connect.ts` (the look), `ui/item-node.tsx` (`ItemPreview`)                                |
|                                     | 2560–2800 (`c4`–`dl`)            | `model/drop.ts`, `model/clipboard.ts`, `model/tree.ts`, `model/arrange.ts`                                                                 |
|                                     | 2800–3330 (`dm`–`d_`)            | `ui/item-node.tsx` (items, groups, text edit, handles, snap dots)                                                                          |
|                                     | 3330–3700 (`d0`–`ed`)            | `ui/markers.tsx`, `ui/connector-edge.tsx` (connectors, labels, bend and elbow handles)                                                     |
|                                     | 3700–4440 (`ee`–`eF`)            | `ui/selection-toolbar.tsx` (the style toolbar and its menus)                                                                               |
|                                     | 4440–4700 (`eG`–`eQ`)            | `ui/tools-toolbar.tsx` (the tools bar, the shape picker, the tool keys)                                                                    |
|                                     | 4700–4930 (`eR`–`e_`)            | `ui/view-toolbar.tsx` (history and zoom bars, the minimap, the zoom menu)                                                                  |
|                                     | 4930–4994 (`WhiteboardExample`)  | `whiteboard.tsx` (`Whiteboard`)                                                                                                            |
| 81558, 58679 (`lazy_14xekodqvxdwd`) | 5–640                            | `ui/tool-button.tsx` (tool buttons, the tools toolbar, tooltip wrappers)                                                                   |
| 21355                               | 640–660                          | `ui/keys.ts` (the ⌘ / Ctrl glyphs)                                                                                                         |
| 73010                               | 660–837                          | `model/history.ts` (`useHistory` and its pure functions), `ui/history-buttons.tsx`                                                         |
| 1546                                | 838–1212                         | `ui/shortcuts-help.tsx` (the `?` popover and the shortcut list)                                                                            |
| 11506 (`1v869mznf9j6w`)             | 5–90                             | `ui/frame.tsx` (`ExampleFrame`), `model/kinds.ts` (`boundsUnion`)                                                                          |
| 51689                               | 91–135                           | `ui/classes.ts`                                                                                                                            |

## Dependencies added

| Package                         | Why                                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `@radix-ui/react-dropdown-menu` | The main menu, the style toolbar's menus, the shape picker and the zoom menu are Radix dropdown menus in the chunk (module 61567).        |
| `@radix-ui/react-tooltip`       | Every tool button's tooltip (module 85649).                                                                                               |
| `@radix-ui/react-popover`       | The `?` shortcut help popover (module 48560).                                                                                             |
| `lucide-react`                  | The chunk's icons are lucide's (`createLucideIcon`); Ruminate had no lucide package.                                                      |
| `@fontsource-variable/geist`    | The site's font: its `.landing` rule sets `font-family: var(--font-geist)`, Geist from local woff2 files that are not in the attachments. |

Ruminate's `node_modules` already held the Radix primitives `cmdk` brings (dialog, portal, slot,
presence), none of which is a menu, a tooltip or a popover. The chunk's menus are left on Radix
rather than rewritten onto Base UI so that the DOM, the keyboard handling and the data attributes
the class strings key off (`data-highlighted`, `data-state`) stay the demo's.

## Styling

`whiteboard.css` carries the site's tokens as its compiled stylesheet defines them: the
`--landing-*` `light-dark()` values under `.landing`, the `--color-board-*` colours, the dark
toolbar's `inverse` colours, the text sizes `ui`/`small`/`label`, `--radius-card`,
`--shadow-float`, the `motion-reduce` variant that also honours the board's own "Reduce motion"
setting, and the Geist font. It is imported once from `src/styles/index.css` so Tailwind
generates the utilities the chunk's class strings name. `light-dark()` follows the
`color-scheme` Ruminate sets per theme, so the board switches with the app.

Two things about Ruminate's Tailwind setup needed care, both handled in `whiteboard.css`:

- Tokens that point at a variable (`--color-landing-surface: var(--landing-surface)`) are declared
  `@theme inline`, so each utility carries the `var()` itself, as the site's compiled CSS does.
  Declared plainly, Tailwind puts them on `:root`, where `--landing-*` is not set, and every
  landing colour and the accent resolve to nothing.
- `tailwind.config.cjs` replaces Tailwind's colour, spacing, font-size, radius and line-height
  scales with Ruminate's, and the app relies on some default names generating no CSS at all
  (`text-xs`, `bg-white`, `rounded-md`, spacing multiples outside its fixed scale). Adding those
  names to the theme changed the app's own stories (the visual-regression job caught it), so the
  whiteboard adds none of them. Instead its class strings spell those values out as arbitrary
  values, which compile to the same CSS as the chunk's: `text-xs` → `text-[0.75rem]/4`,
  `rounded-xs` → `rounded-[0.125rem]`, `rounded-md` → `rounded-[0.375rem]`, `bg-white/10` →
  `bg-[#fff]/10`, `text-black` → `text-[#000]`, `text-zinc-300` and `selection:bg-blue-300` →
  their oklch values, out-of-scale spacing (`bottom-7.75`, `left-15.5`, `w-62`, `px-4.5`,
  `size-3.5`, …) → the rem value (`bottom-[1.9375rem]`), and `--spacing(n)` inside arbitrary
  values → the rem value. These are the only places a class string differs from the chunk's.
  Where a shared name resolves to a Ruminate value (`rounded-xl`, `text-base`, `font-normal`,
  `leading-snug`), Ruminate's variable is set to Tailwind's default under `.landing` only.

## Behaviour not carried over

- **The landing page's install note.** With `standalone={false}` the chunk adds a "Zero
  dependencies" text aimed at the page's install button (`[data-landing-target="install"]`) once
  the viewport mounts. The code is here (`landingInstallNote`), but the target never exists in
  Ruminate, so it adds nothing.
- **The landing toolbar fade.** The site hides the selection toolbar until the whiteboard tab is
  the active example (`:root:not(:has(.landing-example[data-example=whiteboard][data-state=active]))`).
  The board is always active here, so only the fade-in transition is kept.
- **The portal container.** The chunk portals its menus and the selection toolbar into the page's
  `<main>` and measures against it. Here the board's own element is the container
  (`ui/portal-container.ts`).
- **The example registry.** The site chose the accent per example (`--example-accent`) from a
  registry; the whiteboard's value is written into the stylesheet.

## Guesses (`TODO(port)`)

- `whiteboard.tsx`: the example seeded its own board (`cb`, or the empty `cc` when standalone);
  the `board` prop takes its place and the seed stays the fallback. `standalone` defaults to
  `true` here (the chunk's default is `false`, the landing embed).
- `whiteboard.tsx`, `ui/portal-container.ts`, `ui/dropdown.tsx`, `ui/tools-toolbar.tsx`,
  `ui/view-toolbar.tsx`, `ui/selection-toolbar.tsx`: the site's page is the `.landing` scope and
  its `<main>` the element the menus and the selection toolbar portal into and measure against;
  here the board's own element is both.
- `whiteboard-editor.tsx` (`landingInstallNote`): the landing note's target never exists here.
- `whiteboard-editor.tsx` (`boardAnchor`): the chunk stores a connect request's anchors as the
  library hands them; the board's type holds the two fractions, which is all the library's
  connect modifiers produce, so the request's anchors are narrowed to numbers at the boundary.

## Library gaps

Nothing in `packages/diagram-ui` was changed. Each place the example needed something the ported
library lacks or types differently is worked around in this folder and marked `LIBRARY GAP`:

| Where in `packages/diagram-ui`         | Gap                                                                                                                                                                                                                       | Workaround here                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `src/types.ts:124` (`EdgeMoveRequest`) | The request `editor/edge-move.ts` passes to `onEdgeMove` carries `delta` and `reason`, which the chunk reads; the public type omits both (its own `TODO(port)` says the docs print no declaration).                       | `whiteboard-editor.tsx` widens the request with a local `EdgeMoveDetails` type at the call site. |
| `src/components/minimap.tsx:318`       | The parts are exported as `MinimapRoot`, `MinimapEdges`, `MinimapNodes`, `MinimapMask`, `MinimapViewportIndicator`; the docs and the chunk use `Diagram.Minimap.Root`, `.Edges`, `.Nodes`, `.Mask`, `.ViewportIndicator`. | `ui/view-toolbar.tsx` uses the long names.                                                       |

No bug that stopped the example from working was found in the library.

## The restyle stylesheet

PR #354's commit "diagram-ui examples: the look of the library's Sticky notes demo" adds
`src/components/diagram-ui-examples.css`: hand-written `.dx-*` classes for the three example
stories, scoped under `.dx`, with the same token values as this folder's `whiteboard.css`. The
whiteboard cannot consume it: its markup carries the chunk's Tailwind class strings verbatim
(`bg-landing-surface`, `text-ui`, `shadow-float/28`, …), which need the tokens as Tailwind theme
names, not as story classes. So `whiteboard.css` is the theme bridge, and both files cite the
same source stylesheet.

## The EFT test flow board

`model/eft-board.ts` is Finn's EFT test flow (the `EftTestFlow` story in
`src/components/diagram-ui-examples.stories.tsx`) redesigned as a board, to show the tool's breadth
and how the board looks inside Ruminate. Stories: `Whiteboard › EftTestFlow` (the bare board) and
`Whiteboard in Ruminate › EftTestFlow` (the board on a page with the app's sidebar and page header,
the app's layout without its service-worker hook). The redesign is one row of phases, left to
right, with the diagnosis below the test and the two feedback loops around the outside, so no
connector crosses another. What it uses:

- **Frames** per phase (Propose, Build, Test, Report, Diagnose), each in its own colour, with the
  items inside positioned relative to the frame.
- **Shapes by role**: a pill for the start and the end, rounded rectangles for the steps, a diamond
  for the decision.
- **Sticky notes** with an author line for the Jira hand-offs, and **text items** (one large title,
  one medium line) outside the frames.
- **A group** (the two inputs of the diagnosis) inside a frame.
- **Colours** from the demo's palette: violet, blue, green, pink, orange, yellow.
- **Shape strokes**: a medium weight on the pills, a dashed outline on the two input steps, left
  text alignment on those steps.
- **Connectors**: elbow, straight and curved routes; labels on the line and on one side; fixed
  anchors on both ends; medium weight on the pass and fail branches; coloured by phase; dashed
  orange feedback loops with open arrow heads.

## Size

The chunk is 5,001 lines prettified (105 KB minified), plus about 1,200 lines of site helpers in
the two companion chunks. The port is 35 files (the stylesheet and the tests included) and about 8,600 lines under
`src/whiteboard/`; the whole PR against the #354 branch is 41 files and about 9,200 lines.

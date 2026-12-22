// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
// The engine's type: what `useDiagramContext()` / `useEngine()` return, declared from the stores'
// interfaces (graph-store.ts, viewport-store.ts, edge-geometry-store.ts, culler.ts,
// layers-store.ts, selection-store.ts, focus-store.ts, edge-ends-store.ts, shortcuts-store.ts)
// plus the slots the components and the editor's features fill in.
import type { Culler } from "./culler"
import type { EdgeEndsStore } from "./edge-ends-store"
import type { EdgeGeometryStore } from "./edge-geometry-store"
import type { FocusStore } from "./focus-store"
import type { GraphStore } from "./graph-store"
import type { LayersStore } from "./layers-store"
import type { DEFAULT_MESSAGES } from "./messages"
import type { SelectionStore } from "./selection-store"
import type { ShortcutsStore } from "./shortcuts-store"
import type { ViewportStore } from "./viewport-store"
import type { EdgeContentEntry } from "../components/edge-cutout"
import type { PathEditHandle } from "../components/edge-path-handles"
import type { SelectionBoxClaim } from "../components/selection-box"
import type { SelectionToolbarEntry } from "../components/selection-toolbar"
import type {
  groupLiveBoundsStoreCreate,
  liveOverridesStoreCreate,
} from "../geometry/live-geometry"
import type { defaultAnimationEnv, runTransition } from "../motion/transitions"
import type {
  DiagramApi,
  EdgeId,
  FocusChangeReason,
  ItemId,
  NodeChange,
  NodeId,
  Transition,
  ViewportChangeReason,
} from "../types"

// ---- Types owned by other modules, named here for the stores

/** The animation environment (`frames`, `reducedMotion`) transitions run in. */
export type AnimationEnv = typeof defaultAnimationEnv
/** Reads the CSS timing (`--diagram-transition-*`) a `css` transition uses. */
export type CssTimingReader = NonNullable<Parameters<typeof runTransition>[6]>
/** The live geometry overrides of nodes being dragged, resized or in transition. */
export type MotionStore = ReturnType<typeof liveOverridesStoreCreate>
/** Each group's live bounds relative to its own position. */
type GroupBoundsStore = ReturnType<typeof groupLiveBoundsStoreCreate>
/** The Root's messages, defaults merged with the `messages` prop. */
export type DiagramMessages = typeof DEFAULT_MESSAGES

// ---- Small stores

/** A get/set/subscribe slot for one element (the background, overlay, edge-handles and content elements). */
export interface SlotStore<T> {
  get(): T | null
  set(value: T | null): void
  subscribe(listener: () => void): () => void
}

/** Which interactions are under way (pan, pinch, wheel, a drag, a keyboard move, ...), by name. */
export interface InteractionStore {
  active(): boolean
  /** An interaction other than a view move is under way. */
  editing(): boolean
  /** An editing interaction other than a keyboard move is under way (the selection toolbar hides). */
  hidesToolbar(): boolean
  has(name: string): boolean
  set(name: string, on: boolean): void
  subscribe(listener: () => void): () => void
}

/** The Root's live region: one pending message per channel, coalesced over 150ms. */
export interface Announcer {
  announce(channel: string, message: string): void
  withdraw(channel: string): void
  dispose(): void
}

/** The focusable element registered per item, used to land focus and to follow a culled item. */
interface ItemsRegistry {
  get(id: ItemId): HTMLElement | undefined
  register(id: ItemId, element: HTMLElement): () => void
}

export interface RevealOptions {
  reason?: ViewportChangeReason
  /** Read the settled geometry rather than the animating one. */
  settled?: boolean
  transition?: Transition
}

export interface FocusItemOptions {
  reason?: FocusChangeReason
  /** Pan the item into view (default true). */
  reveal?: boolean
  /** For an edge: the node or port it was reached from. */
  from?: ItemId
}

// ---- The handles the editor's features and the components put in the engine's slots
// TODO(port): these are read from how viewport.tsx calls them and editor.tsx builds them.

/** What a feature's `claim` returns when it takes a press: the press is fed its moves and its end. */
export interface DragPress {
  move(event: PointerEvent, replay?: boolean): unknown
  end(completed: boolean, event?: PointerEvent): void
  /** True when the feature handles the click itself, so pointer-up must not select. */
  ownsClick?: boolean
}

/** An editor feature's handle: it may claim a press, a key, an arrow nudge or Tab, and is told of blurs. */
interface FeatureHandle {
  claim(event: PointerEvent, viewport: HTMLElement): DragPress | null
  key(event: KeyboardEvent, viewport: HTMLElement): boolean
  nudge?(event: KeyboardEvent, viewport: HTMLElement): boolean
  tab?(event: KeyboardEvent, viewport: HTMLElement): boolean
  blur(target: EventTarget | null, relatedTarget: EventTarget | null): void
  /** A keyboard move's cancel (the selection toolbar's Escape). */
  cancelKeyboardMove?(event: unknown): void
}

/** The draw layer's press: it is done once the drawing finished, by any road. */
export interface DrawPress {
  readonly done: boolean
  move(event: PointerEvent): void
  end(event: PointerEvent | null): void
}

export interface DrawHandle {
  claim(event: PointerEvent, viewport: HTMLElement): DrawPress | null
}

export type DeleteKeyHandler = (event: KeyboardEvent, viewport: HTMLElement) => boolean

/** The editor's answer to a node's drop: it arrived where the app put it. */
type DropArrivedHandler = (id: NodeId, box: Omit<NodeChange, "id">) => boolean

// ---- The engine

export interface Engine {
  store: GraphStore
  viewport: ViewportStore
  culler: Culler
  motion: MotionStore
  groups: GroupBoundsStore
  selection: SelectionStore
  edges: EdgeGeometryStore
  layers: LayersStore
  background: SlotStore<HTMLElement>
  overlay: SlotStore<HTMLElement>
  edgeHandles: SlotStore<HTMLElement>
  content: SlotStore<HTMLElement>
  interaction: InteractionStore
  selectionToolbar: { current: SelectionToolbarEntry | null }
  shortcuts: ShortcutsStore
  /** Elements portalled out of the viewport that still count as inside the diagram (focus-wise). */
  portalled: Set<Element>
  /** The node is inside the viewport element or a portalled element. */
  contains(node: Node | null | undefined): boolean
  selectionBox: { current: SelectionBoxClaim | null }
  draw: { current: DrawHandle | null }
  nodeDrag: { current: FeatureHandle | null }
  nodeResize: { current: FeatureHandle | null }
  deleteKey: { current: DeleteKeyHandler | null }
  connect: { current: FeatureHandle | null }
  pathEdit: { current: PathEditHandle | null }
  /** The edge contents registered per edge. */
  contents: Map<EdgeId, Set<EdgeContentEntry>>
  /** Called when an edge content moved or resized. */
  contentChanged: Set<() => void>
  contentMove: { current: FeatureHandle | null }
  edgeMove: { current: FeatureHandle | null }
  dropArrived: { current: DropArrivedHandler | null }
  /** What `useDiagram()` returns. */
  api: DiagramApi
  viewportElement: { current: HTMLElement | null }
  focus: FocusStore
  ends: EdgeEndsStore
  items: ItemsRegistry
  /** Focuses an item: mounts it first when culled, waits up to a second for one not registered yet. */
  focusItem(id: ItemId, options?: FocusItemOptions): void
  /** Why focus last moved, for `onFocusChange`. */
  focusReason: { current: FocusChangeReason }
  /** Pans the least it takes to bring an item into the open area (24px margin). */
  reveal(id: ItemId, options?: RevealOptions): void
  /** True while the engine itself is landing focus on an element. */
  landing: { current: boolean }
  messages: { current: DiagramMessages }
  announce(channel: string, message: string): void
  withdraw(channel: string): void
  announcer: { current: Announcer | null }
  summaryId: string
}

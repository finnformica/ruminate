// Ported from the docs site's whiteboard example (module 19619): the lucide
// icons it inlines (T..bg), the menu icon wrapper (eC), the pill icon drawn
// inline in bS, and the icon tables bS (SHAPE_OPTIONS), bN (TEXT_ALIGNS),
// dj/dk (the align and distribute icons), eG (TOOL_ITEMS) and eH (SHAPE_TOOL_ITEMS).
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  Circle,
  Cylinder,
  Diamond,
  Frame,
  Heart,
  Square,
  Star,
  StickyNote,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignStart,
  Triangle,
  Type,
} from "lucide-react"
import type { ComponentProps, ReactNode } from "react"
import type { AlignEdge, DistributeAxis } from "../model/arrange"
import { KINDS } from "../model/kinds"
import type { ItemKind, ShapeKind, TextAlign } from "../model/types"

export {
  AlignStartVertical,
  ChevronDown,
  Ellipsis,
  Group,
  PencilLine,
  Shapes,
  Trash,
  Ungroup,
} from "lucide-react"

/** A 24-unit stroked svg for a menu or toolbar icon drawn by hand (eC). */
export function MenuIcon(props: ComponentProps<"svg">) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    />
  )
}

/** The pill shape's icon, which lucide has no icon for. */
function PillIcon() {
  return (
    <MenuIcon>
      <rect x={2} y={6.5} width={20} height={11} rx={5.5} />
    </MenuIcon>
  )
}

export interface ShapeOption {
  value: ShapeKind
  name: string
  icon: ReactNode
  /** The key that picks the shape tool, when it has one. */
  key?: string
}

/** The shapes in the order the shape menu lists them (bS). */
export const SHAPE_OPTIONS: ShapeOption[] = [
  { value: "rect", name: KINDS.rect.name, icon: <Square />, key: "B" },
  { value: "ellipse", name: KINDS.ellipse.name, icon: <Circle />, key: "O" },
  { value: "diamond", name: KINDS.diamond.name, icon: <Diamond />, key: "D" },
  { value: "triangle", name: KINDS.triangle.name, icon: <Triangle /> },
  { value: "star", name: KINDS.star.name, icon: <Star /> },
  { value: "cylinder", name: KINDS.cylinder.name, icon: <Cylinder /> },
  { value: "pill", name: KINDS.pill.name, icon: <PillIcon /> },
  { value: "heart", name: KINDS.heart.name, icon: <Heart /> },
]

/** The text alignments with their names and icons (bN). */
export const TEXT_ALIGNS: Record<TextAlign, { name: string; icon: ReactNode }> = {
  left: { name: "Align text left", icon: <TextAlignStart /> },
  centre: { name: "Align text centre", icon: <TextAlignCenter /> },
  right: { name: "Align text right", icon: <TextAlignEnd /> },
}

/** The icons of the align menu entries (dj). */
export const ALIGN_ICONS: Record<AlignEdge, ReactNode> = {
  left: <AlignStartVertical />,
  centre: <AlignCenterVertical />,
  right: <AlignEndVertical />,
  top: <AlignStartHorizontal />,
  middle: <AlignCenterHorizontal />,
  bottom: <AlignEndHorizontal />,
}

/** The icons of the distribute menu entries (dk). */
export const DISTRIBUTE_ICONS: Record<DistributeAxis, ReactNode> = {
  horizontal: <AlignHorizontalDistributeCenter />,
  vertical: <AlignVerticalDistributeCenter />,
}

export interface ToolItem {
  kind: ItemKind
  name: string
  icon?: ReactNode
  key: string
}

/** The tools bar's item tools: frame, text and sticky note (eG). */
export const TOOL_ITEMS: ToolItem[] = [
  { kind: "frame", name: "Frame", icon: <Frame />, key: "F" },
  { kind: "text", name: "Text", icon: <Type />, key: "T" },
  { kind: "sticky", name: "Sticky note", icon: <StickyNote />, key: "S" },
]

/** The shapes that have a key of their own, as tools (eH). */
export const SHAPE_TOOL_ITEMS: ToolItem[] = SHAPE_OPTIONS.flatMap(({ value, name, key }) =>
  key ? [{ kind: value, name, key }] : [],
)

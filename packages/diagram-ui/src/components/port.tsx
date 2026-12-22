// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { memo, useContext, useLayoutEffect, useRef } from "react"
import { useItemFocusAttrs } from "./item-state-attrs"
import { anchorOffsetCss } from "./path-handles"
import { Slot } from "./slot"
import { ParentNodeContext, useEngine } from "../engine/contexts"
import { memoComparator } from "../engine/memo-compare"
import { useMergedRefs } from "../engine/react-utils"
import { resolveAnchor } from "../geometry/anchor"

// The Diagram.Port component (memo, anchor-aware comparator): registers the port on its node, positions itself at the anchor, role=group aria-roledescription=port
export let Port = memo(function ({
  ref: a,
  ...d
}) {
  let e,
    f,
    g,
    {
      id: h,
      label: i,
      anchor: j,
      asChild: k = false,
      style: l,
      children: m,
      ...n
    } = d,
    {
      store: o,
      culler: p
    } = useEngine("Diagram.Port"),
    q = useContext(ParentNodeContext);
  if (undefined === q) throw Error("[diagram-ui] Diagram.Port must be rendered inside a Diagram.Node.");
  let r = useRef(null),
    s = useMergedRefs(a, r);
  e = useRef(null), f = () => ({
    node: q,
    anchor: j,
    label: i
  }), useLayoutEffect(() => {
    let a = o.registerPort(h, f());
    return e.current = a, () => {
      p.isVisible(q) ? a.unregister() : a.detach(), e.current === a && (e.current = null);
    };
  }, [o, p, h, q]), g = resolveAnchor(j), useLayoutEffect(() => {
    e.current?.update(f());
  }, [q, g.x, g.y, g.offsetX, g.offsetY, i]);
  let t = resolveAnchor(j),
    u = useItemFocusAttrs("Diagram.Port", h, r, true, n["aria-describedby"], true),
    v = {
      ...l,
      position: "absolute",
      left: anchorOffsetCss(t.x, t.offsetX),
      top: anchorOffsetCss(t.y, t.offsetY),
      translate: "-50% -50%"
    },
    Component = k ? Slot : "div";
  return <Component ref={s} role="group" aria-roledescription="port" aria-label={n["aria-labelledby"] ? undefined : i} data-id={h} data-diagram-port="" {...n} {...u} style={v}>{m}</Component>;
}, memoComparator("Diagram.Port", ["anchor"]));
Port.displayName = "Diagram.Port";

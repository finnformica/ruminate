// Ported from diagram-ui's docs-site bundle (module 12344). See README.md.
import { useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { VISUALLY_HIDDEN_STYLE } from "./selection-box"
import { itemAccessibleName, onNextFrame, timerAfter } from "../editor/node-drag-helpers"
import { EngineContext, GridSizeContext } from "../engine/contexts"
import { createEngine } from "../engine/engine"
import { DEFAULT_MESSAGES, POINT_END_MESSAGE, itemNameOf } from "../engine/messages"

// Diagram.Root, L15686-15894. Props: children, selection, defaultSelection, onSelectionChange, selectionMode (default 'multiple'), onFocusChange, gridSize (default 16, provided through dc), messages. Builds a `diagram-summary<useId>` id and creates the store once with dg(initialSelection, summaryId). Merges `messages` over the defaults cN (shallow, with `shortcuts` merged one level deeper) in a useMemo and writes it to store.messages.current every render. A deps-less layout effect pushes selection options {controlled, mode, onChange -> onSelectionChange(ids, {reason, added, removed})}, applies a controlled `selection`, flushes the store and refreshes the shortcut list. A second layout effect builds the announcer (150ms timer, one pending message per kind, newest kind last; identical text is blanked and rewritten next frame so it is re-read; dispose on unmount), stores it in store.announcer, and announces selection changes (itemSelected / itemDeselected / selectionChanged / selectionCleared, by label via fB; navigation changes always as a count; reason 'unmount' is not announced). A third layout effect tracks the focus reason with window-capture pointerdown/keydown listeners, calls onFocusChange(id, {reason}) when the focused id changes ('unmount' when focus went to null and the store no longer has the old id), then writes the shared summary element's text: nodeSummary({selected, nested: childrenOf(id).size, outgoing, incoming, connectedTo (labels; a free end is `pointEnd`)}) or portSummary({node label, outgoing, incoming, connectedTo via cP portEnd naming}). Renders the store context (c5), the gridSize context (dc) around the children, then the polite atomic live region (`data-diagram-announcer`, visually hidden with hA) and the `hidden` summary div (`data-diagram-summary`, id = summaryId).
export function Root({
  children: a,
  selection: d,
  defaultSelection: e,
  onSelectionChange: f,
  selectionMode: g = "multiple",
  onFocusChange: h,
  gridSize: i = 16,
  messages: j
}) {
  let k,
    l = `diagram-summary${useId().replace(/[^\w-]/g, "")}`,
    [m] = useState(() => createEngine(d ?? e ?? [], l)),
    n = undefined !== d,
    o = useMemo(() => function (a) {
      if (!a) return DEFAULT_MESSAGES;
      let {
          shortcuts: b,
          ...c
        } = a,
        d = {
          ...DEFAULT_MESSAGES
        };
      for (let [a, b] of Object.entries(c)) undefined !== b && (d[a] = b);
      for (let [a, c] of (d.shortcuts = {
        ...DEFAULT_MESSAGES.shortcuts
      }, Object.entries(b ?? {}))) undefined !== c && (d.shortcuts[a] = c);
      return d;
    }(j), [j]);
  m.messages.current = o, useLayoutEffect(() => {
    m.selection.setOptions({
      controlled: n,
      mode: g,
      onChange: a => f?.(a.ids, {
        reason: a.reason,
        added: a.added,
        removed: a.removed
      })
    }), d && m.selection.setValue(d), m.store.flush(), m.shortcuts.refresh();
  });
  let p = useRef(null);
  useLayoutEffect(() => {
    let a = function (a) {
      let b = a.setTimer ?? timerAfter,
        c = a.nextFrame ?? onNextFrame,
        d = new Map(),
        e = null,
        f = "",
        g = false;
      function h() {
        if (e = null, g || 0 === d.size) return;
        let b = [...d.values()].join(" ");
        d.clear(), b === f ? (a.write(""), c(() => {
          g || a.write(b);
        })) : a.write(b), f = b;
      }
      return {
        announce(a, c) {
          !g && c && (d.delete(a), d.set(a, c), e ??= b(h, 150));
        },
        withdraw(a) {
          d.delete(a);
        },
        dispose() {
          g = true, e?.(), e = null, d.clear();
        }
      };
    }({
      write(a) {
        p.current && (p.current.textContent = a);
      }
    });
    m.announcer.current = a;
    let b = m.selection.subscribeAll(b => {
      "unmount" !== b.reason && a.announce("selection", function (a, b, c) {
        let d = b.ids.length;
        if (0 === d) return a.selectionCleared;
        if (b.navigation) return a.selectionChanged(d);
        let [e] = b.added,
          [f] = b.removed;
        return 1 === b.added.length && 0 === b.removed.length && undefined !== e ? a.itemSelected(c(e), d) : 1 === b.removed.length && 0 === b.added.length && undefined !== f ? a.itemDeselected(c(f), d) : a.selectionChanged(d);
      }(m.messages.current, b, a => itemAccessibleName(m, a)));
    });
    return () => {
      b(), m.announcer.current = null, a.dispose();
    };
  }, [m, p]);
  let q = useRef(null);
  return k = useEffectEvent((a, b) => h?.(a, {
    reason: b
  })), useLayoutEffect(() => {
    let {
        focus: a,
        store: b,
        selection: c,
        focusReason: d
      } = m,
      e = null,
      f = () => {
        let f = a.getFocused();
        if (f !== e) {
          let a = null !== e && null === f && !b.has(e);
          e = f, k(f, a ? "unmount" : d.current);
        }
        if (null === f || !q.current) return;
        let {
          messages: g
        } = m;
        b.getNode(f) ? q.current.textContent = g.current.nodeSummary(function (a, b, c, d = POINT_END_MESSAGE) {
          let e = 0,
            f = 0,
            g = [],
            h = new Set();
          for (let c of a.edgesOf(b)) {
            let i = a.getEdge(c);
            if (!i) continue;
            i.from === b && e++, i.to === b && f++;
            let j = i.from === b ? i.to : i.from;
            j === b || h.has(j) || (h.add(j), g.push(null === j ? d : a.getNode(j)?.label ?? j));
          }
          return {
            selected: c,
            nested: a.childrenOf(b).size,
            outgoing: e,
            incoming: f,
            connectedTo: g
          };
        }(b, f, c.isSelected(f), g.current.pointEnd)) : b.getPort(f) && (q.current.textContent = g.current.portSummary(function (a, b, c) {
          let d = a.getPort(c),
            e = {
              node: d ? a.getNode(d.node)?.label ?? d.node : "",
              outgoing: 0,
              incoming: 0,
              connectedTo: []
            };
          if (!d) return e;
          let f = new Set();
          for (let g of a.edgesOf(d.node)) {
            let d = a.getEdge(g);
            if (!d || d.fromPort !== c && d.toPort !== c) continue;
            let h = d.fromPort === c;
            h ? e.outgoing++ : e.incoming++;
            let i = h ? d.toPort ?? d.to : d.fromPort ?? d.from;
            i === c || f.has(i) || (f.add(i), e.connectedTo.push(null === i ? b.pointEnd : itemNameOf(a, b, i)));
          }
          return e;
        }(b, g.current, f)));
      },
      g = () => {
        d.current = "pointer";
      },
      h = () => {
        d.current = "keyboard";
      };
    window.addEventListener("pointerdown", g, true), window.addEventListener("keydown", h, true);
    let i = a.subscribeAll(f),
      j = b.subscribe(f),
      l = c.subscribeAll(f);
    return f(), () => {
      window.removeEventListener("pointerdown", g, true), window.removeEventListener("keydown", h, true), i(), j(), l();
    };
  }, [m, q]), <EngineContext.Provider value={m}><GridSizeContext.Provider value={i}>{a}</GridSizeContext.Provider><div ref={p} aria-live="polite" aria-atomic="true" data-diagram-announcer="" style={VISUALLY_HIDDEN_STYLE} /><div ref={q} id={m.summaryId} hidden data-diagram-summary="" /></EngineContext.Provider>;
}

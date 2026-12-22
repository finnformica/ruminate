// Ported from diagram-ui's docs-site bundle (module 25461). See README.md.
import { useContext, useLayoutEffect, useMemo, useRef } from "react"
import { createPortal } from "react-dom"
import { useMirroredEdgeState } from "./edge-dom-hooks"
import { EdgePathHandlesContext, PATH_END_KEYS, modifierKeysOf, pathHandleKindOf } from "./edge-path-handle"
import { centeredTranslate, useEdgeContext } from "./edge"
import { isItemOrContainer } from "./item-selectors"
import { Node } from "./node"
import { diagramPointerTracker, markItemPending, nextFrame, onEscapeCapture, settledAnnouncer } from "../editor/editor-dom-utils"
import { editorMessagesOf } from "../editor/editor-messages"
import { nudgeDeltaForKey } from "../editor/node-drag-helpers"
import { EditorContext, useEngine } from "../engine/contexts"
import { edgeEndName } from "../engine/messages"
import { useMergedRefs, useSubscription } from "../engine/react-utils"
import { plainValueEqual } from "../motion/edge-compare"
import { pointAdd, pointSub } from "../motion/path-geometry"
import { normalizePathConfig } from "../paths/path-config"
import { nearestPointOnRoute, pathWithoutEnds, routeAnchorOf, routeAnchorResolve, routeSegmentsOf } from "../paths/path-points"

// 'Diagram.EdgePathHandles' display name
export let EDGE_PATH_HANDLES_NAME = "Diagram.EdgePathHandles",
  EdgePathHandles = function ({
    children: a,
    style: e,
    ref: f,
    ...g
  }) {
    let h,
      i = useEdgeContext(EDGE_PATH_HANDLES_NAME),
      j = useEngine(EDGE_PATH_HANDLES_NAME),
      {
        edgeHandles: k,
        selection: l,
        focus: m,
        ends: n
      } = j,
      o = useContext(EditorContext),
      p = useRef(null),
      q = useMergedRefs(f, p),
      r = useSubscription(k.subscribe, k.get),
      s = !!r && !!o?.enabled && !!o.editPath,
      t = useMemo(() => function (a, b) {
        let {
            store: c,
            edges: d
          } = a,
          e = new Set(),
          f = null,
          g = null,
          h = null,
          i = null;
        function j() {
          let a = c.getEdge(b),
            e = a ? d.points(b, true) : null;
          if (!a || !e) {
            g = null;
            return;
          }
          let f = pathWithoutEnds(a.path);
          if (g && plainValueEqual(g.points, e) && plainValueEqual(g.route.path, f)) return;
          let h = d.get(b);
          g = {
            route: {
              path: f,
              segments: routeSegmentsOf(f, e, h ? {
                from: h.from.normal,
                to: h.to.normal
              } : {})
            },
            points: e
          };
        }
        function k(a, e) {
          let f = e ? function (a, e) {
            let {
              position: f
            } = a.props.current;
            if ("function" == typeof f) {
              let a = c.getEdge(b),
                g = d.draft(b) ?? a?.path;
              return g ? f({
                path: pathWithoutEnds(g),
                points: e
              }) : null;
            }
            if (!g) return null;
            let j = a.anchor,
              k = j && j.settled === g.points && plainValueEqual(j.point, f) ? j.value : routeAnchorOf(f, g.points);
            return (a.anchor = {
              settled: g.points,
              point: {
                x: f.x,
                y: f.y
              },
              value: k
            }, a === h && i && e.length !== g.points.length) ? pointAdd(nearestPointOnRoute(e, pointSub(i, k.offset)), k.offset) : routeAnchorResolve(k, g.points, e);
          }(a, e) : null;
          a.at = f;
          let {
            element: j
          } = a;
          f ? (j.style.translate = centeredTranslate(f), j.hidden && (j.hidden = false)) : j.hidden || (j.hidden = true);
        }
        let l = {
          edge: b,
          attach(a) {
            f = a;
          },
          element: () => f,
          register: a => (a.anchor = null, e.add(a), l.place(a), () => {
            e.delete(a), h === a && (h = null);
          }),
          place(a) {
            j();
            let c = d.points(b);
            if (a) k(a, c);else for (let a of e) k(a, c);
          },
          handles: () => [...e].filter(a => null !== a.at && a.element.isConnected).sort((a, b) => a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1),
          setActive(a, b = null) {
            let c = a ?? null,
              d = h;
            h = c, i = c ? b : null, d && d !== c && (d.element.removeAttribute("data-active"), l.place(d)), c && (c.element.setAttribute("data-active", ""), l.place(c)), f && (c ? f.setAttribute("data-editing-path", "") : f.removeAttribute("data-editing-path"));
          },
          route: () => (j(), g?.route ?? null),
          subscribe(a) {
            let e = d.subscribe(b, a),
              f = c.subscribe(c => {
                c.affectedEdges.includes(b) && a();
              });
            return () => {
              e(), f();
            };
          }
        };
        return l;
      }(j, i.id), [j, i.id]),
      u = useSubscription(t.subscribe, t.route);
    if (h = !!o && o.enabled && o.editPath, useLayoutEffect(() => {
      if (!h || !o) return;
      let a = o.pathUsers;
      if (a.count++, 1 === a.count) {
        let b = function (a, b) {
          let {
              store: c,
              edges: d,
              items: e,
              interaction: f
            } = a,
            g = b => a.announce("path", b),
            h = (a, b, c) => {
              a && (c ? a.setAttribute(b, "") : a.removeAttribute(b));
            },
            i = settledAnnouncer(c, g),
            j = i.when,
            k = null;
          function l(b) {
            let d = c.getEdge(b);
            if (!d) return b;
            let e = edgeEndName(c, editorMessagesOf(a.messages.current), d, "from"),
              f = edgeEndName(c, editorMessagesOf(a.messages.current), d, "to");
            return d.label ?? editorMessagesOf(a.messages.current).edgeName(e, f);
          }
          let m = a => a.handles[a.current];
          function n(a, g, i) {
            c.flush();
            let j = b.pathHandles.get(g),
              l = c.getEdge(g),
              m = d.points(g),
              n = j?.handles() ?? [],
              o = i ?? n[0];
            if (!j || !l || !m || !o?.at || d.carries(g)) return null;
            let p = Math.max(0, n.indexOf(o)),
              q = {
                reason: a,
                edge: g,
                view: j,
                handles: n.includes(o) ? n : [o],
                current: p,
                base: pathWithoutEnds(l.path),
                points: m,
                start: o.at,
                delta: {
                  x: 0,
                  y: 0
                },
                draft: null,
                offKeys: null
              };
            return k = q, h(e.get(g), "data-editing-path", true), f.set("path", true), j.setActive(o, o.at), q;
          }
          function o(a) {
            k === a && (k = null), a.offKeys?.(), h(e.get(a.edge), "data-editing-path", false), a.view.setActive(null), f.set("path", false);
          }
          function p(b, c = false) {
            k === b && (o(b), b.draft && d.setDraft(b.edge, null), c || g(editorMessagesOf(a.messages.current).pathEditCanceled));
          }
          function q(a, b) {
            let e = c.getEdge(a.edge),
              f = b && e ? function (a, b) {
                let c = {
                  ...normalizePathConfig(b)
                };
                for (let b of PATH_END_KEYS) undefined !== a[b] && (c[b] = a[b]);
                return c;
              }(e.path, b) : null;
            (f || a.draft) && (a.draft = f, d.setDraft(a.edge, f));
          }
          function r(a, b) {
            let c = m(a),
              e = c?.props.current.onMove;
            if (!c || !e) return;
            let f = pointAdd(a.start, a.delta),
              g = d.markerLengths(a.edge),
              h = e({
                edgeId: a.edge,
                path: a.base,
                points: a.points,
                start: a.start,
                at: f,
                delta: a.delta,
                reason: a.reason,
                modifiers: b,
                markers: {
                  start: g.start ?? 0,
                  end: g.end ?? 0
                }
              });
            k === a && (a.view.setActive(c, f), q(a, h));
          }
          function s(f) {
            let g,
              h = c.getEdge(f.edge),
              i = f.draft;
            if (!h || !i || plainValueEqual(i, h.path)) return void p(f, true);
            o(f);
            let m = f.edge,
              n = h.path;
            d.holdDraft(m);
            let q = d.draft(m),
              r = d.points(m) ?? f.points,
              s = {
                edgeId: m,
                path: pathWithoutEnds(i),
                ends: {
                  from: {
                    ...r[0]
                  },
                  to: {
                    ...r[r.length - 1]
                  }
                }
              },
              t = j(() => {
                let b = c.getEdge(m);
                return b && !plainValueEqual(b.path, n) ? editorMessagesOf(a.messages.current).pathChanged(l(m)) : null;
              }),
              u = b.props.current.onEdgePathChange?.(s);
            t(u);
            let v = () => nextFrame(() => {
              g?.(), k?.edge !== m && d.draft(m) === q && d.setDraft(m, null);
            });
            u && "function" == typeof u.then ? (g = markItemPending(e, m), u.then(v, v)) : v();
          }
          function t(a) {
            let b = m(a),
              e = b?.props.current.onRemove,
              f = c.getEdge(a.edge),
              g = a.draft ?? f?.path,
              h = d.points(a.edge),
              i = b?.at && e && g && h ? e({
                edgeId: a.edge,
                path: pathWithoutEnds(g),
                points: h,
                at: b.at,
                reason: a.reason
              }) : null;
            return k === a && (i ? (q(a, i), s(a), true) : ("pointer" === a.reason && p(a, true), false));
          }
          function u(b, c = "") {
            let d = m(b);
            if (!d) return;
            let e = pathHandleKindOf(d),
              f = b.handles.filter(a => pathHandleKindOf(a) === e),
              h = editorMessagesOf(a.messages.current).pathHandle(e, f.indexOf(d) + 1, f.length);
            g(c ? `${c} ${h}` : h);
          }
          return {
            handle: {
              claim: function (d, e) {
                if (k?.reason === "keyboard" && p(k), 0 !== d.button || k || d.defaultPrevented || !b.props.current.onEdgePathChange || f.has("connect")) return null;
                c.flush();
                let g = function (a, c) {
                  let d = a?.closest?.("[data-diagram-path-handle]"),
                    e = d?.closest("[data-diagram-path-handles]");
                  if (!d || !e || !c.contains(e)) return null;
                  let f = e.getAttribute("data-diagram-path-handles") ?? "",
                    g = b.pathHandles.get(f)?.handles().find(a => a.element === d);
                  return g ? {
                    edge: f,
                    entry: g
                  } : null;
                }(d.target, e);
                if (!g?.entry.props.current.onMove) return null;
                let h = {
                    x: d.clientX,
                    y: d.clientY
                  },
                  i = diagramPointerTracker(a, d),
                  j = null,
                  l = false;
                return {
                  move(a) {
                    if (l) return false;
                    if (!j) {
                      if (3 >= Math.hypot(a.clientX - h.x, a.clientY - h.y)) return false;
                      if (!(j = n("pointer", g.edge, g.entry))) return l = true, false;
                      window.getSelection?.()?.removeAllRanges();
                      let b = j,
                        c = onEscapeCapture(() => {
                          l = true, p(b);
                        });
                      b.offKeys = c;
                    }
                    return k === j && (j.delta = i(a).delta, r(j, modifierKeysOf(a)), true);
                  },
                  end(a) {
                    l || (l = true, j && (a ? s(j) : p(j)));
                  }
                };
              },
              remove(a, c) {
                if (!b.props.current.onEdgePathChange || !c.props.current.onRemove) return;
                k && p(k, true);
                let d = n("pointer", a, c);
                d && !t(d) && p(d, true);
              },
              key(e, f) {
                let g = k;
                if (g?.reason === "keyboard") return function (a, e) {
                  if (e.ctrlKey || e.metaKey || e.altKey || "?" === e.key) return false;
                  if (e.preventDefault(), "Escape" === e.key) p(a);else if ("Enter" === e.key) a.draft ? s(a) : p(a);else if ("Tab" === e.key) {
                    let b,
                      f,
                      g = a.handles.length;
                    a.current = (a.current + (e.shiftKey ? g - 1 : 1)) % g, a.view.setActive(null), b = c.getEdge(a.edge), (f = a.draft ?? b?.path) && (a.base = pathWithoutEnds(f)), a.points = d.points(a.edge) ?? a.points, a.start = m(a)?.at ?? a.start, a.delta = {
                      x: 0,
                      y: 0
                    }, a.view.setActive(m(a) ?? null, a.start), u(a);
                  } else if ("Delete" === e.key || "Backspace" === e.key) t(a);else {
                    let c;
                    (c = nudgeDeltaForKey(e.key, e.shiftKey, b.gridSize.current)) && (a.delta = pointAdd(a.delta, c), r(a, modifierKeysOf(e)));
                  }
                  return true;
                }(g, e);
                if ("p" !== e.key && "P" !== e.key || e.ctrlKey || e.metaKey || e.altKey || e.repeat || k || !b.props.current.onEdgePathChange) return false;
                let h = e.target;
                if (h === f || !isItemOrContainer(h, f) || !h.matches("[data-diagram-edge]")) return false;
                let i = h.getAttribute("data-id");
                if (null === i || !b.pathHandles.has(i)) return false;
                let j = n("keyboard", i, null);
                return !!j && (e.preventDefault(), u(j, editorMessagesOf(a.messages.current).pathEditStarted(l(i))), true);
              },
              blur(a, b) {
                let c = k;
                c?.reason !== "keyboard" || b?.closest?.("[data-diagram-help]") || p(c);
              }
            },
            cancel() {
              k && p(k, true), i.dispose();
            }
          };
        }(j, o);
        j.pathEdit.current = b.handle, a.cancel = b.cancel;
      }
      return () => {
        a.count--, a.count > 0 || (a.cancel?.(), a.cancel = null, j.pathEdit.current = null);
      };
    }, [j, o, h]), !function (a, b, d, e, f) {
      let {
        edges: g
      } = a;
      useLayoutEffect(() => {
        let a = e.current;
        if (!f || !b || !a) return;
        d.attach(a), b.pathHandles.set(d.edge, d);
        let c = g.subscribe(d.edge, () => d.place());
        return d.place(), () => {
          c(), b.pathHandles.get(d.edge) === d && b.pathHandles.delete(d.edge), d.attach(null);
        };
      }, [g, b, d, e, f]);
    }(j, o, t, p, s), useMirroredEdgeState(l, m, n, i.id, p, r), !r) return null;
    let v = {
      position: "absolute",
      left: 0,
      top: 0,
      ...e
    };
    return createPortal(<div ref={q} data-diagram-path-handles={i.id} data-selected={l.isSelected(i.id) ? "" : undefined} data-focused={m.getState(i.id).focused ? "" : undefined} aria-hidden {...g} style={v}>{s && u ? <EdgePathHandlesContext.Provider value={t}>{a(u)}</EdgePathHandlesContext.Provider> : null}</div>, r);
  };
EdgePathHandles.displayName = EDGE_PATH_HANDLES_NAME;

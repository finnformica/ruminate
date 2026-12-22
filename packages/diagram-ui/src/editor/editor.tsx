// Ported from diagram-ui's docs-site bundle (module 47814). See README.md.
import { useContext, useLayoutEffect, useMemo, useRef, useState } from "react"
import { RESIZE_HANDLE_POSITIONS, dropCandidatesOf, edgeDropCandidatesOf, pickDropTarget, pointerWithin, relativeChangesOf, sizesEqual } from "../collisions/collisions"
import { heldGroupOffset } from "../components/drag-handle"
import { CONTENT_SIDE_SIGN, signedSideDistance } from "../components/edge-content-placement"
import { connectEndTargetSpec } from "../components/edge-content"
import { CONTROL_SELECTOR, ITEM_SELECTOR, isItemOrContainer, itemIdAt, itemOrPortIdAt } from "../components/item-selectors"
import { isSelectableOrInSelectable, selectByKeyboard } from "../components/item-state-attrs"
import { CONNECT_MODIFIER_KEYS, acceptedEndRefOf, connectHandleAnchors, copyPointEnd, dataIdWithin, endRefsEqual, endWithResolution, oppositeEnd, overStateOfTarget, proposedEndOf } from "./connect-state"
import { connectItemBounds, connectRequestOf, connectTargetOnItem, defaultFreeEndPoint, edgeEndMatches, edgeEndRef, endIdsMatch, nearestConnectCandidate, nextAnchorStep, outlineAnchorNear, resolveConnectTarget, roundPoint, roundTo4, validConnectTargetIds } from "./connect-targets"
import { SVG_NS, cloneElementForDragCopy } from "./drag-copy"
import { edgeEndIds, edgeWithMovedEnd, endPairsEqual, hasPointEnd, isFinitePointEnd, shiftPointEnd } from "./edge-end-refs"
import { ARROW_ALONG_SIGN, CONTENT_SIDE_CYCLE, alignmentGuideCollector, draftEdgeWithEnds, movedEndPoints } from "./edge-move-helpers"
import { diagramPointerTracker, markElementPending, markItemPending, nextFrame, onEscapeCapture, settledAnnouncer, suppressNativeDrag } from "./editor-dom-utils"
import { editorMessagesOf } from "./editor-messages"
import { heldGroupBounds, nodeGeometryReader } from "./held-bounds"
import { ancestorsShift, dragStartPosition, groupGrowthSuffix, itemAccessibleName, nudgeDeltaForKey, positionsShiftedBy, splitDragChanges } from "./node-drag-helpers"
import { applyResizeModifiers, autoSizeKept, boxFromHandleDelta, boxKeepingAxes, childrenShiftedByOrigin, collectGroupResize, groupResizeChanges, heldNodeBox, resizeAxesOf, withoutDescendants } from "./resize-math"
import { EditorContext, GridSizeContext, KEYBOARD_MOVE_INTERACTION, useEngine } from "../engine/contexts"
import { itemNameOf } from "../engine/messages"
import { listenModifierKeys, modifierHeld } from "../engine/modifier-keys"
import { useMountEffect } from "../engine/react-utils"
import { selectionAfterClick } from "../engine/selection-utils"
import { ARROW_KEY_DIRECTIONS, DIRECTION_VECTORS, freeEdgeMidpoint, nearestInDirection, readingOrderOf } from "../engine/spatial-navigation"
import { liveContentOriginOf } from "../geometry/live-geometry"
import { absoluteContentOriginOf, groupMembersOf, isGroupId } from "../geometry/node-tree-geometry"
import { inflateRect, screenToDiagramPoint } from "../motion/geometry"
import { closestPointOnPath, flattenSegments, pointDistance } from "../motion/path-geometry"
import { isPointEnd } from "../paths/path-data"

// Whether two drop targets are the same item with the same accepted flag (null-safe).
export let sameDropTarget = (a, b) => a?.id === b?.id && a?.accepted === b?.accepted,
  Editor = function (a) {
    var d, e, f, g, h, i, j, k, l, m;
    let n,
      o,
      p,
      q,
      r,
      s,
      {
        children: t,
        disabled: u = false,
        onNodesDragEnd: v,
        onConnect: w,
        onReconnect: x,
        onEdgePathChange: y,
        onNodeResizeEnd: z,
        onDelete: A,
        onEdgeMove: B,
        canConnect: C
      } = a,
      D = useEngine("Diagram.Editor"),
      E = useContext(GridSizeContext),
      [F] = useState(() => {
        var b;
        let c,
          d,
          e,
          f,
          g = new Set();
        return {
          draggable: new Set(),
          draggableEdges: new Set(),
          resizable: (b = g, d = (c = new Set()).add.bind(c), e = c.delete.bind(c), f = () => {
            for (let a of b) a();
          }, c.add = a => (c.has(a) || (d(a), f()), c), c.delete = a => {
            let b = e(a);
            return b && f(), b;
          }, c),
          resizableChanges: g,
          autoSize: new Map(),
          selectionBounds: new Set(),
          handles: new Map(),
          listeners: new Set(),
          guides: new Set(),
          previews: new Set(),
          previewPath: {
            current: null
          },
          startConnect: {
            current: null
          },
          remove: {
            current: null
          },
          props: {
            current: a
          },
          gridSize: {
            current: E
          },
          pathHandles: new Map(),
          pathUsers: {
            count: 0,
            cancel: null
          },
          messages: editorMessagesOf
        };
      });
    F.props.current = a, F.gridSize.current = E;
    let [G] = useState(() => {
        var a;
        let b, c, d, e, f;
        return a = D.motion, b = new Map(), c = a => (b.get(a) ?? []).findLast(a => !a.settled), d = new Set(), f = 0, {
          hold(a) {
            let d = ++f;
            for (let e of a) {
              let a = {
                ...c(e.id),
                ...e,
                token: d,
                settled: false
              };
              b.set(e.id, [...(b.get(e.id) ?? []), a]);
            }
            return d;
          },
          has: a => undefined !== c(a),
          waiting: a => b.get(a) ?? [],
          arrive(d, f) {
            let g = b.get(d) ?? [],
              h = g.findIndex(a => a.x === f.x && a.y === f.y && (undefined === a.width || a.width === f.width) && (undefined === a.height || a.height === f.height)),
              i = g.slice(h + 1);
            if (-1 !== h && i.some(a => !a.settled)) return b.set(d, i), true;
            let j = undefined !== c(d);
            return b.delete(d), !!e(d) || (j && a.set(d, null), j);
          },
          settle(d, f) {
            for (let g of d) {
              let d = (b.get(g) ?? []).find(a => a.token === f);
              if (!d || d.settled) continue;
              let h = d === c(g);
              d.settled = true;
              let i = c(g);
              i || b.delete(g), h && !e(g) && a.set(g, i ?? null);
            }
          },
          restore(b) {
            for (let d of b) a.set(d, c(d) ?? null);
          },
          held: c,
          own(a, b = true) {
            b ? d.add(a) : d.delete(a);
          },
          owns: e = a => [...d].some(b => b.includes(a))
        };
      }),
      H = undefined !== w,
      I = undefined !== x,
      J = undefined !== y,
      K = undefined !== z,
      L = undefined !== A,
      N = undefined !== B,
      O = undefined !== C,
      P = useMemo(() => ({
        ...F,
        enabled: !u,
        connect: H,
        reconnect: I,
        editPath: J,
        resize: K,
        delete: L,
        moveEdge: N,
        freeEnd: O
      }), [F, u, H, I, J, K, L, N, O]);
    return useLayoutEffect(() => {
      let a = (a, b) => G.arrive(a, b);
      return D.dropArrived.current = a, () => {
        D.dropArrived.current === a && (D.dropArrived.current = null);
      };
    }, [D, G]), d = {
      props: a,
      gridSize: E
    }, (n = useRef(d)).current = d, useLayoutEffect(() => {
      if (u) return;
      let a = function (a, b, c, d) {
        let {
            store: e,
            motion: f,
            culler: g,
            selection: h,
            interaction: i,
            items: j,
            viewport: k
          } = a,
          l = a => b.draggable.has(a),
          m = a => undefined === a ? "" : e.getNode(a)?.label ?? a,
          n = b => a.announce("drag", b),
          o = settledAnnouncer(e, n),
          p = settledAnnouncer(e, b => a.announce("parent", b)),
          q = (a, b, c) => {
            null === c ? a.removeAttribute(b) : a.setAttribute(b, c);
          },
          r = (a, b, c) => {
            let d = j.get(a);
            d && q(d, b, c);
          },
          s = (b, c) => {
            if (r(b.id, "data-drag-over", c), "edge" !== b.kind) return;
            let d = a.viewportElement.current;
            for (let a of d?.querySelectorAll("[data-diagram-edge-content]") ?? []) a.getAttribute("data-diagram-edge-content") === b.id && q(a, "data-drag-over", c);
          },
          t = null,
          u = nodeGeometryReader(e, c.held),
          v = alignmentGuideCollector(b.guides);
        function w(j, k, m, n = false) {
          e.flush();
          let o = new Set(h.get()),
            p = function (a, b, c, d) {
              if (!c.has(b)) return [b];
              let e = [...c].filter(b => a.getNode(b) && d(b)),
                f = new Set(e);
              return e.filter(b => {
                let c = a.getNode(b)?.parentId;
                for (let b = 0; undefined !== c && b <= 64; b++) {
                  if (f.has(c)) return false;
                  c = a.getNode(c)?.parentId;
                }
                return true;
              });
            }(e, j, o, l),
            {
              onNodesDragStart: q,
              onNodesDragEnd: s
            } = d.current.props;
          if (q) {
            let a = new CustomEvent("diagram.nodesDragStart", {
              cancelable: true,
              detail: {
                ids: p,
                reason: k,
                originalEvent: m
              }
            });
            if (q(a), a.defaultPrevented) return s?.([], {
              ids: p,
              reason: k,
              canceled: true,
              dropTarget: null,
              edges: [],
              originalEvent: m,
              copy: false
            }), null;
          }
          let u = h.getMode();
          if ("pointer" === k && !o.has(j) && "none" !== u && h.isSelectable(j)) {
            let a = m.shiftKey || m.metaKey || m.ctrlKey;
            h.request(selectionAfterClick(h.get(), j, a, u), "pointer");
          }
          let v = p.map(a => g.pin(a)),
            z = function (a, b, c, d) {
              let e = new Map();
              for (let f of c) {
                let c = b.get(f),
                  g = dragStartPosition(a, f, d),
                  h = heldGroupOffset(a, f, d);
                c ? e.set(f, {
                  x: c.x + h.x,
                  y: c.y + h.y
                }) : g && e.set(f, g);
              }
              return e;
            }(e, f, p, c.held),
            B = new Set(p.map(a => e.getNode(a)?.parentId)),
            C = [...z].map(([a, b]) => ({
              id: a,
              x: b.x,
              y: b.y
            })),
            D = {
              ids: p,
              reason: k,
              lead: j,
              edges: function (c) {
                if (!d.current.props.onEdgeMove) return [];
                let f = [];
                for (let d of c) {
                  let c = e.getEdge(d);
                  if (!c || !b.draggableEdges.has(d)) continue;
                  let h = edgeEndIds(c),
                    i = hasPointEnd(h) && !a.edges.draft(d) ? movedEndPoints(a, d, h) : null;
                  i && f.push({
                    edge: d,
                    given: h,
                    points: i,
                    result: null,
                    delta: {
                      x: 0,
                      y: 0
                    },
                    draft: null,
                    unpin: g.pin(d)
                  });
                }
                return f;
              }(o.has(j) ? o : new Set()),
              starts: z,
              changes: C,
              placed: C,
              others: [],
              owned: [...p],
              target: null,
              home: 1 === B.size ? [...B][0] : undefined,
              heard: null,
              leftHome: false,
              order: new Map(e.itemIds().map((a, b) => [a, b])),
              pins: v,
              unpin: () => {
                for (let a of v) a();
              },
              origin: null,
              offset: {
                x: 0,
                y: 0
              },
              offKeys: null,
              event: m,
              proposed: C,
              pointer: undefined,
              copy: null,
              nudge: n
            };
          if (D.offKeys = listenModifierKeys(a => {
            t === D && (D.event = a, x(D, a), y(D, D.proposed, D.pointer));
          }), "keyboard" === k && !n && undefined !== D.home) {
            let a = A(D, D.changes);
            a?.kind === "node" && a.id === D.home && (D.heard = a);
          }
          for (let a of p) r(a, "data-dragging", "");
          return c.own(D.owned), i.set("keyboard" === k ? KEYBOARD_MOVE_INTERACTION : "drag", true), t = D, x(D, m), D;
        }
        function x(b, f) {
          if (b.nudge) return;
          let g = d.current.props.copyOnDrag?.(f) ?? false;
          g !== (null !== b.copy) && (b.copy?.remove(), b.copy = g ? function (b) {
            let d = a.viewportElement.current?.querySelector(":scope > [data-diagram-content]");
            if (!d) return null;
            let f = [];
            for (let a of b.ids) {
              let c = j.get(a),
                d = e.getAbsolutePosition(a),
                g = e.getNode(a),
                h = b.starts.get(a) ?? {
                  x: 0,
                  y: 0
                };
              if (c && d && g) {
                let b = {
                  x: d.x - g.x + h.x,
                  y: d.y - g.y + h.y
                };
                f.push({
                  id: a,
                  element: c,
                  at: b,
                  start: h
                });
              }
            }
            c.restore(b.ids);
            let g = new Set(function (a, b) {
                let c = new Set(),
                  d = (b, e) => {
                    if (c.add(b), e < 64) for (let c of a.childrenOf(b)) d(c, e + 1);
                  };
                for (let a of b) d(a, 0);
                let e = new Set();
                for (let b of c) for (let d of a.edgesOf(b)) {
                  let b = a.getEdge(d);
                  b?.from != null && null != b.to && c.has(b.from) && c.has(b.to) && e.add(d);
                }
                return [...e];
              }(e, b.ids)),
              h = [...g].flatMap(a => j.get(a) ?? []),
              i = [...d.querySelectorAll("[data-diagram-edge-content]")].filter(a => g.has(a.getAttribute("data-diagram-edge-content") ?? ""));
            return function (a, b, c, d) {
              let e = a.ownerDocument,
                f = e.createElement("div");
              f.setAttribute("aria-hidden", "true"), f.setAttribute("inert", ""), f.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483646";
              let g = e.createElementNS(SVG_NS, "svg");
              g.setAttribute("style", "position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible");
              let h = e.createElementNS(SVG_NS, "g");
              for (let a of c) h.append(cloneElementForDragCopy(a));
              g.append(h);
              let i = e.createElement("div");
              for (let a of (i.style.cssText = "position:absolute;left:0;top:0;width:0;height:0", d)) i.append(cloneElementForDragCopy(a));
              let j = b.map(a => {
                let b = cloneElementForDragCopy(a.element);
                return f.append(b), {
                  ...a,
                  element: b
                };
              });
              f.prepend(g, i);
              let k = {
                place(a) {
                  let b;
                  for (let c of j) {
                    let d = a.find(a => a.id === c.id),
                      e = d ? {
                        x: d.x - c.start.x,
                        y: d.y - c.start.y
                      } : {
                        x: 0,
                        y: 0
                      };
                    b ??= e, c.element.style.translate = `${c.at.x + e.x}px ${c.at.y + e.y}px`;
                  }
                  let c = b ?? {
                    x: 0,
                    y: 0
                  };
                  h.setAttribute("transform", `translate(${c.x} ${c.y})`), i.style.translate = `${c.x}px ${c.y}px`;
                },
                remove: () => f.remove()
              };
              return k.place([]), a.append(f), k;
            }(d, f, h, i);
          }(b) : null);
        }
        function y(h, i, j) {
          var l, n, o;
          h.proposed = i, h.pointer = j;
          let p = splitDragChanges(e, h.ids, function (a, b, c) {
              let {
                dragModifiers: e
              } = d.current.props;
              if (!e || 0 === e.length) return b;
              let f = k.get(),
                g = {
                  reason: a.reason,
                  originalEvent: a.event,
                  start: [...a.starts].map(([a, b]) => ({
                    id: a,
                    x: b.x,
                    y: b.y
                  })),
                  proposed: b.map(a => ({
                    id: a.id,
                    x: a.x,
                    y: a.y
                  })),
                  ...(c ? {
                    pointer: c
                  } : {}),
                  zoom: f.zoom,
                  gridSize: d.current.gridSize,
                  visible: k.getVisibleBounds() ?? {
                    x: 0,
                    y: 0,
                    width: 0,
                    height: 0
                  },
                  query: u,
                  guide: v.guide
                },
                h = b;
              for (let a of e) h = a(h, g);
              return v.show(), h;
            }(h, i, j)),
            q = h.copy ? [] : p.others;
          for (let a of (l = p.dragged, n = p.others, o = c.held, h.placed = l.map(({
            id: a,
            x: b,
            y: c
          }) => {
            let d = ancestorsShift(e, a, n, o);
            return {
              id: a,
              x: b + d.x,
              y: c + d.y
            };
          }), h.changes = h.copy ? h.placed : [...p.dragged, ...q], h.others)) q.some(b => b.id === a.id) || c.restore([a.id]);
          for (let a of q) h.owned.includes(a.id) || (h.owned.push(a.id), h.pins.push(g.pin(a.id)));
          if (h.others = q, h.copy) h.copy.place(h.placed);else for (let a of h.changes) f.set(a.id, function (a, b, c) {
            if (!a.getNode(b.id)?.group) return b;
            let d = heldGroupOffset(a, b.id, c);
            return {
              ...b,
              x: b.x - d.x,
              y: b.y - d.y
            };
          }(e, {
            ...c.held(a.id),
            ...a
          }, c.held));
          h.edges.length > 0 && function (b, c) {
            let d = b.lead;
            for (; undefined !== d && !b.starts.has(d);) d = e.getNode(d)?.parentId;
            let f = c.find(a => a.id === d),
              g = undefined === d ? undefined : b.starts.get(d),
              h = f && g ? {
                x: f.x - g.x,
                y: f.y - g.y
              } : {
                x: 0,
                y: 0
              };
            for (let c of b.edges) {
              var i;
              let b = (i = c.given, {
                  from: shiftPointEnd(i.from, h),
                  to: shiftPointEnd(i.to, h)
                }),
                d = e.getEdge(c.edge),
                f = !!d && draftEdgeWithEnds(a, c.edge, d, b);
              c.result = f ? b : null, c.delta = h, c.draft = a.edges.draft(c.edge);
            }
          }(h, h.copy ? [] : h.placed), function (a) {
            if (0 === b.listeners.size) return;
            let c = {
                reason: a.reason,
                originalEvent: a.event
              },
              d = z(a.changes);
            for (let a of b.listeners) a(d, c);
          }(h);
          let r = A(h, h.placed, j);
          if (h.nudge) {
            h.target = r;
            return;
          }
          let t = h.target;
          h.target = r, "keyboard" === h.reason && function (b, c) {
            let d = b.heard;
            if (b.heard = c, sameDropTarget(d, c)) return;
            let e = editorMessagesOf(a.messages.current),
              f = b => "edge" === b.kind ? itemAccessibleName(a, b.id) : m(b.id),
              g = c?.kind === "node" && c.id === b.home,
              h = b.leftHome;
            if (b.leftHome = false, c && !g) {
              let b;
              return b = "edge" === c.kind ? e.dropOverEdge(f(c), c.accepted) : e.dropOver(f(c), c.accepted), a.announce("drop", b);
            }
            if (d && d.id !== c?.id) {
              let c;
              c = e.dropLeft(f(d)), a.announce("drop", c), b.leftHome = "node" === d.kind && d.id === b.home;
              return;
            }
            g && h && a.withdraw("drop");
          }(h, r), !sameDropTarget(t, r) && (t && s(t, null), r && s(r, r.accepted ? "" : "rejected"));
        }
        function z(a) {
          return a.some(a => e.getNode(a.id)?.group) ? function (a, b, c) {
            let d = [],
              e = (b, f, g, h) => {
                for (let i of a.childrenOf(b)) {
                  let b = a.getNode(i);
                  if (!b) continue;
                  if (b.group) {
                    h < 64 && e(i, f, g, h + 1);
                    continue;
                  }
                  let j = c?.(i) ?? b;
                  d.push({
                    id: i,
                    x: j.x + f,
                    y: j.y + g
                  });
                }
              };
            for (let f of b) {
              if (!a.getNode(f.id)?.group) {
                d.push(f);
                continue;
              }
              let b = heldGroupOffset(a, f.id, c);
              e(f.id, f.x - b.x, f.y - b.y, 0);
            }
            return d;
          }(e, a, c.held) : a;
        }
        function A(b, f, g) {
          let h = function (a, b, c) {
            let d = 1 / 0,
              e = 1 / 0,
              f = -1 / 0,
              g = -1 / 0;
            for (let h of b) {
              let b = dragStartPosition(a, h.id, c),
                i = heldGroupBounds(a, h.id, c);
              if (!b || !i) continue;
              let j = i.x + h.x - b.x,
                k = i.y + h.y - b.y;
              d = Math.min(d, j), e = Math.min(e, k), f = Math.max(f, j + i.width), g = Math.max(g, k + i.height);
            }
            if (1 / 0 !== d) return {
              x: d,
              y: e,
              width: f - d,
              height: g - e
            };
          }(e, f, c.held);
          if (!h) return null;
          let i = g ?? {
            x: h.x + h.width / 2,
            y: h.y + h.height / 2
          };
          return function (b, c, f) {
            let g,
              h,
              i,
              {
                collisionDetection: j = pointerWithin,
                canDrop: l
              } = d.current.props,
              m = (h = Math.min(c.x, f.x), {
                x: h,
                y: i = Math.min(c.y, f.y),
                width: Math.max(c.x + c.width, f.x) - h,
                height: Math.max(c.y + c.height, f.y) - i
              }),
              n = k.get().zoom,
              o = pickDropTarget(j({
                pointer: f,
                dragged: c,
                zoom: n,
                candidates: dropCandidatesOf(e, b.ids, m, b.order),
                get edges() {
                  if (b.nudge) return [];
                  let c = 64 / n;
                  return g ??= edgeDropCandidatesOf(e, a.edges, b.ids, inflateRect(m, c, c), f);
                }
              }).filter(a => !b.nudge || undefined !== e.getNode(a)), b.ids, l, a => e.getEdge(a) ? "edge" : "node");
            if (o?.kind !== "edge") return o;
            let p = a.edges.get(o.id)?.segments,
              q = p && closestPointOnPath(p, f);
            return q ? {
              ...o,
              at: q.at,
              point: q.point
            } : o;
          }(b, h, i);
        }
        function B(b) {
          for (let c of b.edges) null !== c.draft && a.edges.draft(c.edge) === c.draft && a.edges.setDraft(c.edge, null), c.unpin();
        }
        function C(b, g, h) {
          var j, k, l;
          let p, q;
          if (t !== b) return;
          t = null, c.own(b.owned, false), h && (b.event = h), b.offKeys?.();
          let u = null !== b.copy;
          for (let a of (b.copy?.remove(), b.copy = null, b.ids)) r(a, "data-dragging", null);
          b.target && s(b.target, null), a.withdraw("drop"), v.show(false), i.set("keyboard" === b.reason ? KEYBOARD_MOVE_INTERACTION : "drag", false);
          let {
              onNodesDragEnd: w
            } = d.current.props,
            {
              messages: x
            } = a,
            y = {
              ids: b.ids,
              reason: b.reason,
              originalEvent: b.event
            };
          if (!g) {
            c.restore(b.owned), B(b), b.unpin(), w?.([], {
              ...y,
              canceled: true,
              dropTarget: null,
              edges: [],
              copy: false
            }), n(editorMessagesOf(x.current).moveCanceled);
            return;
          }
          let A = z(b.changes),
            C = A.map(a => a.id),
            E = z(b.ids.map(a => ({
              id: a,
              x: 0,
              y: 0
            }))).map(a => a.id),
            F = D(b.target, z(b.placed));
          if (u) {
            c.restore(b.owned), B(b), b.unpin(), w?.(A, {
              ...y,
              canceled: false,
              dropTarget: F,
              edges: [],
              copy: u
            });
            return;
          }
          let G = function (b) {
              let c = [];
              for (let d of b.edges) if (d.result && !endPairsEqual(d.result, d.given)) {
                a.edges.holdDraft(d.edge);
                let {
                  from: e,
                  to: f
                } = d.result;
                c.push({
                  edgeId: d.edge,
                  from: e,
                  to: f,
                  reason: b.reason,
                  delta: d.delta
                });
              } else a.edges.setDraft(d.edge, null);
              return c;
            }(b),
            H = new Map(E.map(a => {
              let d = b.starts.get(a) ?? c.held(a) ?? e.getNode(a);
              return [a, [...(d ? [{
                x: d.x,
                y: d.y
              }] : []), ...c.waiting(a)]];
            })),
            I = c.hold(A);
          for (let a of A) b.owned.includes(a.id) || f.set(a.id, c.held(a.id) ?? a);
          c.restore(b.owned.filter(a => !C.includes(a)));
          let J = () => nextFrame(() => {
            c.settle(C, I), B(b), b.unpin();
          });
          try {
            p = w?.(A, {
              ...y,
              canceled: false,
              dropTarget: F,
              edges: G,
              copy: u
            });
          } finally {
            if (p && "function" == typeof p.then) {
              let c,
                d = b.others.flatMap(a => undefined === a.width ? [] : [a.id]),
                e = (j = [...b.ids, ...E, ...d], k = new Set([...C, ...b.ids]), c = [...j.filter(a => k.has(a)).map(b => markItemPending(a.items, b)), ...G.map(b => markItemPending(a.items, b.edgeId))], () => {
                  for (let a of c) a();
                  J();
                });
              p.then(e, e);
            } else J();
          }
          return function (a, b, c, d, f) {
            let g, h, i, j;
            if (!d) return n(c());
            let k = (g = (a, b) => {
              let c = e.getNode(a)?.parentId,
                d = undefined === c ? {
                  x: 0,
                  y: 0
                } : absoluteContentOriginOf(e, c);
              return d ? `${d.x + b.x},${d.y + b.y}` : "";
            }, h = a => {
              let b = e.getNode(a);
              return b ? `${g(a, b)},${b.parentId}` : "";
            }, i = a.map(h), j = a.map(a => new Set((b.get(a) ?? []).map(b => g(a, b)))), () => a.some((a, b) => {
              let c = h(a),
                d = e.getNode(a);
              return c !== i[b] && !(d && j[b]?.has(g(a, d)));
            }));
            o.when(() => k() ? c() : null, f);
          }(E, H, (q = groupGrowthSuffix(e, (l = b).others, () => editorMessagesOf(a.messages.current).grew), () => editorMessagesOf(a.messages.current).moved(m(l.ids[0]), l.ids.length) + q()), A.some(a => {
            let b = e.getNode(a.id);
            return undefined !== b && (b.x !== a.x || b.y !== a.y);
          }), p), p;
        }
        function D(a, b) {
          var c, d;
          return a?.accepted ? (c = a, d = b, "edge" === c.kind ? {
            id: c.id,
            kind: "edge",
            at: c.at ?? 0,
            point: c.point ?? {
              x: 0,
              y: 0
            }
          } : {
            id: c.id,
            kind: "node",
            relativeChanges: relativeChangesOf(e, d, c.id)
          }) : null;
        }
        let E = {
          cancelKeyboardMove(a) {
            t?.reason === "keyboard" && C(t, false, a);
          },
          claim(c, d) {
            if (E.cancelKeyboardMove?.(c), 0 !== c.button || t) return null;
            let f = c.target,
              g = f?.closest?.("[data-diagram-node]"),
              h = g && d.contains(g) ? g.getAttribute("data-id") : null;
            if (null === h) return null;
            e.flush();
            let i = function (a, b, c) {
              let d = b;
              for (let b = 0; undefined !== d && b <= 64 && a.getNode(d); b++) {
                if (c(d)) return d;
                d = a.getNode(d)?.parentId;
              }
            }(e, h, l);
            if (undefined === i) return null;
            if ((b.handles.get(i) ?? 0) > 0) {
              let a = f?.closest("[data-diagram-drag-handle]");
              if (a?.closest("[data-diagram-node]")?.getAttribute("data-id") !== i) return null;
            }
            let j = {
                x: c.clientX,
                y: c.clientY
              },
              k = diagramPointerTracker(a, c),
              m = null,
              n = false,
              o = suppressNativeDrag(() => null !== m);
            return {
              move(a, b) {
                if (n) return false;
                if (!m) {
                  if (3 >= Math.hypot(a.clientX - j.x, a.clientY - j.y)) return false;
                  if (!(m = w(i, "pointer", c))) return n = true, o(), false;
                  window.getSelection?.()?.removeAllRanges();
                  let b = m,
                    d = onEscapeCapture(a => {
                      n = true, o(), C(b, false, a);
                    }),
                    e = b.offKeys;
                  b.offKeys = () => {
                    e?.(), d();
                  };
                }
                if (t !== m) return false;
                let {
                  pointer: d,
                  delta: e
                } = k(a);
                return b || (m.event = a, x(m, a)), y(m, positionsShiftedBy(m.starts, e), d), true;
              },
              end(a, b) {
                !n && (n = true, o(), m && C(m, a, b));
              }
            };
          },
          key(b, c) {
            let e = t;
            if (e?.reason === "keyboard") {
              if (b.ctrlKey || b.metaKey) return false;
              if ("Escape" === b.key || "Enter" === b.key) return b.preventDefault(), C(e, "Enter" === b.key, b), true;
              if (b.altKey) return false;
              let a = nudgeDeltaForKey(b.key, b.shiftKey, d.current.gridSize);
              return !!a && (b.preventDefault(), e.event = b, x(e, b), e.offset = {
                x: e.offset.x + a.x,
                y: e.offset.y + a.y
              }, y(e, positionsShiftedBy(e.starts, e.offset)), true);
            }
            if ("m" !== b.key && "M" !== b.key || b.ctrlKey || b.metaKey || b.altKey || b.repeat || t) return false;
            let f = b.target;
            if (f === c || !isItemOrContainer(f, c) || !f.matches("[data-diagram-node]")) return false;
            let g = f.getAttribute("data-id");
            if (null === g) return false;
            if (b.preventDefault(), !l(g)) return n(editorMessagesOf(a.messages.current).notMovable(m(g))), true;
            let h = w(g, "keyboard", b);
            return !h || (h.origin = f, n(editorMessagesOf(a.messages.current).moveStarted(m(g), h.ids.length)), true);
          },
          tab: (b, c) => function (a, b, c) {
            if ("Tab" !== b.key || b.ctrlKey || b.metaKey || b.altKey) return false;
            let {
              target: d
            } = b;
            if (d === c || !isItemOrContainer(d, c)) return false;
            let e = itemOrPortIdAt(d, c);
            if (null === e) return false;
            let {
              store: f,
              focus: g
            } = a;
            if (a.interaction.editing()) return false;
            f.flush();
            let h = f.getEdge(e) ? g.originOf(e) ?? e : e,
              i = function (a, b, c, d) {
                let e,
                  f,
                  g = (e = [], (f = (b, c) => {
                    for (let g of b) {
                      let b = undefined !== a.getPort(g),
                        h = !b && d?.(g) === true;
                      e.push({
                        id: g,
                        stop: !(h || b && c)
                      }), a.getNode(g) && f(readingOrderOf(a, [...a.portsOf(g), ...a.childrenOf(g)]), h);
                    }
                  })(readingOrderOf(a, a.itemIds().filter(b => {
                    let c = a.getNode(b);
                    return c ? undefined === c.parentId : undefined !== freeEdgeMidpoint(a, b);
                  })), false), e),
                  h = "forward" === c ? 1 : -1,
                  i = g.findIndex(a => a.id === b),
                  j = "forward" === c ? -1 : g.length,
                  k = -1 === i ? j : i;
                for (k += h; k >= 0 && k < g.length; k += h) {
                  let a = g[k];
                  if (a?.stop) return a.id;
                }
                return null;
              }(f, h, b.shiftKey ? "backward" : "forward", isSelectableOrInSelectable(a));
            return null !== i && (b.preventDefault(), selectByKeyboard(a, i, false), a.focusItem(i, {
              reason: "keyboard"
            }), true);
          }(a, b, c),
          nudge(b, c) {
            if (b.ctrlKey || b.metaKey || b.altKey || t || i.editing()) return false;
            let f = b.target;
            if (f === c || !f.matches("[data-diagram-node]")) return false;
            let g = f.getAttribute("data-id");
            if (null === g || !l(g)) return false;
            let h = nudgeDeltaForKey(b.key, b.shiftKey, d.current.gridSize);
            if (!h) return false;
            b.preventDefault();
            let j = w(g, "keyboard", b, true);
            if (!j) return true;
            y(j, positionsShiftedBy(j.starts, h));
            let k = D(j.target, j.placed);
            return !function (b, c, d) {
              let f = editorMessagesOf(a.messages.current),
                g = c?.id;
              if (g === b.home || undefined === g && undefined === b.home) return;
              let h = undefined === g ? f.dropLeft(m(b.home)) : f.dropEntered(m(g));
              p.when(() => b.ids.every(a => e.getNode(a)?.parentId === g) ? h : null, d);
            }(j, k, C(j, true, b)), true;
          },
          blur(a) {
            t?.reason === "keyboard" && a === t.origin && C(t, false);
          }
        };
        return {
          handle: E,
          cancel() {
            t && C(t, false), o.dispose(), p.dispose();
          }
        };
      }(D, P, G, n);
      return D.nodeDrag.current = a.handle, () => {
        a.cancel(), D.nodeDrag.current === a.handle && (D.nodeDrag.current = null);
      };
    }, [D, P, G, u]), e = !u && K, f = {
      props: a,
      gridSize: E
    }, (o = useRef(f)).current = f, useLayoutEffect(() => {
      if (!e) return;
      let a = function (a, b, c, d) {
        let {
            store: e,
            motion: f,
            culler: g,
            selection: h,
            interaction: i,
            items: j,
            viewport: k
          } = a,
          l = a => e.getNode(a)?.label ?? a,
          m = b => a.announce("drag", b),
          n = settledAnnouncer(e, m),
          o = (a, b, c) => {
            let d = j.get(a);
            d && (null === c ? d.removeAttribute(b) : d.setAttribute(b, c));
          },
          p = null,
          q = nodeGeometryReader(e, c.held),
          r = [],
          s = alignmentGuideCollector(b.guides);
        function t(a, b, c, d, e) {
          return {
            ids: a,
            reason: b,
            handle: c,
            start: e,
            box: e,
            event: d,
            delta: {
              x: 0,
              y: 0
            },
            pointer: undefined,
            centred: false,
            moved: "pointer" === b ? resizeAxesOf(c) : {
              x: false,
              y: false
            },
            keep: {
              width: false,
              height: false
            },
            children: [],
            changes: [],
            others: [],
            shift: {
              x: 0,
              y: 0
            },
            focused: null,
            off: null,
            offKeys: () => {}
          };
        }
        function u(a) {
          for (let b of (c.own(a.owned), a.ids)) o(b, "data-resizing", a.handle);
          if (undefined !== a.group) o(a.group, "data-resizing", a.handle);else if (a.scaled) for (let c of b.selectionBounds) c.setAttribute("data-resizing", a.handle);
          return i.set("resize", true), a.offKeys = listenModifierKeys(b => {
            if (p !== a) return;
            a.event = b;
            let c = a.box;
            C(a, a.delta, a.pointer), "keyboard" !== a.reason || sizesEqual(c, a.box) || H(a);
          }), p = a, a;
        }
        function v(a, c, d, h) {
          if (e.flush(), isGroupId(e, a)) return w(a, c, h), y(groupMembersOf(e, a), c, d, h, a);
          let i = heldNodeBox(e, f, a);
          if (!i) return null;
          let j = e.getNode(a)?.parentId,
            k = liveContentOriginOf(e, f, j);
          if (!k) return null;
          w(a, c, h);
          let l = t([a], c, d, h, {
              ...i,
              x: i.x + k.x,
              y: i.y + k.y
            }),
            m = b.autoSize.get(a);
          return u({
            ...l,
            own: i,
            owned: [a, ...groupMembersOf(e, a)],
            scaled: null,
            auto: m,
            keep: autoSizeKept(m, l.moved),
            unpin: g.pin(a)
          });
        }
        function w(a, b, c) {
          let d = h.getMode();
          if ("pointer" === b && !h.get().includes(a) && "none" !== d && h.isSelectable(a)) {
            let b = c.shiftKey || c.metaKey || c.ctrlKey;
            h.request(selectionAfterClick(h.get(), a, b, d), "pointer");
          }
        }
        function x() {
          let a = withoutDescendants(e, h.get());
          return a.length >= 2 ? a : null;
        }
        function y(c, d, h, i, j) {
          e.flush();
          let k = c.flatMap(a => isGroupId(e, a) ? groupMembersOf(e, a) : [a]),
            l = collectGroupResize(e, f, k, a => b.resizable.has(a), b => {
              let c = a.edges.nodeGeometry(b)?.bounds;
              return c && {
                width: c.width,
                height: c.height
              };
            }, a => b.autoSize.get(a));
          if (!l) return null;
          let m = l.nodes.map(a => g.pin(a.id));
          return u({
            ...t(c, d, h, i, l.box),
            own: l.box,
            scaled: l.nodes,
            owned: l.nodes.map(a => a.id),
            auto: undefined,
            ...(undefined === j ? {} : {
              group: j
            }),
            unpin: () => {
              for (let a of m) a();
            }
          });
        }
        function z(a, b, c, e) {
          let {
            resizeModifiers: f
          } = d.current.props;
          if (!f || 0 === f.length) return b;
          let g = {
              reason: a.reason,
              originalEvent: a.event,
              handle: a.handle,
              ids: [...a.ids],
              start: {
                ...a.start
              },
              proposed: {
                ...b
              },
              fromCenter: a.centred,
              ...(a.pointer ? {
                pointer: a.pointer
              } : {}),
              zoom: k.get().zoom,
              gridSize: d.current.gridSize,
              visible: k.getVisibleBounds() ?? {
                x: 0,
                y: 0,
                width: 0,
                height: 0
              },
              query: q,
              guide: s.guide
            },
            h = applyResizeModifiers(e, a.handle, b, c, f, g, a => {
              r = a;
            }, a.centred);
          return s.show(), h;
        }
        function A(a) {
          return modifierHeld(d.current.props.resizeFromCenter, a.event);
        }
        function B(a, b, c) {
          if (c === a.centred) return b;
          let d = c ? 0.5 : 2;
          return {
            x: b.x * d,
            y: b.y * d
          };
        }
        function C(a, b, g) {
          let h = A(a);
          a.delta = "keyboard" === a.reason ? B(a, b, h) : b, a.centred = h, a.pointer = g, r = [];
          let i = d.current.props.resizeModifiers,
            j = i && i.length > 0 ? 1 : d.current.gridSize;
          if (a.scaled) {
            let b = {
                width: !a.moved.x && a.scaled.some(a => a.auto?.width),
                height: !a.moved.y && a.scaled.some(a => a.auto?.height)
              },
              d = boxKeepingAxes(z(a, boxFromHandleDelta(a.start, a.handle, a.delta, j, h), j, a.start), a.start, b),
              g = groupResizeChanges(a.start, a.handle, d, a.scaled, j, a.moved, h);
            sizesEqual(g.box, d) || s.show(false), a.box = g.box;
            let i = D(a),
              k = new Set(a.scaled.map(a => a.id));
            for (let b of (a.changes = g.changes.map(a => {
              let b = ancestorsShift(e, a.id, i, c.held, k);
              return {
                ...a,
                x: a.x - b.x,
                y: a.y - b.y
              };
            }), a.changes)) f.set(b.id, b);
            return;
          }
          let k = a.ids[0];
          a.keep = autoSizeKept(a.auto, a.moved);
          let l = E(a),
            m = boxKeepingAxes(boxFromHandleDelta(l, a.handle, a.delta, j, h), l, a.keep),
            n = boxKeepingAxes(z(a, m, j, l), l, a.keep);
          a.box = n, a.shift = ancestorsShift(e, k, D(a), c.held), f.set(k, I(a));
          let o = childrenShiftedByOrigin(e, k, a.start, n, c.held);
          for (let b of a.children) o.some(a => a.id === b.id) || c.restore([b.id]);
          for (let a of o) f.set(a.id, {
            x: a.x,
            y: a.y
          });
          a.children = o;
        }
        function D(a) {
          let b = splitDragChanges(e, a.ids, r),
            d = new Set(a.scaled?.map(a => a.id)),
            h = b.others.filter(a => !d.has(a.id));
          for (let b of a.others) h.some(a => a.id === b.id) || c.restore([b.id]);
          for (let b of h) {
            if (!a.owned.includes(b.id)) {
              a.owned.push(b.id);
              let c = g.pin(b.id),
                d = a.unpin;
              a.unpin = () => {
                d(), c();
              };
            }
            f.set(b.id, {
              ...c.held(b.id),
              ...b
            });
          }
          return a.others = h, h;
        }
        function E(a) {
          let {
            keep: b,
            start: c
          } = a;
          if (!b.width && !b.height) return c;
          let d = e.getNode(a.ids[0]);
          return {
            ...c,
            width: b.width ? d?.width ?? c.width : c.width,
            height: b.height ? d?.height ?? c.height : c.height
          };
        }
        function F(a) {
          let b;
          return G(a, {
            width: (b = boxKeepingAxes(a.box, E(a), a.keep)).width,
            height: b.height
          });
        }
        function G(a, b) {
          let c = undefined === a.group ? undefined : e.getNode(a.group)?.padding;
          return c ? {
            width: b.width + c.left + c.right,
            height: b.height + c.top + c.bottom
          } : b;
        }
        function H(b) {
          let c = () => {
            let {
              width: c,
              height: d
            } = F(b);
            m(editorMessagesOf(a.messages.current).resizing(Math.round(c), Math.round(d)));
          };
          b.keep.width || b.keep.height ? nextFrame(() => nextFrame(() => {
            p === b && c();
          })) : c();
        }
        function I(a) {
          let {
              box: b,
              own: c,
              start: d,
              keep: e,
              shift: f
            } = a,
            g = {
              x: c.x + (b.x - d.x) - f.x,
              y: c.y + (b.y - d.y) - f.y
            };
          return e.width || (g.width = b.width), e.height || (g.height = b.height), g;
        }
        function J(b) {
          return undefined !== b.group ? l(b.group) : b.scaled ? editorMessagesOf(a.messages.current).selectionLabel(b.ids.length) : l(b.ids[0]);
        }
        function K(f, g) {
          if (p === f) {
            var h;
            for (let a of (p = null, c.own(f.owned, false), f.off?.(), f.offKeys(), s.show(false), f.ids)) o(a, "data-resizing", null);
            if (undefined !== f.group) o(f.group, "data-resizing", null);else if (f.scaled) for (let a of b.selectionBounds) a.removeAttribute("data-resizing");
            i.set("resize", false), g ? function (b) {
              let f,
                g = b.scaled ? [...b.changes, ...b.others] : [{
                  id: b.ids[0],
                  ...I(b)
                }, ...b.children, ...b.others],
                h = g.map(a => a.id),
                i = c.hold(g);
              c.restore(b.owned);
              let k = () => nextFrame(() => {
                  c.settle(h, i), b.unpin();
                }),
                l = {
                  ids: b.ids,
                  reason: b.reason,
                  canceled: false
                },
                o = b.scaled ? {
                  ...l,
                  selection: {
                    start: b.start,
                    end: b.box
                  }
                } : l;
              try {
                f = d.current.props.onNodeResizeEnd?.(g, o);
              } finally {
                if (f && "function" == typeof f.then) {
                  let a = [...b.ids, ...b.others.flatMap(a => undefined === a.width ? [] : [a.id])].filter(a => h.includes(a)).map(a => markItemPending(j, a)),
                    c = () => {
                      for (let b of a) b();
                      k();
                    };
                  f.then(c, c);
                } else k();
              }
              !function (b, c, d) {
                let f = groupGrowthSuffix(e, b.others, () => editorMessagesOf(a.messages.current).grew),
                  g = () => {
                    let {
                      width: c,
                      height: d
                    } = F(b);
                    return editorMessagesOf(a.messages.current).resized(J(b), Math.round(c), Math.round(d)) + f();
                  },
                  h = (a, b) => `${b.x},${b.y}${undefined === a.width ? "" : `,${b.width}`}${undefined === a.height ? "" : `,${b.height}`}`,
                  i = a => c.map(b => {
                    let c = e.getNode(b.id),
                      d = a ? e.getAbsolutePosition(b.id) : c;
                    return c && d ? h(b, {
                      ...c,
                      x: d.x,
                      y: d.y
                    }) : "";
                  }).join(";"),
                  j = c.map(a => h(a, a)).join(";");
                if (i(false) === j) return m(g());
                let k = i(true);
                n.when(() => i(true) !== k ? g() : null, d);
              }(b, g, f);
            }(f) : (h = f, c.restore(h.owned), h.unpin(), d.current.props.onNodeResizeEnd?.([], {
              ids: h.ids,
              reason: h.reason,
              canceled: true
            }), m(editorMessagesOf(a.messages.current).resizeCanceled));
          }
        }
        return {
          handle: {
            claim(c, d) {
              if (p?.reason === "keyboard" && K(p, false), 0 !== c.button || p || c.defaultPrevented) return null;
              let e = function (a, c) {
                let d = a.target?.closest?.("[data-diagram-resize-handle]"),
                  e = d?.getAttribute("data-position");
                if (!d || !e || !RESIZE_HANDLE_POSITIONS.has(e)) return null;
                let f = d.closest("[data-diagram-selection-bounds]");
                if (f) {
                  if (!c.contains(f)) return null;
                  let a = x();
                  return a?.every(a => b.resizable.has(a)) ? {
                    roots: a,
                    handle: e
                  } : null;
                }
                let g = d.closest("[data-diagram-node]");
                if (!g || !c.contains(g)) return null;
                let h = g.getAttribute("data-id");
                return null !== h && b.resizable.has(h) ? {
                  id: h,
                  handle: e
                } : null;
              }(c, d);
              if (!e) return null;
              let f = {
                  x: c.clientX,
                  y: c.clientY
                },
                g = diagramPointerTracker(a, c),
                h = null,
                i = false,
                j = suppressNativeDrag(() => null !== h);
              return {
                move(a, b) {
                  if (i) return false;
                  if (!h) {
                    if (3 >= Math.hypot(a.clientX - f.x, a.clientY - f.y)) return false;
                    if (!(h = "roots" in e ? y(e.roots, "pointer", e.handle, c) : v(e.id, "pointer", e.handle, c))) return i = true, j(), false;
                    window.getSelection?.()?.removeAllRanges();
                    let b = h,
                      d = onEscapeCapture(() => {
                        i = true, j(), K(b, false);
                      });
                    b.off = d;
                  }
                  if (p !== h) return false;
                  let {
                    pointer: d,
                    delta: k
                  } = g(a);
                  return b || (h.event = a), C(h, k, d), true;
                },
                end(a) {
                  !i && (i = true, j(), h && K(h, a));
                }
              };
            },
            key(c, e) {
              let f = p;
              return f?.reason === "keyboard" ? function (a, b) {
                if (b.ctrlKey || b.metaKey) return false;
                if ("Escape" === b.key || "Enter" === b.key) return b.preventDefault(), K(a, "Enter" === b.key), true;
                let c = nudgeDeltaForKey(b.key, b.shiftKey, d.current.gridSize);
                if (!c) return false;
                b.preventDefault(), a.event = b, (0 === c.x || a.moved.x) && (0 === c.y || a.moved.y) || (a.moved = {
                  x: a.moved.x || 0 !== c.x,
                  y: a.moved.y || 0 !== c.y
                });
                let e = a.box,
                  f = A(a),
                  g = B(a, a.delta, f);
                a.centred = f;
                let h = f ? 2 : 1,
                  i = F(a);
                return C(a, {
                  x: (i.width - a.start.width) / h + c.x,
                  y: (i.height - a.start.height) / h + c.y
                }), sizesEqual(e, a.box) && C(a, {
                  x: g.x + c.x,
                  y: g.y + c.y
                }), H(a), true;
              }(f, c) : function (c, d) {
                if ("r" !== c.key && "R" !== c.key || c.ctrlKey || c.metaKey || c.altKey || c.repeat || p) return false;
                let e = c.target;
                if (e === d || !isItemOrContainer(e, d) || !e.matches("[data-diagram-node]")) return false;
                let f = e.getAttribute("data-id");
                if (null === f) return false;
                c.preventDefault();
                let g = 0 !== b.selectionBounds.size && h.get().includes(f) ? x() : null;
                if (!(g ? g.every(a => b.resizable.has(a)) : b.resizable.has(f))) {
                  let b = g ? editorMessagesOf(a.messages.current).selectionLabel(g.length) : l(f);
                  return m(editorMessagesOf(a.messages.current).notResizable(b)), true;
                }
                let i = g ? y(g, "keyboard", "bottom-right", c) : v(f, "keyboard", "bottom-right", c);
                if (!i) return true;
                i.focused = e;
                let {
                  width: j,
                  height: k
                } = G(i, i.start);
                return m(editorMessagesOf(a.messages.current).resizeStarted(J(i), Math.round(j), Math.round(k))), true;
              }(c, e);
            },
            blur(a) {
              p?.reason === "keyboard" && a === p.focused && K(p, false);
            }
          },
          cancel() {
            p && K(p, false), n.dispose();
          }
        };
      }(D, P, G, o);
      return D.nodeResize.current = a.handle, () => {
        a.cancel(), D.nodeResize.current === a.handle && (D.nodeResize.current = null);
      };
    }, [D, P, G, e]), g = !u && (H || I), h = {
      props: a
    }, (p = useRef(h)).current = h, useLayoutEffect(() => {
      if (!g) return;
      let a = function (a, b, c) {
        let {
            store: d,
            items: e,
            viewport: f,
            interaction: g
          } = a,
          h = () => editorMessagesOf(a.messages.current),
          i = b => a.announce("connect", b),
          j = a => isPointEnd(a) ? h().pointEnd : itemNameOf(d, h(), a),
          k = (a, b, c) => {
            let d = "string" == typeof a ? e.get(a) : undefined;
            d && (null === c ? d.removeAttribute(b) : d.setAttribute(b, c));
          },
          l = a => {
            for (let c of b.previews) c(a);
          },
          m = settledAnnouncer(d, i),
          n = m.when,
          o = null,
          p = nodeGeometryReader(d);
        function q(a, e, g) {
          let h;
          return i => {
            let j = c.current.props.connectModifiers;
            if (!j || 0 === j.length) return i;
            e && !h && (h = connectEndTargetSpec(d, e));
            let k = {
              end: a,
              reason: g.reason,
              zoom: f.get().zoom,
              gridSize: b.gridSize.current,
              query: p
            };
            return h && (k.other = h), g.pointer && (k.pointer = g.pointer), undefined !== g.edgeId && (k.edgeId = g.edgeId), g.event && (k.originalEvent = g.event), function (a, b, c, d) {
              var e;
              let f = connectEndTargetSpec(a, c),
                g = f;
              for (let c of b) {
                let b = c(g, d);
                (function (a, b, c) {
                  if ("object" != typeof c || null === c || c.kind !== b.kind) return false;
                  if ("point" === c.kind) return isFinitePointEnd(c.target);
                  if ("port" === c.kind) {
                    if (c.target === b.target) return true;
                    let d = a.getPort(c.target)?.node;
                    return undefined !== d && d === a.getPort(b.target)?.node;
                  }
                  return c.target === b.target && (undefined === c.anchor || isFinitePointEnd(c.anchor));
                })(a, g, b) && (g = b);
              }
              if (g === f || (e = g, "point" === f.kind && "point" === e.kind ? roundTo4(f.target.x) === roundTo4(e.target.x) && roundTo4(f.target.y) === roundTo4(e.target.y) : "node" === f.kind && "node" === e.kind && (f.anchor && e.anchor ? roundTo4(f.anchor.x) === roundTo4(e.anchor.x) && roundTo4(f.anchor.y) === roundTo4(e.anchor.y) : f.anchor === e.anchor))) return c;
              if ("port" === g.kind) return g.target === c.id ? c : {
                id: g.target
              };
              if ("point" === g.kind) {
                let a = roundPoint(g.target);
                return undefined === c.over ? {
                  id: a
                } : {
                  id: a,
                  over: c.over
                };
              }
              if (!g.anchor) return {
                id: g.target
              };
              let h = {
                x: roundTo4(g.anchor.x),
                y: roundTo4(g.anchor.y)
              };
              return {
                id: g.target,
                anchor: h
              };
            }(d, j, i, k);
          };
        }
        let r = (a, b, d, e) => {
            let f = q(b, a, e);
            return g => {
              var h;
              let i;
              return (h = c.current.props.canConnect, i = "object" == typeof d ? d : null, true === d && a.anchor && (i = {
                id: a.id
              }), c => {
                let d = f ? f(c) : c;
                return h ? h(connectRequestOf(a, b, d, e)) ? {
                  end: d,
                  fixed: a
                } : i && h(connectRequestOf(i, b, d, e)) ? {
                  end: d,
                  fixed: i
                } : null : isPointEnd(d.id) ? null : {
                  end: d,
                  fixed: a
                };
              })(g);
            };
          },
          s = (a, b) => {
            let c = {
              reason: "keyboard"
            };
            return undefined !== a && (c.edgeId = a), b && (c.event = b), c;
          },
          t = (a, b) => q("from", null, b)(a),
          u = a => null !== a.start && (c.current.props.connectModifiers?.length ?? 0) > 0;
        function v(a, b, c) {
          endIdsMatch(b.id, a.fixed.id) || (k(a.fixed.id, "data-connect-source", null), k(b.id, "data-connect-source", "")), a.fixed = b, a.loose = c, a.accept = r(b, a.side, c ?? false, a.check);
        }
        function w(a, b) {
          a.placedWith = b;
          let c = a.start;
          if (!c) return false;
          let d = q("from", b, a.check),
            e = d(c.end),
            f = c.loose && d(c.loose);
          return !(endRefsEqual(e, a.fixed) && endRefsEqual(f, a.loose)) && (v(a, e, f), true);
        }
        function x(a, b, d, e) {
          let f = r(b, "to", d ?? false, e);
          return a && c.current.props.connectModifiers?.length ? c => {
            let g = f(c);
            if (g) return g;
            let h = q("from", c, e),
              i = h(a.end),
              j = a.loose && h(a.loose);
            return endRefsEqual(i, b) && endRefsEqual(j, d) ? null : r(i, "to", j ?? false, e)(c);
          } : f;
        }
        let y = a => null === a.edge ? x(a.start, a.fixed, a.loose, a.check) : a.accept;
        function z(b, c = false) {
          c || function (a) {
            if (!u(a)) return;
            let b = a.target,
              c = acceptedEndRefOf(b);
            if (endRefsEqual(c, a.placedWith)) return;
            let d = a.fixed,
              e = a.loose;
            if (!w(a, c) || !b?.accepted) return;
            let f = proposedEndOf(b),
              g = a.accept(f);
            g ? A(a, endWithResolution(f, g)) : !b.fixed || endRefsEqual(b.fixed, d) || endRefsEqual(b.fixed, e) ? v(a, d, e) : v(a, b.fixed, null);
          }(b);
          let e = b.target,
            f = b.pointer;
          e && (f = e.anchor ? {
            id: e.id,
            anchor: e.anchor
          } : {
            id: e.id
          });
          let g = e?.fixed ?? b.fixed;
          l(f ? {
            fixed: g,
            moving: f,
            side: b.side,
            edge: b.edge,
            pending: c
          } : null), c || function (b) {
            if (null === b.edge) return;
            let c = d.getEdge(b.edge),
              e = function (a) {
                let b = a.target;
                if (b?.accepted) return b;
                let c = a.pointer;
                return c && "pointer" === a.check.reason ? {
                  id: {
                    x: c.x + a.grab.x,
                    y: c.y + a.grab.y
                  }
                } : b;
              }(b),
              f = c && e && edgeWithMovedEnd(d, c, b.side, e.id, e.anchor);
            f ? a.edges.setDraft(b.edge, f.path, f) : a.edges.setDraft(b.edge, null);
          }(b);
        }
        function A(a, b) {
          let c = a.target,
            d = a => a.accepted && undefined === a.over ? "" : "rejected";
          (!(c && b ? endIdsMatch(c.over ?? c.id, b.over ?? b.id) : c === b) || c && b && d(c) !== d(b)) && (c && k(c.over ?? c.id, "data-connect-over", null), b && k(b.over ?? b.id, "data-connect-over", d(b)));
          a.target = b;
        }
        let B = new Map(),
          C = null;
        function D(a, b) {
          for (let c of [a, ...a.querySelectorAll("*")]) b.has(c) || (b.set(c, c.style.pointerEvents), c.style.setProperty("pointer-events", "none", "important"));
        }
        function E(b, c) {
          var d;
          let e;
          k(b, "data-reconnecting", c);
          let f = B.get(b);
          for (let [a, c] of (B.delete(b), f ?? [])) "important" === a.style.getPropertyPriority("pointer-events") && (a.style.removeProperty("pointer-events"), a.style.pointerEvents = c);
          let g = a.viewportElement.current;
          if (null !== c && g) {
            let a = new Map();
            for (let c of (B.set(b, a), g.querySelectorAll(ITEM_SELECTOR))) itemIdAt(c, g) === b && D(c, a);
          }
          B.size > 0 && !C && g ? (d = g, (e = new MutationObserver(a => {
            for (let b of a) for (let a of b.addedNodes) if (1 === a.nodeType) for (let b of [a, ...a.querySelectorAll(ITEM_SELECTOR)]) {
              let a = B.get(itemIdAt(b, d) ?? "");
              a && D(b, a);
            }
          })).observe(d, {
            childList: true,
            subtree: true
          }), C = e) : 0 === B.size && (C?.disconnect(), C = null);
        }
        let F = a => isPointEnd(a.id) ? undefined : d.getPort(a.id)?.node ?? a.id;
        function G(a, b, c) {
          var e, g;
          let h = (e = f.get().zoom, g = F(c), resolveConnectTarget(d, b, e, a, b, {
            points: false,
            own: g
          })?.over);
          return undefined === h ? {
            id: b
          } : {
            id: b,
            over: h
          };
        }
        function H(b, c, e, f, h, i, j = null, l = null) {
          d.flush();
          let m = a.viewportElement.current?.getBoundingClientRect(),
            n = {
              reason: "pointer" === b ? "pointer" : "keyboard",
              pointer: undefined,
              edgeId: f ?? undefined,
              event: i
            },
            p = {
              reason: b,
              side: c,
              fixed: e,
              start: null === f ? l : null,
              loose: j,
              placedWith: null,
              accept: r(e, c, j ?? false, n),
              check: n,
              resolve: {
                own: F(e)
              },
              edge: f,
              original: h,
              target: null,
              pointer: null,
              client: m ? {
                x: m.left,
                y: m.top
              } : {
                x: 0,
                y: 0
              },
              valid: [],
              step: null,
              anchorMode: false,
              origin: null,
              off: null,
              unpin: null === f ? () => {} : a.culler.pin(f),
              returnFocus: null,
              emptyPress: null,
              grab: {
                x: 0,
                y: 0
              },
              free: null,
              beforeFree: null
            };
          return a.viewportElement.current?.setAttribute("data-connecting", ""), k(e.id, "data-connect-source", ""), null !== f && E(f, c), g.set("connect", true), o = p, p;
        }
        function I(b) {
          o = null, b.off?.(), a.viewportElement.current?.removeAttribute("data-connecting"), k(b.fixed.id, "data-connect-source", null), b.target && k(b.target.over ?? b.target.id, "data-connect-over", null), g.set("connect", false);
        }
        function J(b) {
          o === b && (I(b), l(null), null !== b.edge && (a.edges.setDraft(b.edge, null), E(b.edge, null)), b.unpin(), i(h().connectCanceled));
        }
        function K(b) {
          let f,
            g,
            i,
            k = b.target;
          if (o !== b) return;
          if (!k?.accepted) return void J(b);
          let {
              onConnect: m,
              onReconnect: p
            } = c.current.props,
            q = null === b.edge ? undefined : d.getEdge(b.edge);
          if (q && edgeEndMatches(q, b.side, k.id, k.anchor)) return void J(b);
          I(b);
          let r = b.edge,
            s = null;
          null !== r && (a.edges.holdDraft(r), s = a.edges.draft(r));
          let t = () => nextFrame(() => {
            null === o && l(null), b.unpin(), null !== r && (f?.(), a.edges.draft(r) === s && a.edges.setDraft(r, null), o?.edge !== r && E(r, null));
          });
          try {
            var u, v, w, x, y, A, B, C, D;
            if (null === b.edge) {
              let a,
                c,
                e,
                f = (u = k.fixed ?? b.fixed, e = {
                  from: u.id,
                  to: copyPointEnd(k.id)
                }, u.anchor && (e.fromAnchor = {
                  ...u.anchor
                }), k.anchor && (e.toAnchor = {
                  ...k.anchor
                }), e);
              v = f, a = d.getPort(v.from)?.node ?? v.from, c = new Set(d.edgesOf(a)), i = n(() => {
                for (let b of d.edgesOf(a)) {
                  if (c.has(b)) continue;
                  let a = d.getEdge(b);
                  if (!a) continue;
                  let e = edgeEndRef(a, "from").id,
                    f = edgeEndRef(a, "to").id,
                    g = (a, b) => isPointEnd(b) ? isPointEnd(a) : endIdsMatch(a, b);
                  if (g(e, v.from) && g(f, v.to) || g(e, v.to) && g(f, v.from)) return h().connected(j(e), j(f));
                }
                return null;
              }), g = m?.(f);
            } else {
              let a,
                c,
                e,
                f = (w = b.edge, x = b.side, y = k, A = q, a = {
                  edgeId: w,
                  end: x,
                  target: copyPointEnd(y.id)
                }, y.anchor && (a.anchor = {
                  ...y.anchor
                }), c = A && edgeWithMovedEnd(d, A, x, y.id, y.anchor), (e = c?.path?.points) && (a.points = e.map(a => ({
                  x: a.x,
                  y: a.y
                }))), a);
              B = b.edge, C = b.side, D = k, i = n(() => {
                let a = d.getEdge(B);
                return a && (isPointEnd(D.id) ? isPointEnd(edgeEndRef(a, C).id) : edgeEndMatches(a, C, D.id, D.anchor)) ? h().reconnected(j(edgeEndRef(a, "from").id), j(edgeEndRef(a, "to").id)) : null;
              }), g = p?.(f);
            }
            i(g);
          } catch (a) {
            throw t(), a;
          }
          g && "function" == typeof g.then ? (z(b, true), null !== r && (f = markItemPending(e, r)), g.then(t, t)) : t();
        }
        function L(a, b) {
          a.check.reason = "pointer", a.check.pointer = Object.freeze({
            x: b.x,
            y: b.y
          });
        }
        function N(a, b, c) {
          let d = screenToDiagramPoint(f.get(), {
            x: b.clientX - a.client.x,
            y: b.clientY - a.client.y
          });
          O(a, d, c && a.check.event || b);
        }
        function O(a, b, c) {
          a.pointer = b, L(a, b), a.check.event = c, u(a) && w(a, acceptedEndRefOf(a.target));
          let e = {
              x: b.x + a.grab.x,
              y: b.y + a.grab.y
            },
            g = resolveConnectTarget(d, b, f.get().zoom, a.accept, e, a.resolve);
          A(a, g ? overStateOfTarget(g) : null), z(a);
        }
        function P(a, b) {
          if (!CONNECT_MODIFIER_KEYS.has(b.key) || b.repeat) return false;
          let {
            connectModifiers: d
          } = c.current.props;
          return o !== a || "pointer" !== a.check.reason || !a.pointer || (d && d.length > 0 && O(a, a.pointer, b), true);
        }
        function Q(b) {
          let c = a.viewportElement.current?.getBoundingClientRect();
          c && (b.client = {
            x: c.left,
            y: c.top
          });
        }
        function R(b, c, e, g, k, l, m) {
          let n = H("pick", b, c, e, g, k, l, m);
          n.valid = validConnectTargetIds(d, y(n));
          let p = null,
            q = a => {
              o === n && "touch" !== a.pointerType && (p = a, Q(n), N(n, a));
            },
            r = f.subscribe(() => {
              o === n && p && "pointer" === n.check.reason && N(n, p, true);
            }),
            s = b => {
              let c = b.target;
              o !== n || c && a.viewportElement.current?.contains(c) || c?.closest?.("[data-diagram-toolbar], [data-diagram-minimap], [data-diagram-help]") || J(n);
            },
            t = a => {
              let b = n.emptyPress;
              o !== n || b?.pointerId !== a.pointerId || (n.emptyPress = null, Math.hypot(a.clientX - b.x, a.clientY - b.y) > 3 || (Q(n), N(n, a), n.target?.accepted && isPointEnd(n.target.id) ? K(n) : J(n)));
            },
            u = a => {
              !(o !== n || P(n, a)) && "keydown" === a.type && "Escape" === a.key && (a.preventDefault(), a.stopPropagation(), J(n), n.returnFocus?.isConnected && n.returnFocus.focus());
            };
          return window.addEventListener("pointermove", q, true), window.addEventListener("pointerdown", s, true), window.addEventListener("pointerup", t, true), window.addEventListener("keydown", u, true), window.addEventListener("keyup", u, true), n.off = () => {
            r(), window.removeEventListener("pointermove", q, true), window.removeEventListener("pointerdown", s, true), window.removeEventListener("pointerup", t, true), window.removeEventListener("keydown", u, true), window.removeEventListener("keyup", u, true);
          }, null !== e && g ? i(h().reconnectStarted(j(g.id), W(e), T(n))) : i(h().connectStarted(j(c.id), T(n))), n;
        }
        function S(b, c, e, f = false) {
          let g,
            k = y(b);
          if (e) {
            let a = k({
              id: c,
              anchor: e
            });
            g = a ? {
              end: a.end,
              accepted: true,
              fixed: a.fixed
            } : {
              end: {
                id: c,
                anchor: e
              },
              accepted: false
            };
          } else g = connectTargetOnItem(d, c, k);
          A(b, g ? overStateOfTarget(g) : {
            id: c,
            accepted: false
          }), b.step = null, b.anchorMode = false, z(b);
          let l = b.target,
            m = "string" == typeof l?.id ? l.id : c;
          a.focusItem(m, {
            reason: "keyboard"
          }), f || i(h().connectOver(j(m), l?.accepted === true));
        }
        function T(a) {
          let c = a.target ? {
              id: a.target.id
            } : null,
            e = defaultFreeEndPoint(d, a.fixed, c, b.gridSize.current);
          return null !== e && null !== a.accept(G(a.accept, e, a.fixed));
        }
        function U(a, b) {
          let c = G(a.accept, b, a.fixed),
            d = a.accept(c);
          a.free = b;
          let e = f.getOpenBounds();
          !e || b.x >= e.x && b.y >= e.y && b.x <= e.x + e.width && b.y <= e.y + e.height || f.panTo(b, {
            reason: "keyboard"
          }), A(a, endWithResolution(c, d)), z(a);
          let g = a.target;
          return g?.accepted && isPointEnd(g.id) ? g.id : null;
        }
        function V(a, b) {
          a.beforeFree = a.target, a.anchorMode = false, a.step = null;
          let c = U(a, b);
          c ? i(h().freeEndStarted(Math.round(c.x), Math.round(c.y))) : i(h().connectOver(h().pointEnd, false));
        }
        function W(a) {
          let b = d.getEdge(a);
          return b ? b.label ?? h().edgeName(j(edgeEndRef(b, "from").id), j(edgeEndRef(b, "to").id)) : a;
        }
        function X(a, c, e) {
          if (a.free) return void function (a, c, d, e) {
            let f = ARROW_KEY_DIRECTIONS[d];
            if (!f) return;
            let g = b.gridSize.current * (e ? 4 : 1),
              j = DIRECTION_VECTORS[f],
              k = U(a, {
                x: c.x + j.x * g,
                y: c.y + j.y * g
              });
            k ? i(h().freeEndMoved(Math.round(k.x), Math.round(k.y))) : i(h().connectOver(h().pointEnd, false));
          }(a, a.free, c, e);
          let f = a.target;
          if (a.anchorMode && f && "string" == typeof f.id) {
            if (!ARROW_KEY_DIRECTIONS[c]) return;
            let b = f.id,
              g = nextAnchorStep(d, b, a.step, c, e, a.accept, f.anchor);
            return g ? (a.step = g.step, A(a, overStateOfTarget(g.target)), z(a), void i(h().anchorAt(a.target?.anchor ?? null, j(b)))) : void i(h().noAnchors(j(b)));
          }
          let g = ARROW_KEY_DIRECTIONS[c];
          if (!g) return;
          let k = function (a, b, c, d) {
            let e = isPointEnd(b) ? {
              ...b,
              width: 0,
              height: 0
            } : connectItemBounds(a, b);
            if (!e) return null;
            let f = [];
            for (let c of d) {
              if (c === b) continue;
              let d = connectItemBounds(a, c);
              d && f.push({
                id: c,
                rect: d
              });
            }
            return nearestInDirection(e, f, c);
          }(d, f?.id ?? a.fixed.id, g, a.valid);
          null === k ? i(h().noNodeInDirection(g)) : S(a, k);
        }
        return {
          handle: {
            claim: function (b, e) {
              if (o?.reason === "pick") {
                var g = o,
                  h = b,
                  i = e;
                if (0 !== h.button || h.defaultPrevented) return null;
                d.flush(), Q(g);
                let a = f.get(),
                  c = screenToDiagramPoint(a, {
                    x: h.clientX - g.client.x,
                    y: h.clientY - g.client.y
                  });
                L(g, c), g.check.event = h, u(g) && w(g, acceptedEndRefOf(g.target));
                let j = resolveConnectTarget(d, c, a.zoom, g.accept, c, g.resolve);
                if (!j || isPointEnd(j.end.id) && undefined === j.end.over) return g.emptyPress = {
                  pointerId: h.pointerId,
                  x: h.clientX,
                  y: h.clientY
                }, null;
                g.emptyPress = null, N(g, h);
                let k = false;
                return {
                  ownsClick: true,
                  move: (a, b) => !k && o === g && !!i.isConnected && (N(g, a, b), true),
                  end(a) {
                    k || (k = true, o === g && (a ? K(g) : J(g)));
                  }
                };
              }
              if (o?.reason === "keyboard" && J(o), 0 !== b.button || o || b.defaultPrevented) return null;
              d.flush();
              let j = function (b, e) {
                let g = b.target,
                  {
                    onReconnect: h
                  } = c.current.props,
                  i = g?.closest?.("[data-diagram-edge-handle]");
                if (i && e.contains(i)) {
                  if (!h) return null;
                  let b = i.getAttribute("data-diagram-edge-handle") ?? "",
                    c = "from" === i.getAttribute("data-end") ? "from" : "to",
                    e = d.getEdge(b);
                  return !e || !d.isEdgeResolved(b) || a.edges.draft(b) ? null : {
                    side: c,
                    fixed: edgeEndRef(e, oppositeEnd(c)),
                    edge: b,
                    original: edgeEndRef(e, c)
                  };
                }
                return function (a, b) {
                  let e,
                    g = a.target?.closest?.("[data-diagram-connect-handle]");
                  if (!g || !c.current.props.onConnect) return null;
                  let h = dataIdWithin(g.closest("[data-diagram-port], [data-diagram-node]"), b);
                  if (null === h) return null;
                  let i = undefined !== d.getPort(h);
                  if (!i && !d.getNode(h)) return null;
                  let j = f.get(),
                    k = b.getBoundingClientRect(),
                    l = screenToDiagramPoint(j, {
                      x: a.clientX - k.left,
                      y: a.clientY - k.top
                    }),
                    m = connectHandleAnchors.get(g);
                  i || (e = m ? {
                    ...m
                  } : outlineAnchorNear(d, h, l, 8 / j.zoom));
                  let n = {
                      reason: "pointer",
                      pointer: Object.freeze(l),
                      event: a
                    },
                    o = e && !m ? {
                      id: h
                    } : null,
                    p = {
                      end: e ? {
                        id: h,
                        anchor: e
                      } : {
                        id: h
                      },
                      loose: o
                    };
                  return {
                    side: "to",
                    fixed: t(p.end, n),
                    edge: null,
                    original: null,
                    loose: o && t(o, n),
                    start: p
                  };
                }(b, e);
              }(b, e);
              if (!j) return null;
              let k = {
                  x: b.clientX,
                  y: b.clientY
                },
                l = null,
                m = false,
                n = suppressNativeDrag(() => null !== l);
              return {
                ownsClick: null === j.edge,
                move(a, b) {
                  if (m) return false;
                  if (!l) {
                    if (3 >= Math.hypot(a.clientX - k.x, a.clientY - k.y)) return false;
                    l = H("pointer", j.side, j.fixed, j.edge, j.original, a, j.loose, j.start);
                    let b = j.original?.id;
                    if (undefined !== b && isPointEnd(b)) {
                      let a = screenToDiagramPoint(f.get(), {
                        x: k.x - l.client.x,
                        y: k.y - l.client.y
                      });
                      l.grab = {
                        x: b.x - a.x,
                        y: b.y - a.y
                      };
                    }
                    window.getSelection?.()?.removeAllRanges();
                    let c = l,
                      d = a => {
                        P(c, a) || "keydown" !== a.type || "Escape" !== a.key || (a.preventDefault(), a.stopPropagation(), m = true, n(), J(c));
                      };
                    window.addEventListener("keydown", d, true), window.addEventListener("keyup", d, true), c.off = () => {
                      window.removeEventListener("keydown", d, true), window.removeEventListener("keyup", d, true);
                    };
                  }
                  return o === l && (N(l, a, b), true);
                },
                end(a) {
                  if (!m) {
                    if (m = true, n(), !l) {
                      a && R(j.side, j.fixed, j.edge, j.original, b, j.loose, j.start);
                      return;
                    }
                    a ? K(l) : J(l);
                  }
                }
              };
            },
            key(e, f) {
              let g = o;
              if (g && "pointer" !== g.reason) {
                var k;
                let c;
                return !(e.ctrlKey || e.metaKey || e.altKey || "?" === e.key || "Tab" === e.key || CONNECT_MODIFIER_KEYS.has(e.key)) && (e.preventDefault(), (k = "Escape" !== e.key, c = "pointer" === g.check.reason, g.check.reason = "keyboard", g.check.pointer = undefined, c && k && function (a) {
                  let b = a.target;
                  if (!b) return;
                  let c = undefined === b.over ? null : connectTargetOnItem(d, b.over, a.accept);
                  if (c) {
                    A(a, overStateOfTarget(c)), z(a);
                    return;
                  }
                  let e = proposedEndOf(b),
                    f = isPointEnd(e.id) ? G(a.accept, e.id, a.fixed) : e,
                    g = a.accept(f),
                    h = endWithResolution(f, g);
                  if (!g && "string" == typeof b.id) {
                    let c = connectTargetOnItem(d, b.id, a.accept);
                    c && (h = overStateOfTarget(c));
                  }
                  A(a, h), z(a);
                }(g), g.check.event = e, "Escape" === e.key) ? (J(g), null !== g.origin && a.focusItem(g.origin, {
                  reason: "keyboard"
                })) : "Enter" === e.key ? g.target ? K(g) : i(h().connectStarted(j(g.fixed.id), T(g))) : "f" === e.key || "F" === e.key ? !function (a) {
                  if (a.free) {
                    let b = a.free;
                    a.free = null;
                    let c = a.beforeFree;
                    a.beforeFree = null;
                    let e = c && "string" == typeof c.id ? c.id : nearestConnectCandidate(d, b, a.valid);
                    if (null === e) {
                      A(a, null), z(a), i(h().noConnectTargets);
                      return;
                    }
                    let f = c && c.id === e ? proposedEndOf(c) : undefined;
                    S(a, e, f?.anchor);
                    return;
                  }
                  let c = a.target ? {
                      id: a.target.id
                    } : null,
                    e = defaultFreeEndPoint(d, a.fixed, c, b.gridSize.current);
                  null === e || null === a.accept(G(a.accept, e, a.fixed)) ? i(h().connectOver(h().pointEnd, false)) : V(a, e);
                }(g) : g.free ? ARROW_KEY_DIRECTIONS[e.key] && X(g, e.key, e.shiftKey) : "a" === e.key || "A" === e.key ? !function (a) {
                  let b = a.target;
                  if (!b || "string" != typeof b.id || !d.getNode(b.id)) return;
                  let c = b.id,
                    e = j(c);
                  if (a.anchorMode) {
                    a.anchorMode = false, a.step = null, A(a, endWithResolution({
                      id: c
                    }, a.accept({
                      id: c
                    }))), z(a);
                    let b = a.target;
                    i(b?.accepted ? h().anchorAt(b.anchor ?? null, e) : h().connectOver(e, false));
                    return;
                  }
                  nextAnchorStep(d, c, null, "ArrowUp", true, a.accept) ? (a.anchorMode = true, i(h().anchorAt(b.anchor ?? null, j(c)))) : i(h().noAnchors(e));
                }(g) : ARROW_KEY_DIRECTIONS[e.key] && X(g, e.key, e.shiftKey), true);
              }
              if ("c" !== e.key && "C" !== e.key || e.ctrlKey || e.metaKey || e.altKey || e.repeat || o) return false;
              let l = e.target;
              return l !== f && !!isItemOrContainer(l, f) && !!l.matches("[data-diagram-node], [data-diagram-port], [data-diagram-edge]") && function (e, f) {
                let g = e.target,
                  k = dataIdWithin(g, f);
                if (null === k) return false;
                let {
                  onConnect: l
                } = c.current.props;
                d.flush();
                let m = g.matches("[data-diagram-edge]") ? d.getEdge(k) : undefined;
                if (m) return function (e, f, g) {
                  if (!c.current.props.onReconnect) return false;
                  if (e.preventDefault(), a.edges.draft(f)) return true;
                  let k = function (a, b, c) {
                      if (undefined === c) return "to";
                      let d = edgeEndRef(b, "from").id,
                        e = edgeEndRef(b, "to").id;
                      if (c === e) return "from";
                      if (c === d) return "to";
                      let f = b => isPointEnd(b) ? null : a.getPort(b)?.node ?? b,
                        g = f(c);
                      return f(e) === g && f(d) !== g ? "from" : "to";
                    }(d, g, a.focus.originOf(f)),
                    l = e.shiftKey ? oppositeEnd(k) : k,
                    m = edgeEndRef(g, l),
                    n = edgeEndRef(g, oppositeEnd(l)),
                    o = r(n, l, false, s(f, e)),
                    p = validConnectTargetIds(d, o),
                    q = defaultFreeEndPoint(d, n, m, b.gridSize.current),
                    t = null !== q && null !== o(G(o, q, n));
                  if (0 === p.length && !t) return i(h().noConnectTargets), true;
                  let u = H("keyboard", l, n, f, m, e);
                  u.origin = f, u.valid = p;
                  let v = m.id;
                  if (isPointEnd(v) && null !== o(G(o, v, n))) return "string" == typeof n.id && a.focusItem(n.id, {
                    reason: "keyboard"
                  }), V(u, v), true;
                  let w = isPointEnd(v) ? nearestConnectCandidate(d, v, p) : v;
                  return null === w ? (J(u), i(h().noConnectTargets)) : (S(u, w, isPointEnd(v) ? undefined : m.anchor, true), i(h().reconnectStarted(j(v), W(f), T(u)))), true;
                }(e, k, m);
                if (!l || !(d.getNode(k) || d.getPort(k))) return false;
                e.preventDefault();
                let n = t({
                    id: k
                  }, s(undefined, e)),
                  o = {
                    end: {
                      id: k
                    },
                    loose: null
                  },
                  p = x(o, n, null, s(undefined, e)),
                  q = validConnectTargetIds(d, p),
                  u = defaultFreeEndPoint(d, n, null, b.gridSize.current);
                if (0 === q.length && (null === u || null === p(G(p, u, n)))) return i(h().noConnectTargets), true;
                let v = H("keyboard", "to", n, null, null, e, null, o);
                return v.origin = k, v.valid = q, i(h().connectStarted(j(n.id), T(v))), true;
              }(e, f);
            },
            blur(b, c) {
              let d = o;
              d?.reason !== "keyboard" || c && (a.contains(c) || c.closest?.("[data-diagram-help]")) || J(d);
            }
          },
          start: function (b) {
            if (!c.current.props.onConnect || (d.flush(), !(d.getNode(b) || d.getPort(b)))) return;
            o && J(o);
            let e = t({
                id: b
              }, s()),
              f = {
                end: {
                  id: b
                },
                loose: null
              };
            if (0 === validConnectTargetIds(d, x(f, e, null, s())).length) return void i(h().noConnectTargets);
            let g = document.activeElement;
            R("to", e, null, null, undefined, null, f).returnFocus = g instanceof HTMLElement && g !== document.body ? g : null, a.focusItem(b, {
              reason: "keyboard"
            });
          },
          cancel() {
            o && J(o), m.dispose();
          }
        };
      }(D, P, p);
      return D.connect.current = a.handle, P.startConnect.current = a.start, () => {
        a.cancel(), D.connect.current === a.handle && (D.connect.current = null), P.startConnect.current === a.start && (P.startConnect.current = null);
      };
    }, [D, P, g]), i = !u, j = {
      props: a,
      gridSize: E
    }, (q = useRef(j)).current = j, useLayoutEffect(() => {
      if (!i) return;
      let a = function (a, b) {
        let {
            store: c,
            culler: d,
            selection: e,
            interaction: f,
            viewport: g,
            edges: h,
            contents: i
          } = a,
          j = null,
          k = a => a.live ?? a.props.current,
          l = a => null !== a.element.current && undefined !== a.props.current.onPositionChange,
          m = a => h.get(a)?.segments ?? [];
        function n(b) {
          let c = b.element.current;
          return c?.getAttribute("aria-label")?.trim() || c && function (a) {
            let b = "",
              c = a.ownerDocument.createTreeWalker(a, NodeFilter.SHOW_TEXT);
            for (let d = c.nextNode(); d; d = c.nextNode()) {
              let c = d.parentElement?.closest(CONTROL_SELECTOR);
              c && a.contains(c) || (b += d.textContent ?? "");
            }
            return b.replace(/\s+/g, " ").trim();
          }(c) || editorMessagesOf(a.messages.current).edgeContent;
        }
        let o = b => editorMessagesOf(a.messages.current).contentPosition(Math.round(100 * b.at), b.side);
        function p(a, b) {
          a.live = b, a.place();
        }
        function q(a, b) {
          let c = a?.element.current;
          c && (b ? c.setAttribute("data-dragging", "") : c.removeAttribute("data-dragging"));
        }
        function r(a, b, g, h) {
          c.flush();
          let i = e.getMode();
          if ("pointer" === b && !e.get().includes(a) && "none" !== i && e.isSelectable(a)) {
            let b = h.shiftKey || h.metaKey || h.ctrlKey;
            e.request(selectionAfterClick(e.get(), a, b, i), "pointer");
          }
          let l = {
            edge: a,
            reason: b,
            entries: g,
            index: 0,
            starts: new Map(g.map(a => [a, k(a)])),
            origin: null,
            off: null,
            unpin: d.pin(a)
          };
          return q(g[0], true), f.set("content", true), j = l, l;
        }
        function s(b, c) {
          let d;
          if (j !== b) return;
          for (let a of (j = null, b.off?.(), b.entries)) q(a, false);
          f.set("content", false);
          let e = c ? b.entries.filter(a => {
            let c,
              d = b.starts.get(a);
            return null !== a.live && undefined !== d && (c = a.live, c.at !== d.at || c.side !== d.side);
          }) : [];
          for (let a of b.entries) e.includes(a) || (a.live = null, a.place());
          if (!c) {
            let c;
            b.unpin(), c = editorMessagesOf(a.messages.current).moveCanceled, a.announce("drag", c);
            return;
          }
          let g = b.entries.slice(b.index, b.index + 1);
          d = (e.length > 0 ? e : g).map(b => {
            let {
              at: c,
              side: d
            } = k(b);
            return editorMessagesOf(a.messages.current).contentMoved(n(b), Math.round(100 * c), d);
          }).join(" "), a.announce("drag", d);
          let h = e.length,
            i = () => {
              0 == (h -= 1) && b.unpin();
            };
          for (let a of (0 === h && b.unpin(), e)) !function (a, b) {
            let c,
              d = a.live;
            if (!d) return b();
            let e = () => nextFrame(() => {
              a.live === d && (a.live = null, a.place()), b();
            });
            try {
              c = a.props.current.onPositionChange?.({
                at: d.at,
                side: d.side
              });
            } finally {
              if (c && "function" == typeof c.then) {
                let b = markElementPending(a.element.current),
                  d = () => {
                    b(), e();
                  };
                c.then(d, d);
              } else e();
            }
          }(a, i);
        }
        return {
          handle: {
            claim(b, c) {
              if (j?.reason === "keyboard" && s(j, false), 0 !== b.button || j || b.defaultPrevented || f.has("connect")) return null;
              let d = function (a, b) {
                let c = a.target?.closest?.("[data-diagram-edge-content]");
                if (!c || !b.contains(c)) return null;
                let d = c.getAttribute("data-diagram-edge-content");
                if (null === d) return null;
                for (let a of i.get(d) ?? []) if (a.element.current === c) return l(a) ? a : null;
                return null;
              }(b, c);
              if (!d) return null;
              let e = d.element.current?.getAttribute("data-diagram-edge-content");
              if (!e) return null;
              let h = {
                  x: b.clientX,
                  y: b.clientY
                },
                k = diagramPointerTracker(a, b),
                n = null,
                o = false,
                q = suppressNativeDrag(() => null !== n);
              return {
                move(a) {
                  if (o) return false;
                  if (!n) {
                    if (3 >= Math.hypot(a.clientX - h.x, a.clientY - h.y)) return false;
                    n = r(e, "pointer", [d], b), window.getSelection?.()?.removeAllRanges();
                    let c = n,
                      f = onEscapeCapture(() => {
                        o = true, q(), s(c, false);
                      });
                    c.off = f;
                  }
                  if (j !== n) return false;
                  let c = n.starts.get(d);
                  if (!c) return false;
                  let f = 16 / g.get().zoom;
                  return p(d, function (a, b, c, d, e) {
                    let f = closestPointOnPath(a, c),
                      g = closestPointOnPath(a, d);
                    if (!f || !g) return b;
                    let h = Math.min(1, Math.max(0, b.at + g.at - f.at)),
                      i = signedSideDistance(a, d, g),
                      j = CONTENT_SIDE_SIGN[b.side];
                    if (0 !== j && j * i >= 0) {
                      let b = j * signedSideDistance(a, c, f);
                      i += j * Math.max(0, 1.25 * e - b);
                    }
                    return Math.abs(i) <= e ? {
                      at: h,
                      side: "on"
                    } : {
                      at: h,
                      side: i > 0 ? "left" : "right"
                    };
                  }(m(e), c, k.at, k(a).pointer, f)), true;
                },
                end(a) {
                  !o && (o = true, q(), n && s(n, a));
                }
              };
            },
            key(c, d) {
              let e = j;
              if (e?.reason === "keyboard") {
                if (c.ctrlKey || c.metaKey || c.altKey || "?" === c.key) return false;
                c.preventDefault();
                let d = e.entries[e.index];
                return !d || ("Escape" === c.key || "Enter" === c.key ? s(e, "Enter" === c.key) : "Tab" === c.key ? !function (b, c) {
                  let d = b.entries.length;
                  q(b.entries[b.index], false), b.index = (b.index + (c ? d - 1 : 1)) % d;
                  let e = b.entries[b.index];
                  if (e) {
                    let b;
                    q(e, true), b = `${n(e)}: ${o(k(e))}`, a.announce("drag", b);
                  }
                }(e, c.shiftKey) : !function (c, d, e) {
                  let f,
                    g = k(d);
                  if ("s" === e.key || "S" === e.key) {
                    let a = CONTENT_SIDE_CYCLE[(CONTENT_SIDE_CYCLE.indexOf(g.side) + 1) % CONTENT_SIDE_CYCLE.length] ?? "on";
                    p(d, {
                      at: g.at,
                      side: a
                    });
                  } else {
                    var h, i;
                    let a,
                      f = ARROW_ALONG_SIGN[e.key];
                    if (undefined === f) return;
                    let j = f * b.current.gridSize * (e.shiftKey ? 4 : 1);
                    p(d, {
                      at: (h = m(c.edge), i = g.at, 0 === (a = function (a) {
                        let b = flattenSegments(a),
                          c = 0;
                        for (let a = 1; a < b.length; a++) c += pointDistance(b[a - 1], b[a]);
                        return c;
                      }(h)) ? i : Math.min(1, Math.max(0, i + j / a))),
                      side: g.side
                    });
                  }
                  f = o(k(d)), a.announce("drag", f);
                }(e, d, c), true);
              }
              return function (b, c) {
                let d;
                if ("m" !== b.key && "M" !== b.key || b.ctrlKey || b.metaKey || b.altKey || b.repeat || j) return false;
                let e = b.target;
                if (e === c || !isItemOrContainer(e, c) || !e.matches("[data-diagram-edge]")) return false;
                let f = e.getAttribute("data-id");
                if (null === f) return false;
                let g = [...(i.get(f) ?? [])].filter(l),
                  h = g[0];
                return !!h && (b.preventDefault(), r(f, "keyboard", g, b).origin = e, d = `${editorMessagesOf(a.messages.current).contentMoveStarted(n(h), itemAccessibleName(a, f))} ${o(k(h))}`, a.announce("drag", d), true);
              }(c, d);
            },
            blur(a) {
              j?.reason === "keyboard" && a === j.origin && s(j, false);
            }
          },
          cancel() {
            j && s(j, false);
          }
        };
      }(D, q);
      return D.contentMove.current = a.handle, () => {
        a.cancel(), D.contentMove.current === a.handle && (D.contentMove.current = null);
      };
    }, [D, i]), k = !u && undefined !== B, l = {
      props: a,
      gridSize: E
    }, (r = useRef(l)).current = l, useLayoutEffect(() => {
      if (!k) return;
      let a = function (a, b, c) {
        let {
            store: d,
            culler: e,
            selection: f,
            interaction: g,
            viewport: h,
            items: i,
            contents: j
          } = a,
          k = b => a.announce("drag", b),
          l = settledAnnouncer(d, k),
          m = null,
          n = nodeGeometryReader(d),
          o = (a, b, c) => {
            let d = i.get(a);
            d && (c ? d.setAttribute(b, "") : d.removeAttribute(b));
          },
          p = alignmentGuideCollector(b.guides),
          q = a => {
            for (let b of j.get(a) ?? []) if (b.element.current && b.props.current.onPositionChange) return true;
            return false;
          },
          r = c => b.draggableEdges.has(c) && !!d.getEdge(c) && !a.edges.draft(c);
        function s(b, c, h) {
          let i, j, k, l, n, p;
          d.flush();
          let q = d.getEdge(b);
          if (!q || !r(b)) return null;
          let s = edgeEndIds(q),
            u = movedEndPoints(a, b, s);
          if (!u) return null;
          let v = f.getMode();
          if ("pointer" === c && !f.get().includes(b) && "none" !== v && f.isSelectable(b)) {
            let a = h.shiftKey || h.metaKey || h.ctrlKey;
            f.request(selectionAfterClick(f.get(), b, a, v), "pointer");
          }
          let w = {
            edge: b,
            reason: c,
            given: s,
            points: u,
            box: (k = (j = (i = [s.from, s.to].filter(isPointEnd)).length > 0 ? i : [u.from, u.to]).map(a => a.x), l = j.map(a => a.y), {
              x: n = Math.min(...k),
              y: p = Math.min(...l),
              width: Math.max(...k) - n,
              height: Math.max(...l) - p
            }),
            result: null,
            delta: {
              x: 0,
              y: 0
            },
            offset: {
              x: 0,
              y: 0
            },
            origin: null,
            off: null,
            unpin: e.pin(b),
            event: h,
            raw: {
              x: 0,
              y: 0
            },
            pointer: undefined
          };
          return w.off = listenModifierKeys(a => {
            m === w && (w.event = a, t(w, w.raw, w.pointer));
          }), o(b, "data-dragging", true), g.set("keyboard" === c ? KEYBOARD_MOVE_INTERACTION : "edgeMove", true), m = w, w;
        }
        function t(b, e, f) {
          var g, i;
          b.raw = e, b.pointer = f;
          let {
              dragModifiers: j
            } = c.current.props,
            k = h.get(),
            l = function (a, b, c, d, e) {
              if (!d || 0 === d.length) return c;
              let f = [{
                  id: a,
                  x: b.x,
                  y: b.y
                }],
                g = [{
                  id: a,
                  x: b.x + c.x,
                  y: b.y + c.y
                }],
                {
                  query: h
                } = e,
                i = {
                  ...e,
                  start: f,
                  proposed: g,
                  query: {
                    ...h,
                    bounds: c => c === a ? {
                      ...b
                    } : h.bounds(c)
                  }
                },
                j = g;
              for (let a of d) j = a(j, i);
              let k = j.find(b => b.id === a);
              return k ? {
                x: k.x - b.x,
                y: k.y - b.y
              } : c;
            }(b.edge, b.box, e, j, {
              reason: b.reason,
              originalEvent: b.event,
              ...(f ? {
                pointer: f
              } : {}),
              zoom: k.zoom,
              gridSize: c.current.gridSize,
              visible: h.getVisibleBounds() ?? {
                x: 0,
                y: 0,
                width: 0,
                height: 0
              },
              query: n,
              guide: p.guide
            }),
            m = 0 === l.x && 0 === l.y ? b.given : (g = b.given, i = b.points, hasPointEnd(g) ? {
              from: shiftPointEnd(g.from, l),
              to: shiftPointEnd(g.to, l)
            } : {
              from: shiftPointEnd(i.from, l),
              to: shiftPointEnd(i.to, l)
            }),
            o = d.getEdge(b.edge),
            q = hasPointEnd(b.given) ? undefined : l,
            r = !!o && draftEdgeWithEnds(a, b.edge, o, m, q);
          b.result = r ? m : null, b.delta = l, p.show(null !== b.result && !endPairsEqual(b.result, b.given));
        }
        function u(b, e, f = false) {
          let h, j;
          if (m !== b) return;
          m = null, b.off?.(), o(b.edge, "data-dragging", false), p.show(false), g.set("keyboard" === b.reason ? KEYBOARD_MOVE_INTERACTION : "edgeMove", false);
          let n = b.result;
          if (!e || !n || endPairsEqual(n, b.given)) {
            if (a.edges.setDraft(b.edge, null), b.unpin(), f) return;
            e ? n && k(editorMessagesOf(a.messages.current).edgeMoved(itemAccessibleName(a, b.edge))) : k(editorMessagesOf(a.messages.current).moveCanceled);
            return;
          }
          let {
              onEdgeMove: q
            } = c.current.props,
            r = b.edge,
            s = d.getEdge(r);
          a.edges.holdDraft(r);
          let t = a.edges.draft(r),
            v = () => nextFrame(() => {
              h?.(), a.edges.draft(r) === t && a.edges.setDraft(r, null), b.unpin();
            }),
            w = {
              edgeId: r,
              from: n.from,
              to: n.to,
              reason: b.reason,
              delta: b.delta
            };
          try {
            j = q?.(w);
          } finally {
            j && "function" == typeof j.then ? (h = markItemPending(i, r), j.then(v, v)) : v();
          }
          l.when(() => d.getEdge(r) !== s ? editorMessagesOf(a.messages.current).edgeMoved(itemAccessibleName(a, b.edge)) : null, j);
        }
        return {
          handle: {
            cancelKeyboardMove() {
              m?.reason === "keyboard" && u(m, false);
            },
            claim(b, c) {
              if (m?.reason === "keyboard" && u(m, false), 0 !== b.button || m || b.defaultPrevented || g.editing()) return null;
              let d = function (a, b) {
                let c = a.target,
                  d = c?.closest?.("[data-diagram-edge]");
                if (!d || !b.contains(d)) return null;
                let e = d.getAttribute("data-id");
                return null !== e && r(e) ? e : null;
              }(b, c);
              if (null === d) return null;
              let e = {
                  x: b.clientX,
                  y: b.clientY
                },
                f = diagramPointerTracker(a, b),
                h = null,
                i = false,
                j = suppressNativeDrag(() => null !== h);
              return {
                move(a, c) {
                  if (i) return false;
                  if (!h) {
                    if (3 >= Math.hypot(a.clientX - e.x, a.clientY - e.y)) return false;
                    if (!(h = s(d, "pointer", b))) return i = true, j(), false;
                    window.getSelection?.()?.removeAllRanges();
                    let c = h,
                      f = onEscapeCapture(() => {
                        i = true, j(), u(c, false);
                      }),
                      g = c.off;
                    c.off = () => {
                      g?.(), f();
                    };
                  }
                  if (m !== h) return false;
                  let {
                    pointer: g,
                    delta: k
                  } = f(a);
                  return c || (h.event = a), t(h, k, g), true;
                },
                end(a) {
                  !i && (i = true, j(), h && u(h, a));
                }
              };
            },
            key(b, e) {
              let f = m;
              if (f?.reason === "keyboard") {
                var h;
                if (b.ctrlKey || b.metaKey || b.altKey) return false;
                if ("Escape" === b.key || "Enter" === b.key) return b.preventDefault(), u(f, "Enter" === b.key), true;
                if (("m" === b.key || "M" === b.key) && q(f.edge)) return u(f, false, true), false;
                let d = nudgeDeltaForKey(b.key, b.shiftKey, c.current.gridSize);
                if (!d) return "?" !== b.key && "Tab" !== b.key && (b.preventDefault(), true);
                b.preventDefault(), f.event = b, f.offset = {
                  x: f.offset.x + d.x,
                  y: f.offset.y + d.y
                }, t(f, f.offset);
                let e = f.result ? isPointEnd((h = f.result).from) ? h.from : isPointEnd(h.to) ? h.to : null : null;
                return e && k(editorMessagesOf(a.messages.current).freeEndMoved(Math.round(e.x), Math.round(e.y))), true;
              }
              if ("m" !== b.key && "M" !== b.key || b.ctrlKey || b.metaKey || b.altKey || b.repeat || m || g.editing()) return false;
              let i = b.target;
              if (i === e || !isItemOrContainer(i, e) || !i.matches("[data-diagram-edge]")) return false;
              let j = i.getAttribute("data-id");
              if (null === j) return false;
              if (d.flush(), !r(j)) return !q(j) && (b.preventDefault(), k(editorMessagesOf(a.messages.current).edgeNotMovable(itemAccessibleName(a, j))), true);
              b.preventDefault();
              let l = s(j, "keyboard", b);
              return !l || (l.origin = i, t(l, l.offset), k(editorMessagesOf(a.messages.current).moveStarted(itemAccessibleName(a, j), 1)), true);
            },
            nudge(a, e) {
              if (a.ctrlKey || a.metaKey || a.altKey || m || g.editing()) return false;
              let f = a.target;
              if (f === e || !f.matches("[data-diagram-edge]")) return false;
              let h = f.getAttribute("data-id");
              if (null === h || !b.draggableEdges.has(h)) return false;
              let i = nudgeDeltaForKey(a.key, a.shiftKey, c.current.gridSize);
              if (!i) return false;
              a.preventDefault(), d.flush();
              let j = s(h, "keyboard", a);
              return !j || (t(j, i), u(j, true), true);
            },
            blur(a) {
              m?.reason === "keyboard" && a === m.origin && u(m, false);
            }
          },
          cancel() {
            m && u(m, false), l.dispose();
          }
        };
      }(D, P, r);
      return D.edgeMove.current = a.handle, () => {
        a.cancel(), D.edgeMove.current === a.handle && (D.edgeMove.current = null);
      };
    }, [D, P, k]), m = !u && L, s = useRef(A ?? (() => {})), A && (s.current = A), useLayoutEffect(() => {
      if (!m) return;
      let a = function (a, b) {
        let {
            store: c,
            selection: d,
            focus: e,
            interaction: f
          } = a,
          g = settledAnnouncer(c, b => a.announce("delete", b));
        function h(d) {
          var e;
          let f;
          c.flush();
          let h = function (a, b) {
            let c = new Set(),
              d = new Set(),
              e = (b, d) => {
                if (!c.has(b) && !(d > 64)) for (let f of (c.add(b), a.childrenOf(b))) e(f, d + 1);
              };
            for (let c of b) a.getNode(c) ? e(c, 0) : a.getEdge(c) && d.add(c);
            for (let b of c) for (let c of a.edgesOf(b)) d.add(c);
            return {
              nodeIds: [...c],
              edgeIds: [...d]
            };
          }(c, d);
          if (0 === h.nodeIds.length && 0 === h.edgeIds.length) return;
          let i = d.find(a => c.getNode(a) || c.getEdge(a)),
            j = undefined === i ? "" : itemAccessibleName(a, i),
            k = (e = new Set(d), f = () => {
              let b = 0,
                d = 0;
              for (let a of h.nodeIds) !c.getNode(a) && b++;
              for (let a of h.edgeIds) !c.getEdge(a) && (e.has(a) ? b++ : d++);
              return 0 === b && 0 === d ? null : editorMessagesOf(a.messages.current).deleted(j, b, d);
            }, () => {
              c.flush();
              let b = f();
              null === b ? g.when(f) : a.announce("delete", b);
            }),
            l = b.current({
              nodeIds: [...h.nodeIds],
              edgeIds: [...h.edgeIds]
            });
          l && "function" == typeof l.then ? l.then(k, () => {}) : k();
        }
        return {
          remove: h,
          key(a, b) {
            var c, g;
            return !("Delete" !== a.key && "Backspace" !== a.key || a.ctrlKey || a.metaKey || a.altKey || !isItemOrContainer(a.target, b) || f.active()) && (a.preventDefault(), a.repeat || h((c = d.get(), null === (g = e.getFocused()) || c.includes(g) ? [...c] : [g])), true);
          },
          dispose: g.dispose
        };
      }(D, s);
      return D.deleteKey.current = a.key, P.remove.current = a.remove, () => {
        a.dispose(), D.deleteKey.current === a.key && (D.deleteKey.current = null), P.remove.current === a.remove && (P.remove.current = null);
      };
    }, [D, P, m]), useMountEffect(() => {}), <EditorContext.Provider value={P}>{t}</EditorContext.Provider>;
  };
// The rect spanning two points (min corner, absolute width/height). Also used by DrawLayer's box and SelectionBox.
export function rectBetweenPoints(a, b) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y)
  };
}
// Whether rect a fully contains rect b. Used by SelectionBox's contain mode.
export function rectContainsRect(a, b) {
  return b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height;
}
// Liang-Barsky test: whether the segment a-b crosses or lies inside rect c. Used by SelectionBox's intersect mode on edge hit segments.
export function segmentIntersectsRect(a, b, c) {
  let d = b.x - a.x,
    e = b.y - a.y,
    f = 0,
    g = 1;
  for (let [b, h] of [[-d, a.x - c.x], [d, c.x + c.width - a.x], [-e, a.y - c.y], [e, c.y + c.height - a.y]]) {
    if (0 === b) {
      if (h < 0) return false;
      continue;
    }
    let a = h / b;
    if (b < 0 ? f = Math.max(f, a) : g = Math.min(g, a), f > g) return false;
  }
  return true;
}
Editor.displayName = "Diagram.Editor";

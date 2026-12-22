// Ported from diagram-ui's docs-site bundle (module 48670). See README.md.
import { DEFAULT_Z_VALUES, EDGE_OWNER_ATTRIBUTES, EMPTY_RECT, KEYBOARD_MOVE_INTERACTION, VIEW_INTERACTIONS } from "./contexts"
import { boundsOfItems, portPointOf } from "./item-bounds"
import { DEFAULT_MESSAGES } from "./messages"
import { sameFocusState } from "./modifier-keys"
import { lerpEndKeepNormal, lerpEndWithNormal, lerpPathEnds, pathPointsOf, samePoint, translatePathPoints } from "./path-interpolation"
import { diffIds, uniqueIds } from "./selection-utils"
import { EDITOR_GATED_SHORTCUTS, NO_SHORTCUTS, SHORTCUT_KEYS, localiseModKey } from "./shortcuts"
import { createSlotStore } from "./slot-store"
import { rectCentre, topLeftmostId } from "./spatial-navigation"
import { resolveAnchor } from "../geometry/anchor"
import { boundsUnion, edgeGeometryFromSegments, pathEndpointsOf, pathHandlePointsOf, pointsSameDirection } from "../geometry/edge-geometry"
import { EMPTY_ID_SET, edgeEntriesEqual, multiMapAdd, multiMapDelete, nodeEntriesEqual, nodeGeometryEquals, portEntriesEqual, portPlacementEquals, recordEntryChange } from "../geometry/graph-diff-equality"
import { groupLiveBoundsStoreCreate, liveAbsoluteBoundsOf, liveOverridesStoreCreate } from "../geometry/live-geometry"
import { absoluteContentOriginOf, insetsOriginOf, unionBoundsWithPadding } from "../geometry/node-tree-geometry"
import { SpatialIndex } from "../geometry/spatial-index"
import { lineOrientation, lineSegmentsOf, pathWithoutHop, plainValueEqual } from "../motion/edge-compare"
import { ZERO_INSETS, applyInsets, clampNumber, diagramToScreenPoint, inflateRect, insetsEqual, pickZoomLevel, pointMidpoint, rectCenter, rectsEqual, rectsIntersect, screenToDiagramPoint, unsignZero, viewportCenteredOn, viewportsEqual, whichEdgeEnds, zoomViewportAround } from "../motion/geometry"
import { closestPointOnPath, flattenSegments, pointDistance, pointSub, polylineLength, samplePathPoints, segmentsBounds } from "../motion/path-geometry"
import { defaultAnimationEnv, runTransition } from "../motion/transitions"
import { selfLoopRoute } from "../paths/edge-ends"
import { resolveEdgeEnds, routeEdge } from "../paths/edge-route"
import { simplifyRoute } from "../paths/orthogonal-route"
import { clonePoint, freeEndGeometry, normalizePathConfig } from "../paths/path-config"
import { edgeEndProps, interpolatePoints, isFinitePoint, isPointEnd, orientationMismatchCost, runCustomRoute, segmentEndPoint, segmentsToPathData, warnInvalidPath } from "../paths/path-data"
import { resolveEdgeEndPoints, routeSmoothStep } from "../paths/smooth-step-route"
import { numberOrDefault } from "../util/number-guards"

// Builds the whole diagram engine for one Root: store (registerNode/Edge/Port, flush, snapshot, getContentBounds), viewport store (pan/zoom/pinch/fit/panBounds/zoomLevels/transitions), motion, groups, edge geometry store (drafts, hops, spread, morph/interpolate transitions), culler (chunked mounting by distance with a frame budget), layers (z values), selection store, interaction flags, focus store, edge-end state, shortcuts list, the `api` returned by useDiagram(), item registry and announcer slots
export function createEngine(a = [], b = "diagram-summary") {
  let c,
    d,
    e,
    g,
    h,
    i,
    j,
    k,
    l,
    m,
    n,
    o,
    p,
    q,
    r,
    s = function (a = {}) {
      let b = a.dev ?? false,
        c = a.warn ?? warnInvalidPath,
        d = new Map(),
        e = new Map(),
        f = new Map(),
        g = new Map(),
        h = new Map(),
        i = new Map(),
        j = new Map(),
        k = new Map(),
        l = new Map(),
        m = new Map(),
        n = new Map(),
        o = new Map(),
        p = new SpatialIndex(a.spatialIndex),
        q = new Set(),
        r = new Set(),
        s = new Set(),
        t = new Set(),
        u = [],
        v = false,
        w = {
          version: -1,
          rect: null
        },
        x = 0;
      function y(b) {
        u.push(b);
        let {
          schedule: c
        } = a;
        !v && c && (v = true, c(() => {
          v = false, B();
        }));
      }
      let z = 1;
      function A(a, b, c) {
        let d = {
          token: z++,
          kind: a,
          id: b,
          dead: false,
          detached: false
        };
        return y({
          type: "register",
          owner: d,
          input: c
        }), {
          update(a) {
            d.dead || y({
              type: "update",
              owner: d,
              input: a
            });
          },
          unregister() {
            d.dead || (d.dead = true, y({
              type: "unregister",
              owner: d
            }));
          },
          detach() {
            d.dead || (d.dead = true, y({
              type: "detach",
              owner: d
            }));
          }
        };
      }
      function B() {
        if (0 === u.length) return null;
        let a = u;
        u = [];
        let b = new Map(),
          v = new Map(),
          w = new Map(),
          y = new Set(),
          z = (a, c) => {
            "node" === a ? b.has(c) || b.set(c, e.get(c)) : "port" === a ? w.has(c) || w.set(c, g.get(c)) : v.has(c) || v.set(c, f.get(c));
          },
          A = (a, b) => {
            if (z(a, b), "node" === a) e.delete(b);else if ("port" === a) {
              let a = g.get(b);
              a && multiMapDelete(h, a.node, b), g.delete(b);
            } else i.delete(b), y.add(b);
          },
          B = (a, b, c) => {
            if (z(a, b), "node" === a) e.set(b, function (a, b) {
              let c = {
                id: a,
                x: b.x,
                y: b.y,
                shape: b.shape,
                label: b.label
              };
              undefined !== b.width && (c.width = b.width), undefined !== b.height && (c.height = b.height), undefined !== b.parentId && (c.parentId = b.parentId);
              let d = b.insets;
              if (d && !insetsEqual(d, ZERO_INSETS) && (c.insets = d), b.group) {
                c.group = true;
                let a = b.padding;
                a && !insetsEqual(a, ZERO_INSETS) && (c.padding = a);
              }
              return c;
            }(b, c));else if ("port" === a) {
              var d;
              let a = g.get(b),
                e = {
                  id: b,
                  node: (d = c).node,
                  anchor: resolveAnchor(d.anchor),
                  label: d.label
                };
              a && a.node !== e.node && multiMapDelete(h, a.node, b), multiMapAdd(h, e.node, b), g.set(b, e);
            } else i.set(b, c), y.add(b);
          },
          C = a => {
            for (let b of [...(h.get(a) ?? [])]) {
              let a = d.get(b);
              a?.kind === "port" && a.detached && (d.delete(b), A("port", b));
            }
          },
          G = new Set();
        for (let b of a) "unregister" === b.type && G.add(b.owner.token);
        let H = new Set();
        for (let b of a) {
          if ("sweep" === b.type) {
            C(b.node);
            continue;
          }
          let {
              id: a,
              kind: c,
              token: e
            } = b.owner,
            f = d.get(a);
          "register" === b.type ? (f && f.token !== e && (G.has(f.token) || f.detached || H.add(a), f.kind !== c && A(f.kind, a)), d.set(a, b.owner), B(c, a, b.input)) : f?.token !== e || ("update" === b.type ? B(c, a, b.input) : "detach" === b.type ? b.owner.detached = true : (d.delete(a), A(c, a), "node" === c && C(a)));
        }
        for (let [a, b] of w) {
          let c = g.get(a);
          if (!(b === c || b && c && portPlacementEquals(b, c))) for (let b of j.get(a) ?? []) y.add(b);
        }
        for (let a of y) {
          z("edge", a);
          let b = i.get(a),
            c = k.get(a);
          if (c) for (let b of c) multiMapDelete(j, b, a);
          if (!b) {
            f.delete(a), k.delete(a);
            continue;
          }
          let d = [b.from, b.to].filter(a => !isPointEnd(a));
          for (let b of (k.set(a, d), d)) multiMapAdd(j, b, a);
          f.set(a, function (a, b, c) {
            let d = isPointEnd(b.from) ? {
                x: b.from.x,
                y: b.from.y
              } : undefined,
              e = isPointEnd(b.to) ? {
                x: b.to.x,
                y: b.to.y
              } : undefined,
              f = isPointEnd(b.from) ? undefined : c.get(b.from),
              g = isPointEnd(b.to) ? undefined : c.get(b.to),
              h = (a, b) => {},
              i = (a, b) => {
                if (undefined === b || Number.isFinite(b)) return b;
                h(a, b);
              },
              j = normalizePathConfig(b.path, h),
              k = (a, b) => isPointEnd(a) ? null : b ? b.node : a,
              l = (a, b, c) => {
                if (!a) {
                  var d;
                  return b ? b.anchor : (d = c) ? resolveAnchor(d) : undefined;
                }
              },
              m = {
                id: a,
                from: k(b.from, f),
                to: k(b.to, g),
                path: {
                  ...j,
                  ...edgeEndProps("from", l(d, f, b.fromAnchor), i("fromGap", b.fromGap), d),
                  ...edgeEndProps("to", l(e, g, b.toAnchor), i("toGap", b.toGap), e)
                }
              };
            return f && (m.fromPort = f.id), g && (m.toPort = g.id), undefined !== b.label && (m.label = b.label), m;
          }(a, b, g));
        }
        let J = {
          nodes: {
            added: [],
            updated: [],
            removed: []
          },
          edges: {
            added: [],
            updated: [],
            removed: []
          },
          ports: {
            added: [],
            updated: [],
            removed: []
          },
          geometryChanged: [],
          affectedEdges: []
        };
        for (let [a, b] of w) {
          let c = g.get(a);
          recordEntryChange(J.ports, a, b, c, portEntriesEqual) && c && r.add(a);
        }
        let K = new Set(),
          L = new Set();
        for (let [a, c] of b) {
          let b = e.get(a);
          if (recordEntryChange(J.nodes, a, c, b, nodeEntriesEqual)) {
            if (c?.parentId !== b?.parentId && (c?.parentId !== undefined && multiMapDelete(m, c.parentId, a), b?.parentId !== undefined && multiMapAdd(m, b.parentId, a)), c && b && nodeGeometryEquals(c, b) || L.add(a), c && b && !plainValueEqual(c.shape, b.shape)) for (let b of D(a)) K.add(b);
            b && q.add(a);
          }
        }
        for (let [a, b] of v) {
          let c = f.get(a);
          recordEntryChange(J.edges, a, b, c, edgeEntriesEqual) && (b && (null !== b.from && multiMapDelete(l, b.from, a), null !== b.to && multiMapDelete(l, b.to, a)), c && (null !== c.from && multiMapAdd(l, c.from, a), null !== c.to && multiMapAdd(l, c.to, a), K.add(a)));
        }
        let M = new Set();
        for (let a of L) {
          let c = b.get(a)?.parentId;
          undefined !== c && M.add(c);
        }
        for (let a of function (a, b) {
          let c = new Set(),
            d = a => {
              if (!c.has(a)) for (let b of (c.add(a), m.get(a) ?? [])) d(b);
            };
          for (let b of a) d(b);
          let f = new Map(),
            g = (a, b = 0) => {
              let d;
              if (!c.has(a)) return n.get(a);
              if (f.has(a)) return f.get(a);
              let h = e.get(a);
              if (h && b < 1e3) if (undefined === h.parentId) d = {
                x: h.x,
                y: h.y
              };else {
                let a = g(h.parentId, b + 1),
                  c = insetsOriginOf(e.get(h.parentId));
                a && (d = {
                  x: a.x + c.x + h.x,
                  y: a.y + c.y + h.y
                });
              }
              return f.set(a, d), d;
            },
            h = new Map(),
            i = a => {
              for (let b = a, c = 0; undefined !== b && c < 1e3; c++) {
                let a = e.get(b);
                if (!a?.group) return;
                h.set(b, 0), b = a.parentId;
              }
            };
          for (let a of b) i(a);
          let j = new Set(),
            k = (a, b) => {
              let c = o.get(a);
              b ? (o.set(a, b), rectsEqual(b, c) || p.insert(a, b)) : (o.delete(a), p.remove(a)), !rectsEqual(c, b) && e.has(a) && j.add(a);
            };
          for (let a of c) {
            let b = g(a),
              c = e.get(a),
              d = n.get(a);
            b ? n.set(a, b) : n.delete(a), (d?.x !== b?.x || d?.y !== b?.y) && c && j.add(a), i(c?.group ? a : c?.parentId), c?.group || k(a, b && c?.width !== undefined && undefined !== c.height ? {
              x: b.x,
              y: b.y,
              width: c.width,
              height: c.height
            } : undefined);
          }
          if (h.size > 0) {
            let a = a => {
              let b = 0;
              for (let c = e.get(a)?.parentId; undefined !== c && b < 1e3; b++) c = e.get(c)?.parentId;
              return b;
            };
            for (let b of h.keys()) h.set(b, a(b));
            for (let [a] of [...h].sort((a, b) => b[1] - a[1])) {
              let b = e.get(a),
                c = [];
              for (let b of m.get(a) ?? []) {
                let a = o.get(b);
                a && c.push(a);
              }
              k(a, b && unionBoundsWithPadding(c, b.padding ?? ZERO_INSETS));
            }
          }
          return [...j];
        }(L, M)) for (let b of (J.geometryChanged.push(a), D(a))) K.add(b);
        for (let a of [...J.nodes.added, ...J.nodes.removed]) for (let b of D(a)) K.add(b);
        for (let a of K) f.has(a) && J.affectedEdges.push(a);
        let N = J.nodes.added.length + J.nodes.updated.length + J.nodes.removed.length + J.ports.added.length + J.ports.updated.length + J.ports.removed.length + J.edges.added.length + J.edges.updated.length + J.edges.removed.length > 0;
        if (N) {
          for (let a of (x++, t)) a.onFlush?.(J);
          for (let a of s) a(J);
        }
        if (H.size > 0) {
          let a = [...H].map(a => `Duplicate id '${a}': node, edge and port ids must be unique across the whole diagram. The last one registered wins.`).join("\n");
          c(`[diagram-ui] ${a}`);
        }
        return N ? J : null;
      }
      function C(a, b) {
        return null === a ? !!b && isFinitePoint(b) : e.has(a);
      }
      function D(a) {
        return l.get(a) ?? EMPTY_ID_SET;
      }
      return {
        registerNode: (a, b) => A("node", a, b),
        registerEdge: (a, b) => A("edge", a, b),
        registerPort: (a, b) => A("port", a, b),
        sweepPorts(a) {
          h.has(a) && y({
            type: "sweep",
            node: a
          });
        },
        flush: B,
        subscribe: a => (s.add(a), () => s.delete(a)),
        getVersion: () => x,
        getNode: a => e.get(a),
        getEdge: a => f.get(a),
        getPort: a => g.get(a),
        portsOf: a => h.get(a) ?? EMPTY_ID_SET,
        has: a => e.has(a) || f.has(a) || g.has(a),
        getAbsoluteBounds: a => o.get(a),
        getAbsolutePosition: a => n.get(a),
        getContentBounds() {
          if (w.version !== x) {
            let a = 1 / 0,
              b = 1 / 0,
              c = -1 / 0,
              d = -1 / 0;
            for (let e of o.values()) a = Math.min(a, e.x), b = Math.min(b, e.y), c = Math.max(c, e.x + e.width), d = Math.max(d, e.y + e.height);
            for (let e of function () {
              let a = [];
              for (let b of f.values()) {
                let {
                  fromPoint: c,
                  toPoint: d
                } = b.path;
                (c || d) && C(b.from, c) && C(b.to, d) && (c && a.push(c), d && a.push(d));
              }
              return a;
            }()) a = Math.min(a, e.x), b = Math.min(b, e.y), c = Math.max(c, e.x), d = Math.max(d, e.y);
            w.version = x, w.rect = a <= c ? {
              x: a,
              y: b,
              width: c - a,
              height: d - b
            } : null;
          }
          return w.rect;
        },
        edgesOf: D,
        childrenOf: a => m.get(a) ?? EMPTY_ID_SET,
        isEdgeResolved(a) {
          let b = f.get(a);
          return !!b && C(b.from, b.path.fromPoint) && C(b.to, b.path.toPoint);
        },
        queryNodes: a => p.query(a),
        itemIds: () => [...e.keys(), ...f.keys()],
        snapshot() {
          let a = {
            nodes: {},
            edges: {}
          };
          for (let b of e.values()) a.nodes[b.id] = function (a) {
            let b = a.group ? function (a) {
              let {
                  group: b,
                  padding: c,
                  ...d
                } = a,
                e = o.get(a.id),
                f = n.get(a.id);
              return e && f ? {
                ...d,
                x: e.x - f.x,
                y: e.y - f.y,
                width: e.width,
                height: e.height
              } : d;
            }(a) : a;
            "custom" === a.shape.kind && (b = {
              ...b,
              shape: {
                kind: "custom"
              }
            });
            let c = h.get(b.id);
            return c ? {
              ...b,
              ports: [...c].flatMap(a => {
                let b = g.get(a);
                return b ? [{
                  id: a,
                  label: b.label,
                  anchor: {
                    ...b.anchor
                  }
                }] : [];
              })
            } : b;
          }(b);
          for (let b of f.values()) {
            let {
              route: c,
              fromAnchor: d,
              toAnchor: e,
              fromPoint: f,
              toPoint: g,
              fromGap: h,
              toGap: i,
              ...j
            } = b.path;
            a.edges[b.id] = {
              ...b,
              from: b.from ?? {
                ...f
              },
              to: b.to ?? {
                ...g
              },
              ...(d && undefined === b.fromPort ? {
                fromAnchor: d
              } : {}),
              ...(e && undefined === b.toPort ? {
                toAnchor: e
              } : {}),
              ...(undefined !== h ? {
                fromGap: h
              } : {}),
              ...(undefined !== i ? {
                toGap: i
              } : {}),
              path: j
            };
          }
          return a;
        },
        addExtension: a => (t.add(a), () => t.delete(a))
      };
    }({
      schedule: queueMicrotask
    }),
    t = function (a, b = defaultAnimationEnv) {
      let c = {
          ...a
        },
        d = c,
        e = null,
        g = {
          minZoom: 0.2,
          maxZoom: 2,
          zoomLevels: null,
          panBounds: null,
          cssTiming: null
        },
        h = null,
        i = null,
        j = null,
        k = null,
        l = ZERO_INSETS,
        m = new Set(),
        n = new Set(),
        o = new Set(),
        p = new Set(),
        q = new Set(),
        r = a => clampNumber(a, g.minZoom, Math.max(g.minZoom, g.maxZoom));
      function s(a) {
        let b = a.zoom === r(a.zoom) ? a : {
          ...a,
          zoom: r(a.zoom)
        };
        return e ? function (a, b, c) {
          if (!c) return a;
          let d = (b, c, d, e) => {
            let f = d * a.zoom,
              g = (d + e) * a.zoom,
              h = c - g,
              i = -f;
            return unsignZero(g - f >= c ? Math.min(i, Math.max(h, b)) : Math.min(h, Math.max(i, b)));
          };
          return {
            x: d(a.x, b.width, c.x, c.width),
            y: d(a.y, b.height, c.y, c.height),
            zoom: a.zoom
          };
        }(b, e, g.panBounds?.() ?? null) : b;
      }
      function t(a) {
        let b = pickZoomLevel(c.zoom, g.zoomLevels, a);
        if (b !== k) for (let a of (k = b, o)) a(k);
      }
      function u(a) {
        if (!viewportsEqual(a, c)) {
          for (let b of (c = a, m)) b(c);
          t(k);
        }
      }
      function v(a, b) {
        if (!viewportsEqual(d, c)) for (let e of (d = c, n)) e(c, {
          reason: a,
          external: b
        });
      }
      let w = () => e ? applyInsets(e, l) : null,
        x = () => {
          let a = w();
          return a ? rectCenter(a) : {
            x: 0,
            y: 0
          };
        };
      function y() {
        let a = h;
        h = null, a?.handle.stop();
      }
      function z(a, d, f, i = false) {
        let j = s(a);
        if (h && viewportsEqual(h.target, j)) return;
        y();
        let k = c,
          l = {
            target: j
          },
          m = () => {
            h = null, u(l.target), v(d, i);
          },
          n = f && e && !viewportsEqual(k, j) ? runTransition(f, 0, 1, a => u(function (a, b, c) {
            if (0 === c) return a;
            if (1 === c) return b;
            let d = b.zoom / a.zoom,
              e = a.zoom * d ** c,
              f = 1e-9 > Math.abs(d - 1) ? c : (d ** c - 1) / (d - 1);
            return {
              x: a.x + (b.x - a.x) * f,
              y: a.y + (b.y - a.y) * f,
              zoom: e
            };
          }(k, l.target, a)), m, b, g.cssTiming ?? undefined) : null;
        n ? (l.handle = n, h = l) : m();
      }
      let B = {
        get: () => c,
        getSettled: () => d,
        getTarget: () => h?.target ?? c,
        init(a) {
          d = c = {
            ...a
          }, k = pickZoomLevel(c.zoom, g.zoomLevels, null);
        },
        getSize: () => e,
        getLevel: () => k,
        getZoomLimits: () => ({
          minZoom: g.minZoom,
          maxZoom: g.maxZoom
        }),
        getVisibleBounds: () => {
          var a, b;
          return e ? (a = c, b = e, {
            x: unsignZero(-a.x / a.zoom),
            y: unsignZero(-a.y / a.zoom),
            width: b.width / a.zoom,
            height: b.height / a.zoom
          }) : null;
        },
        getOpenArea: w,
        getOpenBounds() {
          let a = w();
          if (!a) return null;
          let b = screenToDiagramPoint(c, a);
          return {
            x: unsignZero(b.x),
            y: unsignZero(b.y),
            width: a.width / c.zoom,
            height: a.height / c.zoom
          };
        },
        setSize(a) {
          e = a;
        },
        setInsets(a) {
          if (!insetsEqual(a, l)) for (let b of (l = a, q)) b();
        },
        setOptions(a) {
          let b,
            e = {
              ...a
            };
          undefined !== e.minZoom && (e.minZoom = numberOrDefault(e.minZoom, "positive", 0.2, "")), undefined !== e.maxZoom && (e.maxZoom = numberOrDefault(e.maxZoom, "positive", 2, ""));
          let k = "zoomLevels" in e && e.zoomLevels !== g.zoomLevels,
            l = undefined !== e.minZoom && e.minZoom !== g.minZoom || undefined !== e.maxZoom && e.maxZoom !== g.maxZoom;
          if (g = {
            ...g,
            ...e
          }, ("minZoom" in e || "maxZoom" in e || "panBounds" in e) && (h && (h.target = s(h.target)), b = c, u(s(j === c && i || c)), !h && c !== b && viewportsEqual(b, d) && v("api", false)), k && t(null), l) for (let a of p) a();
        },
        update(a) {
          y(), u(s(a));
        },
        moveTo(a, b = {}) {
          z(a, b.reason ?? "api", b.transition);
        },
        stop: y,
        settle(a) {
          v(a, false);
        },
        setExternal(a) {
          z(a, "api", null, true), i = a, j = c;
        },
        panBy(a, b) {
          y(), u(s({
            x: c.x + a,
            y: c.y + b,
            zoom: c.zoom
          }));
        },
        zoomBy(a, b) {
          y(), u(s(zoomViewportAround(c, r(c.zoom * a), b ?? x())));
        },
        pinch(a, b) {
          var d;
          let e, f, g, h, i, j;
          y(), u(s((d = c, e = Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y), f = Math.hypot(b[1].x - b[0].x, b[1].y - b[0].y), g = pointMidpoint(a[0], a[1]), h = pointMidpoint(b[0], b[1]), i = e > 0 ? d.zoom * f / e : d.zoom, {
            x: (j = zoomViewportAround(d, r ? r(i) : i, g)).x + (h.x - g.x),
            y: j.y + (h.y - g.y),
            zoom: j.zoom
          })));
        },
        zoomTo(a, b = {}) {
          let c = B.getTarget(),
            d = b.around ? diagramToScreenPoint(c, b.around) : x();
          z(zoomViewportAround(c, r(a), d), b.reason ?? "api", b.transition);
        },
        panTo(a, b = {}) {
          e && z(viewportCenteredOn(B.getTarget(), a, b.whole ? e : applyInsets(e, l)), b.reason ?? "api", b.transition);
        },
        fit(a, b = {}) {
          var c, d;
          let h, i;
          if (!e || !a) return;
          let j = numberOrDefault(b.padding, "finite", 40, ""),
            {
              minZoom: k,
              maxZoom: m
            } = g;
          z((c = applyInsets(e, l), d = {
            padding: j,
            minZoom: k,
            maxZoom: m
          }, h = Math.max(1, c.width - 2 * d.padding), i = Math.max(1, c.height - 2 * d.padding), viewportCenteredOn({
            x: 0,
            y: 0,
            zoom: clampNumber(Math.min(Math.min(a.width > 0 ? h / a.width : 1 / 0, a.height > 0 ? i / a.height : 1 / 0), 1), d.minZoom, Math.max(d.minZoom, d.maxZoom))
          }, {
            x: a.x + a.width / 2,
            y: a.y + a.height / 2
          }, c)), b.reason ?? "api", b.transition);
        },
        subscribe: a => (m.add(a), () => m.delete(a)),
        subscribeSettled: a => (n.add(a), () => n.delete(a)),
        subscribeLevel: a => (o.add(a), () => o.delete(a)),
        subscribeLimits: a => (p.add(a), () => p.delete(a)),
        subscribeInsets: a => (q.add(a), () => q.delete(a))
      };
      return B;
    }({
      x: 0,
      y: 0,
      zoom: 1
    }),
    u = liveOverridesStoreCreate(),
    v = groupLiveBoundsStoreCreate(s, u),
    w = function (a, b, c = {}) {
      let d = c.env ?? defaultAnimationEnv,
        e = new Map(),
        f = new Map(),
        g = new SpatialIndex(c.spatialIndex),
        h = new Map(),
        i = new Set(),
        j = new Map(),
        k = new Map(),
        l = new Map(),
        m = new Map(),
        n = new Map(),
        o = new Map(),
        p = new Map(),
        q = new Map(),
        r = new Map(),
        s = new Map(),
        t = new Set(),
        u = new Map();
      function v(a, b) {
        let c = s.get(a)?.ends;
        if (!c) return b;
        let {
          fromPort: d,
          toPort: e,
          ...f
        } = b;
        return {
          ...f,
          ...c
        };
      }
      function w(b) {
        let c = a.getAbsoluteBounds(b),
          d = a.getNode(b);
        return c && d ? {
          id: b,
          bounds: c,
          shape: d.shape
        } : undefined;
      }
      function x(c) {
        let d = a.getAbsoluteBounds(c),
          e = a.getNode(c);
        if (!d || !e) return;
        if (!b.active()) return {
          id: c,
          bounds: d,
          shape: e.shape
        };
        let f = liveAbsoluteBoundsOf(a, b, c);
        return f && {
          id: c,
          bounds: f,
          shape: e.shape
        };
      }
      function y(a, b, c) {
        return null !== a ? c(a) : b && Number.isFinite(b.x) && Number.isFinite(b.y) ? freeEndGeometry(b) : undefined;
      }
      function z(a) {
        return {
          from: undefined !== a.fromPort || null === a.from,
          to: undefined !== a.toPort || null === a.to
        };
      }
      function B(a, b, c = s.get(a)?.path ?? b.path, d) {
        let e = y(b.from, c.fromPoint ?? b.path.fromPoint, x),
          g = y(b.to, c.toPoint ?? b.path.toPoint, x);
        if (!e || !g) return;
        let h = D(a, b, c, e, g),
          i = f.get(a),
          j = d ? undefined : I(a, b),
          k = z(b);
        if (d) {
          let a = resolveEdgeEndPoints(b.path, e, g, k, i),
            {
              ends: c,
              s: f
            } = d;
          k = {
            ...k,
            fromEnd: c.from && lerpEndKeepNormal(c.from, a.from, f),
            toEnd: c.to && lerpEndKeepNormal(c.to, a.to, f)
          };
        }
        let l = routeEdge(h, e, g, i ?? {}, j, k, false),
          m = i ? routeEdge(h, e, g, i, j, k) : l;
        return {
          from: l.from,
          to: l.to,
          visible: m.segments,
          hit: l.segments,
          inside: l.inside
        };
      }
      function D(c, d, e, f, g) {
        let h = a.getEdge(c),
          i = s.get(c)?.path;
        if (t.delete(c), !h || !pathPointsOf(e).length || !(i || b.active())) return e;
        let j = F(d.from, h.from, h.path.fromPoint, i?.fromPoint, f),
          k = j && F(d.to, h.to, h.path.toPoint, i?.toPoint, g);
        if (!k || !(j.x || j.y) || !samePoint(j, k)) return e;
        t.add(c);
        let l = null === h.from ? undefined : a.getAbsoluteBounds(h.from);
        return l && m.has(c) && u.set(c, {
          by: j,
          at: {
            x: l.x,
            y: l.y
          }
        }), translatePathPoints(e, j);
      }
      function F(c, d, e, f, g) {
        if (c !== d) return;
        if (null === c) return e && pointSub(f ?? e, e);
        if (function (c) {
          for (let d = c, e = 0; undefined !== d; e++) {
            if (e > 64 || b.get(d)?.transition) return true;
            d = a.getNode(d)?.parentId;
          }
          let d = (c, e) => {
            if (!a.getNode(c)?.group || e > 64) return false;
            for (let f of a.childrenOf(c)) if (b.get(f)?.transition || d(f, e + 1)) return true;
            return false;
          };
          return d(c, 0);
        }(c)) return;
        let h = a.getAbsoluteBounds(c),
          i = g.bounds;
        return h && i.width === h.width && i.height === h.height ? pointSub(i, h) : undefined;
      }
      function G(a) {
        n.get(a)?.running?.stop(), n.delete(a);
      }
      function H(b, c = false) {
        let d = a.getEdge(b);
        if (!d) return null;
        let e = c ? w : x,
          g = c ? d : v(b, d),
          h = (c ? undefined : s.get(b)?.path) ?? d.path,
          i = y(g.from, h.fromPoint ?? d.path.fromPoint, e),
          j = y(g.to, h.toPoint ?? d.path.toPoint, e);
        if (!i || !j) return null;
        let k = z(g);
        return function (a, b, c, d, e = {}, f = {}) {
          let g,
            h = function (a, b, c, d, e = {}, f = {}) {
              if ("smoothStep" !== a.type && "polyline" !== a.type) return null;
              let {
                  a: g,
                  b: h,
                  via: i,
                  cross: j
                } = resolveEdgeEnds(a, b, c, d, e, f),
                k = selfLoopRoute(a, g, h, i);
              if (k) return k.points.map(clonePoint);
              if ("polyline" === a.type) return [g.end.point, ...i.map(clonePoint), h.end.point];
              let l = {
                start: f.start ?? 0,
                end: f.end ?? 0
              };
              return routeSmoothStep(a, g, h, i, a.fromGap ?? 0, a.toGap ?? 0, l, j).points;
            }(a, b, c, d, e, f);
          if (h) return h;
          if ("custom" === a.type) {
            let {
              a: h,
              b: i
            } = resolveEdgeEnds(a, b, c, d, e, f);
            g = runCustomRoute(a, h, i);
          } else g = routeEdge(a, b, c, f, d, e, false).segments;
          let i = [];
          for (let a of g) {
            let b = segmentEndPoint(a),
              c = i[i.length - 1];
            (!c || pointDistance(c, b) > 1e-6) && i.push(b);
          }
          return i;
        }(c ? h : D(b, g, h, i, j), i, j, I(b, g), k, f.get(b));
      }
      function I(a, b) {
        if (null === b.from || null === b.to) return;
        let c = j.get(a),
          d = s.get(a);
        if (d?.ends && J({
          ...b,
          path: d.path
        }) !== c) return;
        let e = undefined === c ? undefined : k.get(c);
        if (!e || e.length < 2) return;
        let f = (e.length - 1) / 2,
          g = e.indexOf(a) - f;
        return {
          index: (b.from ?? "") < (b.to ?? "") ? g : -g,
          half: f
        };
      }
      function J(a) {
        let b = a?.path;
        if (!a || !b || "polyline" === b.type || "custom" === b.type || null === a.from || null === a.to || "smoothStep" === b.type && b.points?.length || !(undefined !== b.spread && b.spread > 0) || b.fromAnchor || b.toAnchor || a.from === a.to) return;
        let [c, d] = a.from < a.to ? [a.from, a.to] : [a.to, a.from];
        return JSON.stringify([c, d]);
      }
      function K(a, b) {
        for (let c of q.get(a) ?? []) {
          if (b?.has(c)) continue;
          let d = r.get(c);
          d?.delete(a), d?.size === 0 && r.delete(c);
        }
        if (!b || 0 === b.size) return void q.delete(a);
        for (let c of b) {
          let b = r.get(c);
          b || (b = new Set(), r.set(c, b)), b.add(a);
        }
        q.set(a, b);
      }
      function L(b) {
        let c = new Set(),
          d = new Set();
        for (let e of b) {
          c.add(e);
          let b = function (b) {
              let c = a.getEdge(b);
              if (!c) return;
              if (s.has(b)) {
                let a = B(b, v(b, c));
                return a && edgeGeometryFromSegments(a);
              }
              let d = n.get(b);
              if (d?.source.kind === "interpolate") {
                let {
                    source: a,
                    s: e
                  } = d,
                  f = function (a, b, c) {
                    let d = function (a, b) {
                      let {
                        fromAnchor: c,
                        toAnchor: d,
                        fromPoint: e,
                        toPoint: f,
                        ...g
                      } = a;
                      return {
                        ...g,
                        ...(b.from ? {
                          fromAnchor: b.from
                        } : {}),
                        ...(b.to ? {
                          toAnchor: b.to
                        } : {}),
                        ...(b.fromPoint ? {
                          fromPoint: b.fromPoint
                        } : {}),
                        ...(b.toPoint ? {
                          toPoint: b.toPoint
                        } : {})
                      };
                    }(b, lerpPathEnds(a, pathEndpointsOf(b), c));
                    if (!a.points || "straight" === d.type || "bezier" === d.type) return d;
                    let e = interpolatePoints(a.points.from, a.points.to, c, "custom" !== b.type);
                    return {
                      ...d,
                      points: e
                    };
                  }(a, c.path, e),
                  g = B(b, c, f, a.glide ? {
                    ends: a.glide,
                    s: e
                  } : undefined);
                return g && edgeGeometryFromSegments(g);
              }
              let e = B(b, c);
              if (!e) return;
              if (!d) return edgeGeometryFromSegments(e);
              let {
                  record: f,
                  shown: g
                } = d.source,
                h = (f && B(b, f)) ?? g,
                i = d.s;
              return edgeGeometryFromSegments({
                from: lerpEndWithNormal(h.from, e.from, i),
                to: lerpEndWithNormal(h.to, e.to, i),
                visible: function (a, b, c) {
                  if (0 === c) return a.map(a => ({
                    ...a
                  }));
                  if (1 === c) return b.map(a => ({
                    ...a
                  }));
                  let d = Math.min(96, Math.max(8, Math.ceil(Math.max(polylineLength(flattenSegments(a)), polylineLength(flattenSegments(b))) / 6))),
                    e = samplePathPoints(b, d),
                    f = function (a, b) {
                      let c = a[0],
                        d = a[a.length - 1],
                        e = b[0],
                        f = b[b.length - 1];
                      if (!c || !d || !e || !f) return a;
                      let g = pointDistance(c, e) + pointDistance(d, f);
                      return pointDistance(c, f) + pointDistance(d, e) < g ? [...a].reverse() : a;
                    }(samplePathPoints(a, d), e);
                  return 0 === f.length || 0 === e.length ? b.map(a => ({
                    ...a
                  })) : e.map((a, b) => {
                    let d = f[b];
                    return {
                      type: 0 === b ? "M" : "L",
                      x: d.x + (a.x - d.x) * c,
                      y: d.y + (a.y - d.y) * c
                    };
                  });
                }(h.visible, e.visible, i),
                hit: e.hit,
                inside: undefined
              });
            }(e),
            f = b ? function (b) {
              let c = a.getEdge(b);
              return c && n.get(b)?.source.kind !== "morph" ? function (a) {
                if ("bezier" === a.type) return null;
                let b = a.hop;
                if (!b) return null;
                let c = true === b ? "arc" : b.style ?? "arc",
                  d = true === b ? 6 : b.size ?? 6;
                return d > 0 ? {
                  style: c,
                  size: d
                } : null;
              }(c.path) : null;
            }(e) : null;
          f ? p.set(e, f) : (p.delete(e), K(e, null)), b ? (o.set(e, b), (p.size > 0 || q.size > 0) && (g.insert(e, b.bounds), d.add(e))) : (o.delete(e), g.remove(e));
        }
        if (p.size > 0 || q.size > 0) for (let a of [...c]) {
          for (let b of r.get(a) ?? []) c.add(b);
          let b = o.get(a);
          if (b) for (let a of g.query(b.bounds)) p.has(a) && c.add(a);
        }
        let f = [];
        for (let a of c) {
          let b = e.get(a),
            c = o.get(a),
            i = p.get(a),
            j = c && i ? function (a, b, c) {
              let d = [],
                e = new Set();
              for (let c of g.query(b.bounds)) {
                let g = c === a ? undefined : o.get(c);
                if (!g) continue;
                let i = p.has(c);
                for (let j of function (a, b) {
                  let c = [],
                    d = lineSegmentsOf(b);
                  if (0 === d.length) return c;
                  for (let b of lineSegmentsOf(a)) {
                    let a = {
                        x: b.b.x - b.a.x,
                        y: b.b.y - b.a.y
                      },
                      e = Math.hypot(a.x, a.y);
                    if (!(e < 1e-6)) for (let f of d) {
                      let d = {
                          x: f.b.x - f.a.x,
                          y: f.b.y - f.a.y
                        },
                        g = a.x * d.y - a.y * d.x;
                      if (1e-6 > Math.abs(g)) continue;
                      let h = {
                          x: f.a.x - b.a.x,
                          y: f.a.y - b.a.y
                        },
                        i = (h.x * d.y - h.y * d.x) / g,
                        j = (h.x * a.y - h.y * a.x) / g;
                      i <= 1e-6 || i >= 1 - 1e-6 || j <= 1e-6 || j >= 1 - 1e-6 || c.push({
                        index: b.index,
                        at: i * e,
                        dir: lineOrientation(b),
                        otherDir: lineOrientation(f)
                      });
                    }
                  }
                  return c;
                }(b.segments, g.segments)) {
                  var f, h;
                  e.add(c), f = j.dir, h = j.otherDir, (!i || "horizontal" === f && "vertical" === h || ("vertical" !== f || "horizontal" !== h) && a > c) && d.push(j);
                }
              }
              K(a, e);
              let i = function (a, b, {
                style: c,
                size: d
              }) {
                if (0 === b.length) return a;
                let e = new Map();
                for (let a of b) {
                  let b = e.get(a.index);
                  b ? b.push(a.at) : e.set(a.index, [a.at]);
                }
                let f = [],
                  g = null;
                return a.forEach((a, b) => {
                  let h = e.get(b);
                  if ("L" !== a.type || !g || !h) {
                    f.push(a), g = {
                      x: a.x,
                      y: a.y
                    };
                    return;
                  }
                  let i = g,
                    j = a.x - i.x,
                    k = a.y - i.y,
                    l = Math.hypot(j, k),
                    m = {
                      x: j / l,
                      y: k / l
                    },
                    n = a => ({
                      x: i.x + m.x * a,
                      y: i.y + m.y * a
                    }),
                    o = h.filter(a => a >= d && a <= l - d).sort((a, b) => a - b),
                    p = [];
                  for (let a of o) {
                    let b = p[p.length - 1];
                    b && a - d < b[1] ? b[1] = a + d : p.push([a - d, a + d]);
                  }
                  let q = {
                      x: m.y,
                      y: -m.x
                    },
                    r = q.y < -1e-6 || 1e-6 >= Math.abs(q.y) && q.x < 0,
                    s = 180 * Math.atan2(m.y, m.x) / Math.PI,
                    t = 0;
                  for (let [a, b] of p) {
                    let e = n(a),
                      g = n(b);
                    a - t > 1e-6 && f.push({
                      type: "L",
                      x: e.x,
                      y: e.y
                    }), "gap" === c ? f.push({
                      type: "M",
                      x: g.x,
                      y: g.y
                    }) : f.push({
                      type: "A",
                      rx: (b - a) / 2,
                      ry: d,
                      rotation: s,
                      largeArc: false,
                      sweep: r,
                      x: g.x,
                      y: g.y
                    }), t = b;
                  }
                  f.push(a), g = {
                    x: a.x,
                    y: a.y
                  };
                }), f;
              }(b.segments, d, c);
              if (i === b.segments) return b;
              let j = segmentsBounds(i);
              return {
                ...b,
                d: segmentsToPathData(i),
                bounds: j ? boundsUnion(b.bounds, j) : b.bounds
              };
            }(a, c, i) : c;
          if (j && (d.has(a) || !b || !rectsEqual(b.bounds, j.bounds)) && g.insert(a, j.bounds), !b && !j || b && j && b.d === j.d && b.hitD === j.hitD) continue;
          j ? e.set(a, j) : e.delete(a), f.push(a);
          let k = h.get(a);
          if (k) for (let a of k) a(j);
        }
        if (f.length > 0) for (let a of i) a(f);
      }
      let M = a.subscribe(b => {
          let c = [...b.affectedEdges, ...b.edges.removed];
          for (let b of c) !function (b) {
            let c,
              g,
              h = a.getEdge(b),
              i = l.get(b);
            if (!h) {
              l.delete(b), s.delete(b), t.delete(b), u.delete(b), G(b);
              return;
            }
            l.set(b, h);
            let j = s.get(b);
            if (j) {
              j.held && i !== h && s.delete(b);
              return;
            }
            if (!i || i === h) return;
            let k = (c = u.get(b), u.delete(b), g = c && null !== i.from && a.getAbsoluteBounds(i.from), c && g && samePoint(pointSub(g, c.at), c.by) ? {
              ...i,
              path: translatePathPoints(i.path, c.by)
            } : i);
            k.from === h.from && k.to === h.to && plainValueEqual(pathWithoutHop(k.path), pathWithoutHop(h.path)) || function (a, b, c) {
              let g = m.get(a),
                h = e.get(a),
                i = n.get(a);
              if (G(a), !g || !h) return;
              let j = c.path.type,
                k = "polyline" === j || "smoothStep" === j ? H(a, true) : null,
                l = k?.[0],
                o = k?.[k.length - 1],
                p = l && o && "polyline" === j ? {
                  from: [h.from.point, h.to.point],
                  to: [l, o]
                } : undefined,
                q = function (a, b, c, d, e) {
                  let g = d?.source.kind === "interpolate" ? d.source.glide : null,
                    h = b.from !== c.from || !!g?.from,
                    i = b.to !== c.to || !!g?.to;
                  if (!h && !i) return null;
                  let j = c.path.type;
                  if ("smoothStep" !== j && "polyline" !== j) return false;
                  let k = a => null !== a.from && a.from === a.to;
                  if (k(b) || k(c) || I(a, b) || undefined !== J(c)) return false;
                  if ("smoothStep" === j) {
                    let b = y(c.from, c.path.fromPoint, w),
                      d = y(c.to, c.path.toPoint, w);
                    if (!b || !d) return false;
                    let g = resolveEdgeEndPoints(c.path, b, d, z(c), f.get(a));
                    if (h && !pointsSameDirection(e.from.normal, g.from.normal) || i && !pointsSameDirection(e.to.normal, g.to.normal)) return false;
                  }
                  return {
                    from: h ? e.from : undefined,
                    to: i ? e.to : undefined
                  };
                }(a, b, c, i, h),
                r = "smoothStep" === j ? {
                  shown: pathHandlePointsOf(function (a) {
                    let b = [];
                    for (let c of a) {
                      if ("C" === c.type || "A" === c.type) return null;
                      "Q" === c.type && b.push({
                        x: c.x1,
                        y: c.y1
                      }), b.push({
                        x: c.x,
                        y: c.y
                      });
                    }
                    return simplifyRoute(b);
                  }(h.hitSegments)),
                  next: undefined === J(c) ? pathHandlePointsOf(k) : null
                } : null,
                s = false === q ? null : function (a, b, c, {
                  ends: d,
                  glide: e,
                  corners: f
                }) {
                  var g, h, i, j;
                  if (!e && (a.from !== b.from || a.to !== b.to) || !function (a, b, c) {
                    if (a.type !== b.type) return false;
                    let {
                        fromAnchor: d,
                        toAnchor: e,
                        fromPoint: f,
                        toPoint: g,
                        hop: h,
                        points: i,
                        ...j
                      } = a,
                      {
                        fromAnchor: k,
                        toAnchor: l,
                        fromPoint: m,
                        toPoint: n,
                        hop: o,
                        points: p,
                        ...q
                      } = b,
                      r = !!c?.from || !d == !k && !f == !m,
                      s = !!c?.to || !e == !l && !g == !n;
                    return r && s && plainValueEqual(j, q);
                  }(a.path, b.path, e)) return null;
                  let k = c?.source;
                  if (k && "interpolate" !== k.kind) return null;
                  let l = pathEndpointsOf(a.path),
                    m = k ? lerpPathEnds(k, l, c?.s ?? 0) : l,
                    n = c ? function (a, b) {
                      let c = a.source;
                      return "interpolate" === c.kind && c.points ? interpolatePoints(c.points.from, c.points.to, a.s, "custom" !== b.type) : pathPointsOf(b);
                    }(c, a.path) : pathPointsOf(a.path),
                    o = pathPointsOf(b.path);
                  if (plainValueEqual(n, o)) return {
                    kind: "interpolate",
                    ...m,
                    points: null,
                    glide: e
                  };
                  f && 0 === n.length ? n = f.shown ?? [] : f && 0 === o.length && (o = f.next ?? []);
                  let p = (g = n, h = o, i = b.path, j = d, "straight" === i.type || "bezier" === i.type ? null : function (a, b, c, d) {
                    if (0 === a.length || 0 === b.length || "custom" === c && a.length !== b.length) return null;
                    let e = d ? [d.from[0], ...a, d.from[1]] : a,
                      f = d ? [d.to[0], ...b, d.to[1]] : b,
                      g = f.length >= e.length,
                      h = g ? f : e,
                      i = g ? e : f,
                      {
                        map: j,
                        turns: k
                      } = function (a, b) {
                        let c = a.length,
                          d = b.length,
                          e = Array.from({
                            length: c
                          }, () => Array(d).fill(1 / 0)),
                          f = Array.from({
                            length: c
                          }, () => Array(d).fill(-1));
                        e[0][0] = pointDistance(a[0], b[0]);
                        for (let g = 1; g < c; g++) {
                          let h = e[g - 1],
                            i = e[g],
                            j = f[g],
                            k = a[g - 1],
                            l = a[g];
                          for (let a = Math.max(0, d - (c - g)); a <= Math.min(g, d - 1); a++) {
                            let c = b[a],
                              d = pointDistance(l, c);
                            for (let e of [a, a - 1]) {
                              let f = e >= 0 ? h[e] : 1 / 0;
                              if (1 / 0 === f) continue;
                              let g = f + orientationMismatchCost(k, l, b[e], c) + d;
                              g < i[a] && (i[a] = g, j[a] = e);
                            }
                          }
                        }
                        let g = Array(c),
                          h = d - 1,
                          i = false;
                        for (let d = c - 1; d >= 0; d--) {
                          g[d] = h;
                          let c = f[d][h];
                          d > 0 && (orientationMismatchCost(a[d - 1], a[d], b[c], b[h]) >= 1e9 && (i = true), h = c);
                        }
                        return {
                          map: g,
                          turns: i
                        };
                      }(h, i);
                    if (k && "polyline" === c) return null;
                    let l = j.map(a => ({
                        ...i[a]
                      })),
                      m = h.map(a => ({
                        ...a
                      })),
                      n = g ? {
                        from: l,
                        to: m
                      } : {
                        from: m,
                        to: l
                      };
                    return d ? {
                      from: n.from.slice(1, -1),
                      to: n.to.slice(1, -1)
                    } : n;
                  }(g, h, i.type, j));
                  return p ? {
                    kind: "interpolate",
                    ...m,
                    points: p,
                    glide: e
                  } : null;
                }(b, c, i, {
                  ends: p,
                  glide: q,
                  corners: r
                });
              s || (s = {
                kind: "morph",
                record: i ? null : b,
                shown: {
                  from: h.from,
                  to: h.to,
                  visible: h.segments,
                  hit: h.hitSegments,
                  inside: h.inside
                }
              });
              let t = {
                source: s,
                s: 0,
                running: null
              };
              n.set(a, t);
              let u = runTransition(g.transition, 0, 1, b => {
                n.get(a) === t && (t.s = b, L([a]));
              }, () => {
                n.get(a) === t && (n.delete(a), L([a]));
              }, d, g.cssTiming);
              u ? t.running = u : n.get(a) === t && n.delete(a);
            }(b, k, h);
          }(b);
          L(new Set([...c, ...function (b) {
            let c = new Set();
            for (let d of b) {
              let b = j.get(d),
                e = J(a.getEdge(d));
              if (b !== e) {
                if (undefined !== b) {
                  let a = k.get(b)?.filter(a => a !== d) ?? [];
                  a.length > 0 ? k.set(b, a) : k.delete(b), j.delete(d), c.add(b);
                }
                if (undefined !== e) {
                  let a = k.get(e) ?? [];
                  a.push(d), a.sort(), k.set(e, a), j.set(d, e), c.add(e);
                }
              }
            }
            let d = [];
            for (let a of c) d.push(...(k.get(a) ?? []));
            return d;
          }(c)]));
        }),
        N = b.subscribeAll(b => L(function (b) {
          let c = new Set(),
            d = (b, e) => {
              if (!(e > 64)) {
                for (let d of a.edgesOf(b)) c.add(d);
                for (let c of a.childrenOf(b)) d(c, e + 1);
              }
            };
          d(b, 0);
          let e = a.getNode(b)?.parentId;
          for (let b = 0; undefined !== e && b <= 64; b++) {
            let b = a.getNode(e);
            if (!b?.group) break;
            for (let b of a.edgesOf(e)) c.add(b);
            e = b.parentId;
          }
          return c;
        }(b)));
      return {
        get: a => e.get(a),
        markerLengths: a => f.get(a) ?? {},
        setMarkerLengths(a, b) {
          let c = b?.start ?? 0,
            d = b?.end ?? 0,
            e = f.get(a);
          ((e?.start ?? 0) !== c || (e?.end ?? 0) !== d) && (0 === c && 0 === d ? f.delete(a) : f.set(a, {
            start: c,
            end: d
          }), L([a]));
        },
        subscribe(a, b) {
          let c = h.get(a);
          return c || (c = new Set(), h.set(a, c)), c.add(b), () => {
            c.delete(b), 0 === c.size && h.delete(a);
          };
        },
        subscribeChanges: a => (i.add(a), () => {
          i.delete(a);
        }),
        queryEdges: a => g.query(a),
        nodeGeometry: x,
        setDraft(a, b, c) {
          if (b) s.set(a, c ? {
            path: b,
            held: false,
            ends: c
          } : {
            path: b,
            held: false
          });else if (!s.delete(a)) return;
          L([a]);
        },
        draft: a => s.get(a)?.path ?? null,
        holdDraft(a) {
          let b = s.get(a);
          b && (b.held = true);
        },
        shown(b) {
          let c = a.getEdge(b),
            d = s.get(b);
          return c && d ? {
            ...v(b, c),
            path: d.path
          } : c;
        },
        points: H,
        carries: a => t.has(a),
        setTransition(a, b, c) {
          b ? m.set(a, {
            transition: b,
            cssTiming: c
          }) : m.delete(a);
        },
        dispose() {
          for (let a of (M(), N(), s.clear(), t.clear(), u.clear(), [...n.keys()])) G(a);
        }
      };
    }(s, u),
    x = function (a, b = 0.5, c, d = {}) {
      let e = undefined === d.frames ? defaultAnimationEnv.frames : d.frames,
        f = Math.max(1, d.chunk ?? 24),
        g = d.budget ?? 12,
        h = undefined === d.afterPaint ? function () {
          if ("function" != typeof MessageChannel) return null;
          let a = null,
            b = [];
          return c => {
            if (!a) {
              let c = new MessageChannel();
              c.port1.onmessage = () => {
                b.shift()?.(), b.length > 0 || a !== c || (c.port1.close(), a = null);
              }, a = c;
            }
            let d = a.port2;
            queueMicrotask(() => {
              b.push(c), d.postMessage(null);
            });
          };
        }() : d.afterPaint,
        i = f,
        j = false,
        k = new Set(),
        l = new Set(),
        m = [],
        n = 0,
        o = false,
        p = null,
        q = null,
        r = null,
        s = new Set(),
        t = new Map(),
        u = new Map(),
        v = new Map();
      function w(b) {
        if (0 === v.size) return false;
        for (let c of v.keys()) {
          let d = a.getPort(c)?.node ?? c;
          for (; undefined !== d;) {
            if (d === b) return true;
            d = a.getNode(d)?.parentId;
          }
        }
        return false;
      }
      function x(b) {
        return !(r && a.getAbsoluteBounds(b)) || s.has(b) || w(b);
      }
      let y = new Map(),
        z = new Map();
      function B(a) {
        let b = c?.get(a);
        return !!b && (!r || v.has(a) || rectsIntersect(b.bounds, r));
      }
      function C(a, b) {
        u.set(a, b);
        let c = t.get(a);
        if (c) for (let a of c) a();
      }
      function E(a, b) {
        z.set(a, b);
        let c = y.get(a);
        if (c) for (let a of c) a();
      }
      function F(a, b = true) {
        for (let b of a) {
          if (!y.has(b)) continue;
          let a = B(b);
          if (z.get(b) === a) {
            l.delete(b);
            continue;
          }
          !a || v.has(b) ? (l.delete(b), E(b, a)) : l.add(b);
        }
        o = false, b && H();
      }
      function G(a) {
        if (!a || !q) return 0;
        let b = a.x + a.width / 2 - (q.x + q.width / 2),
          c = a.y + a.height / 2 - (q.y + q.height / 2);
        return b * b + c * c;
      }
      function H() {
        let a = k.size + l.size;
        if (0 === a) {
          null !== p && e?.cancel(p), p = null;
          return;
        }
        !e || a <= f && null === p ? function () {
          let a = [...k],
            b = [...l];
          for (let b of (k.clear(), l.clear(), a)) C(b, true);
          for (let a of b) E(a, true);
        }() : null === p && (e.inFrame?.() ? J() : p = e.request(J));
      }
      let I = null;
      function J() {
        if (p = null, !e) return;
        let b = e.now();
        I && (I.end ??= b);
        let d = i,
          q = function (b) {
            o || function () {
              for (let b of (m = [], n = 0, k)) m.push({
                id: b,
                edge: false,
                d: G(a.getAbsoluteBounds(b))
              });
              for (let a of l) m.push({
                id: a,
                edge: true,
                d: G(c?.get(a)?.bounds)
              });
              m.sort((a, b) => a.d - b.d), o = true;
            }();
            let d = 0;
            for (; d < b && n < m.length;) {
              let a = m[n++];
              (a.edge ? l.delete(a.id) : k.delete(a.id)) && (a.edge ? E(a.id, true) : C(a.id, true), d++);
            }
            return d;
          }(d);
        if (k.size + l.size === 0 ? (m = [], n = 0, null !== p && e.cancel(p), p = null) : p ??= e.request(J), !h || 0 === q) return;
        let r = {
          start: b,
          end: null
        };
        I = r, h(() => {
          var a, c, h;
          I === r && (I = null), a = d, c = q === d, h = (r.end ?? e.now()) - b, j || !c && h <= g || (i = Math.max(f, Math.min(h > 0 ? Math.floor(a * g / h) : 2 * a, 2 * a)));
        });
      }
      function K(b = true) {
        if (r) {
          let b = new Set();
          for (let c of a.queryNodes(r)) {
            let d = c;
            for (; undefined !== d && !b.has(d);) b.add(d), d = a.getNode(d)?.parentId;
          }
          s = b;
        }
        for (let b of t.keys()) {
          let c = x(b);
          if (u.get(b) === c) {
            k.delete(b);
            continue;
          }
          !c || w(b) || !a.getAbsoluteBounds(b) ? (k.delete(b), C(b, c)) : k.add(b);
        }
        o = false, b && H();
      }
      function L() {
        K(false), F([...y.keys()], false), H();
      }
      let M = a.subscribe(a => {
          (a.geometryChanged.length > 0 || a.nodes.added.length > 0 || a.nodes.removed.length > 0) && K();
        }),
        N = c?.subscribeChanges(F);
      return {
        setVisibleArea(a) {
          if (!a || a.width <= 0 || a.height <= 0) {
            if (null === q) return;
            q = null, r = null, L();
            return;
          }
          if (q) {
            var c;
            let d = (c = inflateRect(q, q.width * b / 2, q.height * b / 2), a.x >= c.x && a.y >= c.y && a.x + a.width <= c.x + c.width && a.y + a.height <= c.y + c.height),
              e = a.width / q.width;
            if (d && e > 0.8 && e < 1.25) return;
          }
          q = a, r = inflateRect(a, a.width * b, a.height * b), L();
        },
        isVisible: a => u.get(a) ?? x(a),
        subscribe(a, b) {
          let c = t.get(a);
          return c || (c = new Set(), t.set(a, c), u.set(a, x(a))), c.add(b), () => {
            c.delete(b), 0 === c.size && (t.delete(a), u.delete(a), k.delete(a));
          };
        },
        isEdgeVisible: a => z.get(a) ?? B(a),
        subscribeEdge(a, b) {
          let c = y.get(a);
          return c || (c = new Set(), y.set(a, c), z.set(a, B(a))), c.add(b), () => {
            c.delete(b), 0 === c.size && (y.delete(a), z.delete(a), l.delete(a));
          };
        },
        pin(a) {
          v.set(a, (v.get(a) ?? 0) + 1), L();
          let b = false;
          return () => {
            if (b) return;
            b = true;
            let c = (v.get(a) ?? 1) - 1;
            c > 0 ? v.set(a, c) : v.delete(a), L();
          };
        },
        dispose() {
          j = true, M(), N?.(), null !== p && e?.cancel(p), p = null, k.clear(), l.clear(), m = [];
        }
      };
    }(s, 0.5, w),
    y = (c = new Map(), d = new Map(), e = new Map(), g = new Map(), h = new Set(), i = () => {
      for (let a of h) a();
    }, j = a => {
      let b = e.get(a);
      b ? g.set(a, [...new Set([0, ...b.keys()])].sort((a, b) => a - b)) : g.delete(a);
    }, {
      group: (a, b) => c.get(`${a}:${b}`) ?? null,
      labels: (a, b) => d.get(`${a}:${b}`) ?? null,
      setGroup(a, b, d) {
        let e = `${a}:${b}`;
        (c.get(e) ?? null) !== d && (d ? c.set(e, d) : c.delete(e), i());
      },
      setLabels(a, b, c) {
        let e = `${a}:${b}`;
        (d.get(e) ?? null) !== c && (c ? d.set(e, c) : d.delete(e), i());
      },
      retainZ(a, b) {
        let c = e.get(a);
        c || (c = new Map(), e.set(a, c)), c.set(b, (c.get(b) ?? 0) + 1), 1 === c.get(b) && 0 !== b && (j(a), i());
        let d = false;
        return () => {
          if (d) return;
          d = true;
          let f = (c.get(b) ?? 1) - 1;
          f > 0 ? c.set(b, f) : (c.delete(b), 0 === c.size && e.delete(a), 0 !== b && (j(a), i()));
        };
      },
      zValues: a => g.get(a) ?? DEFAULT_Z_VALUES,
      subscribe: a => (h.add(a), () => {
        h.delete(a);
      })
    }),
    z = function (a, b = {}) {
      let c = b.isPort ?? (() => false);
      function d(a) {}
      function e(a) {
        let b = [];
        for (let e of uniqueIds(a)) c(e) ? d(e) : b.push(e);
        return b;
      }
      b.dev, b.warn;
      let f = e(a),
        g = new Set(f),
        h = {
          controlled: false,
          mode: "multiple",
          onChange: undefined
        },
        i = new Map(),
        j = new Set(),
        k = null,
        l = new Map(),
        m = new Set(),
        n = new Map();
      function o(a) {
        let b = k ?? p;
        k = null, b(e(a));
      }
      function p(a, b, c = false) {
        let {
          added: d,
          removed: e
        } = diffIds(f, a);
        if (0 === d.length && 0 === e.length) return;
        for (let b of (f = a, g = new Set(a), e)) for (let a of i.get(b) ?? []) a(false);
        for (let a of d) for (let b of i.get(a) ?? []) b(true);
        let h = {
          ids: a,
          added: d,
          removed: e,
          reason: b
        };
        for (let a of (c && (h.navigation = true), j)) a(h);
      }
      function q(a, b, c = false) {
        let d = e(a),
          {
            added: g,
            removed: i
          } = diffIds(f, d);
        (0 !== g.length || 0 !== i.length) && (k = a => a.length === d.length && a.every(a => d.includes(a)) ? p(a, b, c) : p(a), h.controlled || o(d), h.onChange?.({
          ids: d,
          added: g,
          removed: i,
          reason: b
        }));
      }
      return {
        get: () => f,
        isSelected: a => g.has(a),
        getMode: () => h.mode,
        setOptions(a) {
          h = a;
        },
        setValue: o,
        request: q,
        removeItems(a) {
          let b = new Set(a);
          f.some(a => b.has(a)) && q(f.filter(a => !b.has(a)), "unmount");
        },
        setSelectable(a, b) {
          if (b) return () => {};
          l.set(a, (l.get(a) ?? 0) + 1);
          let c = false;
          return () => {
            if (c) return;
            c = true;
            let b = (l.get(a) ?? 1) - 1;
            b > 0 ? l.set(a, b) : l.delete(a);
          };
        },
        isSelectable: a => !l.has(a),
        subscribe(a, b) {
          let c = i.get(a);
          return c || (c = new Set(), i.set(a, c)), c.add(b), () => {
            c.delete(b), 0 === c.size && i.delete(a);
          };
        },
        subscribeAll: a => (j.add(a), () => {
          j.delete(a);
        }),
        setPreview(a) {
          let b = new Set(a),
            c = m;
          for (let a of (m = b, c)) if (!b.has(a)) for (let b of n.get(a) ?? []) b(false);
          for (let a of b) if (!c.has(a)) for (let b of n.get(a) ?? []) b(true);
        },
        isPreviewed: a => m.has(a),
        dropPorts(a) {
          let b = a.filter(a => g.has(a));
          if (0 === b.length) return;
          for (let a of b) d(a);
          let c = new Set(b);
          p(f.filter(a => !c.has(a)), "unmount");
        },
        subscribePreview(a, b) {
          let c = n.get(a);
          return c || (c = new Set(), n.set(a, c)), c.add(b), () => {
            c.delete(b), 0 === c.size && n.delete(a);
          };
        }
      };
    }(a, {
      isPort: a => undefined !== s.getPort(a)
    });
  s.subscribe(a => {
    let b = [...a.nodes.removed, ...a.edges.removed];
    b.length > 0 && z.removeItems(b), a.ports.added.length > 0 && z.dropPorts(a.ports.added);
  });
  let B = createSlotStore(),
    H = createSlotStore(),
    S = createSlotStore(),
    X = createSlotStore(),
    _ = (k = new Set(), l = new Set(), m = a => {
      for (let b of k) if (!VIEW_INTERACTIONS.has(b) && b !== a) return true;
      return false;
    }, {
      active: () => k.size > 0,
      editing: () => m(),
      hidesToolbar: () => m(KEYBOARD_MOVE_INTERACTION),
      has: a => k.has(a),
      set(a, b) {
        if (k.has(a) !== b) for (let c of (b ? k.add(a) : k.delete(a), l)) c();
      },
      subscribe: a => (l.add(a), () => {
        l.delete(a);
      })
    }),
    aa = new Set(),
    ab = new Map(),
    ac = new Set(),
    ae = {
      current: null
    },
    af = a => !!a && (!!ae.current?.contains(a) || [...aa].some(b => b.contains(a))),
    ah = function (a, b) {
      let c = null,
        d = null,
        e = null,
        f = null,
        g = null,
        h = false,
        i = new Map(),
        j = new Set(),
        k = new Set(),
        l = null,
        m = b => a.has(b),
        n = a => ({
          tabStop: null !== a && a === f && !h,
          focused: null !== a && a === c
        });
      function o() {
        if (null === c) {
          l = null;
          return;
        }
        let b = [],
          d = null,
          e = a.getEdge(c),
          f = a.getPort(c);
        if (f) {
          b.push(f.node);
          let c = a.getAbsoluteBounds(f.node);
          d = c ? rectCentre(c) : null;
        } else if (e) {
          let f = p(c),
            g = undefined === f ? undefined : a.getPort(f)?.node ?? f;
          undefined !== g && b.push(g);
          let h = e.from === g ? e.to : e.from;
          null !== h && b.push(h);
          let i = undefined === g ? undefined : a.getAbsoluteBounds(g);
          d = i ? rectCentre(i) : null;
        } else {
          for (let d of a.edgesOf(c)) {
            let e = a.getEdge(d);
            if (!e) continue;
            let f = e.from === c ? e.to : e.from;
            null === f || f === c || b.includes(f) || b.push(f);
          }
          let e = a.getAbsoluteBounds(c);
          d = e ? rectCentre(e) : null;
        }
        l = {
          near: b,
          centre: d
        };
      }
      let p = b => {
        if (e?.edge === b) return e.node;
        let c = a.getEdge(b);
        return c?.fromPort ?? c?.from ?? c?.toPort ?? c?.to ?? undefined;
      };
      function q(a) {
        let e = new Map();
        for (let a of [f, c]) null !== a && e.set(a, n(a));
        for (let h of (a?.(), [f = function () {
          if (null !== d && m(d)) return d;
          for (let a of b.get()) if (m(a)) return a;
          return g;
        }(), c])) null === h || e.has(h) || e.set(h, {
          tabStop: false,
          focused: false
        });
        let h = false;
        for (let [a, b] of e) {
          let c = n(a);
          if (!sameFocusState(b, c)) for (let b of (h = true, i.get(a) ?? [])) b(c);
        }
        if (h) for (let a of j) a();
      }
      let r = a.subscribe(b => {
          if ((b.nodes.added.length > 0 || b.nodes.removed.length > 0 || b.nodes.updated.length > 0 || b.geometryChanged.length > 0) && (g = function () {
            let b = [];
            for (let c of a.itemIds()) {
              let d = a.getNode(c);
              if (!d || undefined !== d.parentId || !m(c)) continue;
              let e = a.getAbsolutePosition(c);
              e && b.push({
                id: c,
                point: e
              });
            }
            return topLeftmostId(b);
          }()), null === c || m(c)) q();else {
            let b = function (b) {
              for (let c of b?.near ?? []) if (a.getNode(c) && m(c)) return c;
              let c = null;
              for (let d of a.itemIds()) {
                let e = a.getNode(d) && m(d) ? a.getAbsoluteBounds(d) : undefined;
                if (!e) continue;
                let f = rectCentre(e),
                  g = b?.centre ? Math.hypot(f.x - b.centre.x, f.y - b.centre.y) : 0;
                (!c || g < c.distance) && (c = {
                  id: d,
                  distance: g
                });
              }
              return c?.id ?? null;
            }(l);
            for (let a of (q(() => {
              c = null;
            }), l = null, k)) a(b);
          }
          o();
        }),
        s = b.subscribeAll(() => q());
      return {
        getFocused: () => c,
        getTabStop: () => f,
        getState: a => n(a),
        setFocused(b, f = {}) {
          null !== b && undefined !== a.getEdge(b) && undefined !== f.from ? e = {
            edge: b,
            node: f.from
          } : null !== b && e?.edge !== b && (e = null);
          let g = null !== b && !f.content,
            i = null === b && true === f.viewport;
          if (i !== h) {
            q(() => {
              h = i, c = b, g && (d = b);
            }), o();
            return;
          }
          (b !== c || g && b !== d) && q(() => {
            c = b, g && (d = b);
          }), o();
        },
        originOf: p,
        subscribe(a, b) {
          let c = i.get(a);
          return c || (c = new Set(), i.set(a, c)), c.add(b), () => {
            c.delete(b), 0 === c.size && i.delete(a);
          };
        },
        subscribeAll: a => (j.add(a), () => {
          j.delete(a);
        }),
        subscribeLost: a => (k.add(a), () => {
          k.delete(a);
        }),
        dispose() {
          r(), s();
        }
      };
    }(s, z),
    aj = function (a, b, c) {
      function d(d) {
        let e = a.getEdge(d),
          f = c.getFocused(),
          g = a => null != a && b.isSelected(a),
          h = (a, b) => null !== f && (a === f || b === f);
        return {
          selected: whichEdgeEnds(g(e?.from), g(e?.to)),
          focused: e ? whichEdgeEnds(h(e.from, e.fromPort), h(e.to, e.toPort)) : null
        };
      }
      let e = new Map();
      function f(a) {
        for (let b of new Set(a)) {
          let a = e.get(b);
          if (!a) continue;
          let c = d(b);
          for (let b of a) b(c);
        }
      }
      function* g(b) {
        for (let c of b) null !== c && (yield* a.edgesOf(a.getPort(c)?.node ?? c));
      }
      b.subscribeAll(a => f(g([...a.added, ...a.removed])));
      let h = c.getFocused();
      return c.subscribeAll(() => {
        let a = h;
        (h = c.getFocused()) !== a && f(g([a, h]));
      }), a.subscribe(a => f([...a.edges.added, ...a.edges.updated])), {
        getState: d,
        subscribe(a, b) {
          let c = e.get(a) ?? new Set();
          return e.set(a, c), c.add(b), () => {
            c.delete(b), 0 === c.size && e.get(a) === c && e.delete(a);
          };
        }
      };
    }(s, z, ah),
    ao = null,
    ap = null;
  ah.subscribeAll(() => {
    let a = ah.getTabStop();
    if (a === ap) return;
    let b = ao;
    ap = a, ao = null === a ? null : x.pin(a), b?.();
  });
  let aq = new Map(),
    ar = null,
    as = {
      current: "keyboard"
    },
    at = {
      current: false
    },
    au = (a, b, c) => {
      ah.setFocused(a, undefined === c ? {} : {
        from: c
      }), at.current = true;
      try {
        b.focus({
          preventScroll: true
        });
      } finally {
        at.current = false;
      }
    },
    av = null;
  function aw(a, b = {}) {
    let c = t.getOpenArea(),
      d = s.getNode(a) ? a : s.getPort(a)?.node,
      e = undefined === d ? boundsOfItems([a], w, s, {
        settled: b.settled ?? false
      }) : s.getAbsoluteBounds(d);
    if (!c || !e) return;
    let f = t.getTarget(),
      g = function (a, b, c, d = 24) {
        let e = (b, c, e, f, g) => {
            let h = f * a.zoom + b,
              i = (f + g) * a.zoom + b;
            return i - h > e - 2 * d ? c + e / 2 - (f + g / 2) * a.zoom : h < c + d ? b + c + d - h : i > c + e - d ? b + c + e - d - i : b;
          },
          f = e(a.x, b.x ?? 0, b.width, c.x, c.width),
          g = e(a.y, b.y ?? 0, b.height, c.y, c.height);
        return f === a.x && g === a.y ? a : {
          x: f,
          y: g,
          zoom: a.zoom
        };
      }(f, c, e);
    g !== f && t.moveTo(g, {
      reason: b.reason ?? "focus",
      ...(b.transition ? {
        transition: b.transition
      } : {})
    });
  }
  let ax = null,
    ay = () => {
      ax?.(), ax = null;
    };
  function az(a, b = {}) {
    let c = b.reason ?? "api";
    if (ay(), s.flush(), !s.has(a)) {
      let c, d;
      return void (c = s.subscribe(() => {
        s.has(a) && (ay(), queueMicrotask(() => az(a, b)));
      }), d = setTimeout(() => {
        ay();
      }, 1e3), ax = () => {
        c(), clearTimeout(d);
      });
    }
    ar?.release(), ar = null, false !== b.reveal && aw(a);
    let d = aq.get(a);
    if (d) {
      as.current = c, au(a, d, b.from);
      return;
    }
    ar = {
      id: a,
      release: x.pin(a),
      from: b.from,
      reason: c
    };
  }
  ah.subscribeLost(a => {
    av = null, queueMicrotask(() => {
      let b = "u" < typeof document ? null : document.activeElement,
        c = ae.current;
      (!b || b === document.body || af(b)) && (null !== a ? az(a, {
        reason: "unmount"
      }) : c?.focus({
        preventScroll: true
      }));
    });
  });
  let aA = {
      current: DEFAULT_MESSAGES
    },
    aB = {
      current: null
    },
    aC = () => {
      let a = ae.current?.getBoundingClientRect();
      return a ? {
        x: a.left,
        y: a.top
      } : {
        x: 0,
        y: 0
      };
    },
    aD = a => a ? absoluteContentOriginOf(s, a) ?? {
      x: 0,
      y: 0
    } : {
      x: 0,
      y: 0
    },
    aE = () => {
      let a = Math.round(100 * t.getTarget().zoom);
      aB.current?.announce("viewport", aA.current.zoomed(a));
    },
    aF = (a, b) => {
      var c, d;
      if (!ae.current) return;
      let e = (c = t.getTarget().zoom, d = t.getZoomLimits(), "in" === a && c >= d.maxZoom - 1e-6 || "out" === a && c <= d.minZoom + 1e-6 ? null : clampNumber("in" === a ? 1.2 * c : c / 1.2, d.minZoom, d.maxZoom));
      null !== e && (t.zoomTo(e, {
        transition: b
      }), aE());
    };
  return {
    store: s,
    viewport: t,
    culler: x,
    motion: u,
    groups: v,
    selection: z,
    edges: w,
    layers: y,
    background: B,
    overlay: H,
    edgeHandles: S,
    content: X,
    interaction: _,
    selectionToolbar: {
      current: null
    },
    shortcuts: (n = NO_SHORTCUTS, o = false, p = new Set(), q = {
      current: null
    }, r = () => {
      o = false;
      let a = q.current ? function (a) {
        let b = [];
        for (let [c, d] of Object.entries(SHORTCUT_KEYS)) {
          if (!function (a, {
            mode: b,
            selectionToolbar: c,
            editor: d
          }) {
            switch (a) {
              case "select":
              case "navigateSelect":
                return "none" !== b;
              case "selectAll":
                return "multiple" === b;
              case "selectionToolbar":
                return c;
              case "navigate":
                return "none" === b;
              case "tabOrder":
              case "nudge":
              case "move":
                return null !== d;
              case "attach":
                return null !== d && (d.connect || d.reconnect);
              case "freeEnd":
                return d?.freeEnd === true && (d.connect || d.reconnect);
              default:
                return !(a in EDITOR_GATED_SHORTCUTS) || d?.[a] === true;
            }
          }(c, a)) continue;
          let e = d.split(" ");
          b.push({
            id: c,
            keys: (a.editor && c.startsWith("navigate") ? e.filter(a => a.includes("Mod")) : e).map(localiseModKey),
            description: a.messages.shortcuts[c] ?? ""
          });
        }
        for (let {
          keys: c,
          description: d
        } of a.app ?? []) b.push({
          keys: c.map(localiseModKey),
          description: d
        });
        return b;
      }(q.current()) : NO_SHORTCUTS;
      if (JSON.stringify(a) !== JSON.stringify(n)) for (let b of (n = a, [...p])) b();
    }, {
      get: () => n,
      subscribe: a => (p.add(a), () => p.delete(a)),
      source: q,
      refresh: r,
      refreshSoon() {
        o || (o = true, queueMicrotask(r));
      }
    }),
    portalled: aa,
    contains: af,
    selectionBox: {
      current: null
    },
    draw: {
      current: null
    },
    nodeDrag: {
      current: null
    },
    nodeResize: {
      current: null
    },
    deleteKey: {
      current: null
    },
    connect: {
      current: null
    },
    pathEdit: {
      current: null
    },
    contents: ab,
    contentChanged: ac,
    contentMove: {
      current: null
    },
    edgeMove: {
      current: null
    },
    dropArrived: {
      current: null
    },
    api: {
      select(a) {
        s.flush(), z.request(a, "api");
      },
      focus: (a, b = {}) => az(a, undefined === b.reveal ? {} : {
        reveal: b.reveal
      }),
      getViewport: () => t.get(),
      getVisibleBounds: () => t.getVisibleBounds() ?? EMPTY_RECT,
      fitView(a = {}) {
        s.flush();
        let b = a.ids ? boundsOfItems(a.ids, w, s, {
          settled: true
        }) : s.getContentBounds();
        t.fit(b, {
          ...(undefined === a.padding ? {} : {
            padding: a.padding
          }),
          transition: a.transition
        }), ae.current && b && aE();
      },
      zoomTo(a, b = {}) {
        t.zoomTo(a, {
          ...(b.around ? {
            around: b.around
          } : {}),
          transition: b.transition
        });
      },
      zoomIn: (a = {}) => aF("in", a.transition),
      zoomOut: (a = {}) => aF("out", a.transition),
      panTo(a, b = {}) {
        t.panTo(a, {
          transition: b.transition
        });
      },
      reveal(a, b = {}) {
        s.flush(), s.has(a) && aw(a, {
          reason: "api",
          settled: true,
          ...(b.transition ? {
            transition: b.transition
          } : {})
        });
      },
      centerOn(a, b = {}) {
        s.flush();
        let c = boundsOfItems([a], w, s, {
            settled: true
          }),
          d = c ? {
            x: c.x + c.width / 2,
            y: c.y + c.height / 2
          } : s.getAbsolutePosition(a);
        d && t.panTo(d, {
          transition: b.transition
        });
      },
      screenToDiagram(a, b = {}) {
        let c = aC(),
          d = screenToDiagramPoint(t.get(), {
            x: a.x - c.x,
            y: a.y - c.y
          }),
          e = aD(b.relativeTo);
        return {
          x: d.x - e.x,
          y: d.y - e.y
        };
      },
      diagramToScreen(a, b = {}) {
        let c = aD(b.relativeTo),
          d = diagramToScreenPoint(t.get(), {
            x: a.x + c.x,
            y: a.y + c.y
          }),
          e = aC();
        return {
          x: d.x + e.x,
          y: d.y + e.y
        };
      },
      getBounds(a) {
        s.flush();
        let b = w.nodeGeometry(a);
        if (b) return {
          ...b.bounds
        };
        let c = w.get(a);
        if (c) return function (a) {
          let b = a[0];
          if (!b) return null;
          let c = b.x,
            d = b.y,
            e = b.x,
            f = b.y;
          for (let b of a) b.x < c ? c = b.x : b.x > e && (e = b.x), b.y < d ? d = b.y : b.y > f && (f = b.y);
          return {
            x: c,
            y: d,
            width: e - c,
            height: f - d
          };
        }(flattenSegments(c.segments));
        let d = portPointOf(a, w, s, false);
        return d ? {
          ...d,
          width: 0,
          height: 0
        } : null;
      },
      nearestOnEdge(a, b) {
        s.flush();
        let c = w.get(a);
        return (c && closestPointOnPath(c.segments, b)) ?? null;
      },
      snapshot: () => (s.flush(), s.snapshot()),
      announce(a) {
        aB.current?.announce("app", a);
      }
    },
    viewportElement: ae,
    focus: ah,
    ends: aj,
    items: {
      get: a => aq.get(a),
      register(a, b) {
        if (aq.set(a, b), ar?.id === a) {
          let {
            release: c,
            from: d,
            reason: e
          } = ar;
          ar = null, as.current = e, au(a, b, d), c();
        } else if (av === a) {
          av = null;
          let {
            activeElement: c,
            body: d
          } = b.ownerDocument;
          c && c !== d || au(a, b, undefined);
        }
        return () => {
          if (aq.get(a) === b) {
            let c, d;
            aq.delete(a), ah.getFocused() === a && (c = b.ownerDocument.activeElement, d = c?.closest("[data-diagram-edge-content],[data-diagram-edge-handle],[data-diagram-path-handles]"), b.contains(c) || EDGE_OWNER_ATTRIBUTES.some(b => d?.getAttribute(b) === a)) && (av = a, queueMicrotask(() => {
              av = null;
            }));
          }
        };
      }
    },
    focusItem: az,
    focusReason: as,
    reveal: aw,
    landing: at,
    messages: aA,
    announce: (a, b) => aB.current?.announce(a, b),
    withdraw: a => aB.current?.withdraw(a),
    announcer: aB,
    summaryId: b
  };
}

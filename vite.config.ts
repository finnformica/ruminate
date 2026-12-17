/// <reference types="vitest/config" />
import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import tailwindcss from "@tailwindcss/vite"
import { TanStackRouterVite } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import jotaiDebugLabel from "jotai-babel/plugin-debug-label"
import jotaiReactRefresh from "jotai-babel/plugin-react-refresh"
import { visualizer } from "rollup-plugin-visualizer"
import type { PluginOption } from "vite"
import { defineConfig } from "vite"
import { nodePolyfills } from "vite-plugin-node-polyfills"
import { VitePWA } from "vite-plugin-pwa"
import { defaultExclude } from "vitest/config"
import { shotsPlugin } from "./scripts/shots-vite-plugin"

/**
 * What build of the changelog this is, as `<newest week>.<hash>`.
 *
 * The card shown after an update lists the releases a reader has not seen,
 * which needs a stamp it can compare against the one it stored last time. The
 * week says which releases are new; the hash is there so that two builds in
 * the same week are not mistaken for one, which would leave the stamp stale
 * until the following Monday.
 *
 * Read from the changelog folder, which is the changelog: every file under it
 * counts towards the hash, and the newest week's folder gives the week. A new
 * entry therefore moves the stamp the moment it is written, with no step in
 * between.
 */
function changelogVersion(): string {
  const weeks = readdirSync("changelog").sort()
  const texts: string[] = []
  for (const week of weeks) {
    for (const name of readdirSync(`changelog/${week}`).sort()) {
      if (name.endsWith(".md")) texts.push(readFileSync(`changelog/${week}/${name}`, "utf8"))
    }
  }
  const week = weeks.at(-1) ?? "0000-W00"
  const hash = createHash("sha256").update(texts.join("\0")).digest("hex").slice(0, 8)
  return `${week}.${hash}`
}

/**
 * The chunks the app never loads on its own (docs/diagrams.md): what only
 * Excalidraw's own lazy imports reach — its language packs, the Mermaid
 * converter behind its text-to-diagram tool, the font subsetting of an SVG
 * export. Found from the module graph when the bundle is written, and left
 * out of the precache (`manifestTransforms`): they load from the network
 * if ever used. Everything the app reaches by a static import, or by a
 * lazy import of its own (the diagram canvas, a code block's language), is
 * precached as before.
 */
const optionalChunks = new Set<string>()

function optionalChunksPlugin(): PluginOption {
  return {
    name: "ruminate:optional-chunks",
    apply: "build",
    generateBundle(_options, bundle) {
      const needed = new Set<string>()
      const visit = (id: string) => {
        if (needed.has(id)) return
        needed.add(id)
        const info = this.getModuleInfo(id)
        if (!info) return
        for (const next of info.importedIds) visit(next)
        // A lazy import Excalidraw makes is its own optional part.
        if (!id.includes("/node_modules/@excalidraw/")) {
          for (const next of info.dynamicallyImportedIds) visit(next)
        }
      }
      for (const output of Object.values(bundle)) {
        if (output.type === "chunk" && output.isEntry && output.facadeModuleId) {
          visit(output.facadeModuleId)
        }
      }
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk" || output.moduleIds.some((id) => needed.has(id))) continue
        optionalChunks.add(output.fileName)
        output.viteMetadata?.importedCss.forEach((css) => optionalChunks.add(css))
      }
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  // A string small enough to sit in the app bundle, so the dialog can decide
  // whether it has anything to show before fetching the changelog itself.
  define: {
    __CHANGELOG_VERSION__: JSON.stringify(changelogVersion()),
    // Excalidraw's build asks which React it runs on (docs/diagrams.md).
    "process.env.IS_PREACT": JSON.stringify("false"),
  },
  test: {
    // Keep vitest out of transient agent worktrees (checked out under
    // `.claude/worktrees/` by Claude Code sessions), which otherwise get
    // scanned as duplicate test trees without their own node_modules.
    exclude: [...defaultExclude, "**/.claude/**"],
    // Replaces Node's broken experimental `localStorage` global (see file).
    setupFiles: ["./src/vitest.setup.ts"],
  },
  plugins: [
    tailwindcss(),
    TanStackRouterVite(),
    optionalChunksPlugin(),
    react({ babel: { plugins: [jotaiDebugLabel, jotaiReactRefresh] } }),
    // The bundle treemap is a local diagnostic, so it is written to the repo
    // root (gitignored) rather than `dist/`: anything in `dist/` is deployed
    // as a Worker asset, matched by the precache `globPatterns` below, and —
    // being revisioned rather than content-hashed — re-downloaded by every
    // service worker install, which is ~700KB of the wait before
    // "Update Ruminate" can appear.
    visualizer({ filename: "stats.html" }) as unknown as PluginOption,
    VitePWA({
      // A worker of our own (src/sw.ts) rather than a generated one, for
      // habit reminders' `push` and `notificationclick` (docs/reminders.md).
      // It keeps the generated worker's precache, navigate fallback and
      // prompt flow; the manifest of the build is injected into it.
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      registerType: "prompt",
      injectRegister: "auto",
      manifest: {
        name: "Ruminate",
        short_name: "Ruminate",
        description: "A block-based note-taking app for better thinking",
        theme_color: "#000000",
        background_color: "#000000",
        icons: [
          {
            src: "icon-1024.png",
            sizes: "1024x1024",
            type: "image/png",
          },
        ],
        start_url: "/",
        display: "standalone",
      },
      injectManifest: {
        // The SQL store's worker chunk and the sqlite wasm it loads are
        // precached with the rest: they ARE the notes when signed in, and a
        // cold start offline (the app closed and reopened on a phone) has
        // nowhere else to get them — without them the store never opens,
        // nothing loads, and nothing written is kept.
        globPatterns: ["**/*.{html,css,js,woff2,wasm}"],
        // The diagram canvas's lazy chunk is precached with the rest (a
        // diagram opens offline), and so are the fonts its default text
        // uses (docs/diagrams.md). Its other fonts load when a drawing asks
        // for one. Its optional parts are left out (`optionalChunksPlugin`).
        globIgnores: ["excalidraw/fonts/{Virgil,Cascadia,Liberation,Lilita}/**"],
        manifestTransforms: [
          (entries) => ({
            manifest: entries.filter((entry) => !optionalChunks.has(entry.url)),
            warnings: [],
          }),
        ],
        // No `skipWaiting` in the worker: with registerType "prompt" the new
        // service worker must *wait* until the user clicks "Update Ruminate",
        // which posts SKIP_WAITING to the waiting worker and reloads.
        // Auto-skipping would activate the worker on install, leaving nothing
        // for the button to message — so the button would appear to do
        // nothing. The navigate fallback (index.html) and its denylist of
        // function routes, and the ignored URL parameters, are in src/sw.ts.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // 5MB
        sourcemap: true,
      },
      devOptions: {
        enabled: process.env.NODE_ENV === "development",
        type: "module",
      },
    }),
    // Shots mode (docs/screenshots.md): applies only to `vite --mode shots`
    // under `vite dev`, never to a build.
    shotsPlugin(),
    // Fixes isomorphic-git Buffer error
    // https://github.com/isomorphic-git/isomorphic-git/issues/1753
    nodePolyfills(),
  ],
  // The SQLite worker (src/data/sql-worker.ts) is an ES module worker — it
  // imports @sqlite.org/sqlite-wasm, which locates its .wasm via
  // import.meta.url and so cannot be bundled as an iife.
  worker: {
    format: "es",
  },
  optimizeDeps: {
    // Per @sqlite.org/sqlite-wasm's docs: keep the wasm loader out of the dev
    // prebundle so its asset URLs resolve correctly.
    exclude: ["@sqlite.org/sqlite-wasm"],
    // Excalidraw is ESM only and written for ES2022 (docs/diagrams.md).
    esbuildOptions: { target: "es2022" },
  },
  build: {
    // This is a rich editor app (the full markdown/unified + block editor stack),
    // so the bundle is legitimately large. Raise the size-warning threshold
    // rather than manually splitting vendors: separating React into its own
    // chunk broke module init order at runtime (React resolved to undefined).
    // Route-level lazy-loading is the safer optimization to revisit later.
    chunkSizeWarningLimit: 3500,
  },
})

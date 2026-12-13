import { ensureFreshToken, getAccessToken, withAuthRetry } from "../utils/github-session"

/**
 * The client half of MCP token management (docs/mcp-server.md).
 *
 * Thin on purpose: the settings panel owns the state, this module owns the
 * three requests. They are authenticated exactly as the replica calls are
 * (`d1-note-source.ts`, `replica-sync.ts`) — `credentials: "same-origin"` to
 * send the `gh_refresh` cookie, plus the live GitHub access token as a
 * bearer, refreshed just ahead of expiry (`ensureFreshToken`) and once more
 * on a 401 (`withAuthRetry`) — because they are guarded by the same
 * `requireSession`. An MCP token is never used here, and could not be: only a
 * signed-in person may mint or revoke a grant (worker/handlers/mcp-tokens.ts).
 */

export type McpPermission = "read" | "write" | "delete"

/** A token as the settings page sees it. Never the secret. */
export interface McpTokenSummary {
  id: string
  name: string
  permissions: McpPermission[]
  /** null = every note. */
  noteIds: string[] | null
  createdAt: number
  expiresAt: number | null
  lastUsedAt: number | null
  revokedAt: number | null
  /** Calls made today, and the cap. A limit nobody can see is a limit nobody
   * can debug (docs/mcp-rate-limiting.md). */
  callsToday: number
  dailyLimit: number
}

export interface MintRequest {
  name: string
  permissions: McpPermission[]
  /** null = every note. */
  noteIds: string[] | null
  expiresInDays: number | null
}

const ENDPOINT = "/api/mcp/tokens"

/** Shown when the sign-in has expired and the retried refresh could not
 * revive it — read by a person, not a machine. */
const EXPIRED_SIGN_IN_MESSAGE = "Your GitHub sign-in has expired. Sign in again."

/** The URL an MCP client is pointed at. Derived from where the app is served
 * so it is right in dev, on a preview deployment and in production alike. */
export const mcpEndpointUrl = (): string => `${window.location.origin}/mcp`

class McpTokensError extends Error {}

interface McpTokensAuth {
  ensureFreshToken(): Promise<void>
  getAccessToken(): string | undefined
  withAuthRetry<T>(operation: () => Promise<T>): Promise<T>
}

export interface McpTokensOptions {
  /** Injectable for tests; default global fetch (same-origin URLs). */
  fetchImpl?: typeof fetch
  /** Injectable for tests; default the real github-session helpers. */
  auth?: McpTokensAuth
}

/** The error code a 401 body carries when the bearer itself is the problem,
 * rather than the request it rode on. */
const isExpiredSignInCode = (code: string | undefined): boolean =>
  code === "invalid_token" || code === "unauthenticated"

async function request(
  path: string,
  init: RequestInit = {},
  options: McpTokensOptions = {},
): Promise<unknown> {
  const fetchImpl = options.fetchImpl ?? fetch
  const auth = options.auth ?? { ensureFreshToken, getAccessToken, withAuthRetry }

  await auth.ensureFreshToken()

  let response: Response
  try {
    response = await auth.withAuthRetry(async () => {
      const token = auth.getAccessToken()
      if (!token) throw Object.assign(new Error("Not signed in."), { status: 401 })
      const res = await fetchImpl(`${ENDPOINT}${path}`, {
        ...init,
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...init.headers,
        },
      })
      if (res.status === 401) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        // Shaped so `isAuthError` recognizes it → one refresh + retry; the
        // code rides along so a 401 that survives the retry can still be
        // told apart from a request the server rejected for its own reasons.
        throw Object.assign(new Error("MCP token request rejected (401)"), {
          status: 401,
          code: body?.error,
        })
      }
      return res
    })
  } catch (error) {
    const code = (error as { code?: string }).code
    if (isExpiredSignInCode(code)) throw new McpTokensError(EXPIRED_SIGN_IN_MESSAGE)
    throw error
  }

  const body = (await response.json().catch(() => null)) as {
    error?: string
    detail?: string
  } | null

  if (!response.ok) {
    if (response.status === 401 && isExpiredSignInCode(body?.error)) {
      throw new McpTokensError(EXPIRED_SIGN_IN_MESSAGE)
    }
    // `detail` is written for a person filling in the form ("Pick at least one
    // note"), so prefer it; `error` is the machine-readable code behind it.
    throw new McpTokensError(body?.detail ?? body?.error ?? `Request failed (${response.status}).`)
  }
  return body
}

export async function listMcpTokens(options: McpTokensOptions = {}): Promise<McpTokenSummary[]> {
  const body = (await request("", {}, options)) as { tokens?: McpTokenSummary[] } | null
  return body?.tokens ?? []
}

/**
 * Mint a token. The returned `token` is the ONLY copy that will ever exist —
 * the server stores a hash — so the caller must show it before discarding it.
 */
export async function mintMcpToken(
  mint: MintRequest,
  options: McpTokensOptions = {},
): Promise<{ token: string; summary: McpTokenSummary }> {
  const body = (await request(
    "",
    {
      method: "POST",
      body: JSON.stringify({
        name: mint.name,
        permissions: mint.permissions,
        noteIds: mint.noteIds,
        expiresInDays: mint.expiresInDays,
      }),
    },
    options,
  )) as { token: string; summary: McpTokenSummary }
  return body
}

export async function revokeMcpToken(id: string, options: McpTokensOptions = {}): Promise<void> {
  await request(`/${encodeURIComponent(id)}`, { method: "DELETE" }, options)
}

/** "read + write", for the token list. */
export const describePermissions = (permissions: McpPermission[]): string =>
  permissions.length === 0 ? "nothing" : permissions.join(" + ")

/** A token's state, as one word. */
export function tokenState(
  token: McpTokenSummary,
  now = Date.now(),
): "live" | "revoked" | "expired" {
  if (token.revokedAt !== null) return "revoked"
  if (token.expiresAt !== null && token.expiresAt <= now) return "expired"
  return "live"
}

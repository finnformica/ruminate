import { describe, expect, it, vi } from "vitest"
import { listMcpTokens, mintMcpToken, revokeMcpToken, type MintRequest } from "./mcp-tokens"

/** Fake auth mirroring the real helpers: `withAuthRetry` refreshes once and
 * retries when the operation throws a 401-shaped error (see
 * d1-note-source.test.ts). */
function fakeAuth(tokens: string[]) {
  let index = 0
  const refresh = vi.fn(() => {
    index = Math.min(index + 1, tokens.length - 1)
  })
  return {
    refresh,
    auth: {
      ensureFreshToken: vi.fn(async () => {}),
      getAccessToken: () => tokens[index],
      withAuthRetry: async <T>(operation: () => Promise<T>): Promise<T> => {
        try {
          return await operation()
        } catch (error) {
          if ((error as { status?: number }).status !== 401) throw error
          refresh()
          return await operation()
        }
      },
    },
  }
}

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

const summary = {
  id: "mcp_1",
  name: "Claude Desktop",
  permissions: ["read"] as const,
  noteIds: null,
  createdAt: 1,
  expiresAt: null,
  lastUsedAt: null,
  revokedAt: null,
  callsToday: 0,
  dailyLimit: 1000,
}

describe("listMcpTokens", () => {
  it("GETs the endpoint with cookie credentials and a Bearer token", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ tokens: [summary] }))
    const { auth } = fakeAuth(["tok-1"])

    await expect(
      listMcpTokens({ fetchImpl: fetchImpl as unknown as typeof fetch, auth }),
    ).resolves.toEqual([summary])
    expect(fetchImpl).toHaveBeenCalledWith("/api/mcp/tokens", {
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Authorization: "Bearer tok-1" },
    })
  })

  it("a 401 refreshes the token once and retries", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const token = (init?.headers as Record<string, string>).Authorization
      return token === "Bearer tok-2"
        ? jsonResponse({ tokens: [summary] })
        : jsonResponse({ error: "invalid_token" }, 401)
    })
    const { auth, refresh } = fakeAuth(["tok-1", "tok-2"])

    await expect(
      listMcpTokens({ fetchImpl: fetchImpl as unknown as typeof fetch, auth }),
    ).resolves.toEqual([summary])
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it("a 401 that survives the retry gives a readable message", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: "invalid_token" }, 401))
    const { auth, refresh } = fakeAuth(["tok-1", "tok-2"])

    await expect(
      listMcpTokens({ fetchImpl: fetchImpl as unknown as typeof fetch, auth }),
    ).rejects.toThrow("Your GitHub sign-in has expired. Sign in again.")
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it("an 'unauthenticated' 401 that survives the retry also gives the readable message", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: "unauthenticated" }, 401))
    const { auth } = fakeAuth(["tok-1", "tok-2"])

    await expect(
      listMcpTokens({ fetchImpl: fetchImpl as unknown as typeof fetch, auth }),
    ).rejects.toThrow("Your GitHub sign-in has expired. Sign in again.")
  })

  it("a non-auth failure throws the server's error, not the readable message", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: "rate_limited" }, 429))
    const { auth } = fakeAuth(["tok-1"])

    await expect(
      listMcpTokens({ fetchImpl: fetchImpl as unknown as typeof fetch, auth }),
    ).rejects.toThrow("rate_limited")
  })
})

describe("mintMcpToken", () => {
  it("POSTs the mint request and returns the new token", async () => {
    const minted = { token: "rmn_mcp_abc", summary }
    const fetchImpl = vi.fn(async () => jsonResponse(minted))
    const { auth } = fakeAuth(["tok-1"])

    const mint: MintRequest = {
      name: "Claude Desktop",
      permissions: ["read"],
      noteIds: null,
      expiresInDays: 90,
    }
    await expect(
      mintMcpToken(mint, { fetchImpl: fetchImpl as unknown as typeof fetch, auth }),
    ).resolves.toEqual(minted)
    expect(fetchImpl).toHaveBeenCalledWith("/api/mcp/tokens", {
      method: "POST",
      body: JSON.stringify(mint),
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Authorization: "Bearer tok-1" },
    })
  })
})

describe("revokeMcpToken", () => {
  it("DELETEs the token by id", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}))
    const { auth } = fakeAuth(["tok-1"])

    await revokeMcpToken("mcp_1", { fetchImpl: fetchImpl as unknown as typeof fetch, auth })
    expect(fetchImpl).toHaveBeenCalledWith("/api/mcp/tokens/mcp_1", {
      method: "DELETE",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Authorization: "Bearer tok-1" },
    })
  })
})

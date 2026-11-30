import { describe, expect, it, vi } from "vitest"

import { AuthClient, type Tokens } from "@/auth/client"
import {
  attemptSilentReauth,
  isLoginRequiredError,
  parseSilentReauthCallback,
  type GuardStorage,
  type SilentReauthOptions,
} from "@/auth/silent-reauth"

const ISSUER = "https://auth.latchkey.id"
const REDIRECT_URI = "https://runsheet.dev/auth/callback"

function memoryStorage(): GuardStorage {
  const map = new Map<string, string>()
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
    },
    removeItem: (key) => {
      map.delete(key)
    },
  }
}

function signedOutClient(): AuthClient {
  return new AuthClient({ exchange: vi.fn(), tokens: null, win: null, doc: null, channel: null })
}

function baseOptions(overrides: Partial<SilentReauthOptions> = {}): SilentReauthOptions {
  return {
    auth: signedOutClient(),
    authorizeEndpoint: `${ISSUER}/oauth/authorize`,
    clientId: "runsheet-console",
    redirectUri: REDIRECT_URI,
    exchangeCode: vi.fn(),
    onLoginRequired: vi.fn(),
    redirect: vi.fn(),
    location: { search: "" },
    storage: memoryStorage(),
    ...overrides,
  }
}

describe("parsing the callback", () => {
  it("reads a code, its state, or an OIDC error from the query string, and none of them from a plain load", () => {
    expect(parseSilentReauthCallback("?code=abc123&state=xyz")).toEqual({ code: "abc123", state: "xyz", error: undefined })
    expect(parseSilentReauthCallback("?error=login_required")).toEqual({
      code: undefined,
      state: undefined,
      error: "login_required",
    })
    expect(parseSilentReauthCallback("")).toEqual({ code: undefined, state: undefined, error: undefined })
  })

  it("treats login_required, interaction_required and consent_required alike", () => {
    expect(isLoginRequiredError("login_required")).toBe(true)
    expect(isLoginRequiredError("interaction_required")).toBe(true)
    expect(isLoginRequiredError("consent_required")).toBe(true)
    expect(isLoginRequiredError("server_error")).toBe(false)
  })
})

describe("a live issuer session", () => {
  it("exchanges the code, adopts the tokens and never shows a login page or ends the session", async () => {
    const auth = signedOutClient()
    const endSession = vi.spyOn(auth, "endSession")
    const adopted: Tokens = { access_token: "at_1", refresh_token: "rt_1", expires_at: Date.now() + 3_600_000 }
    const exchangeCode = vi.fn(async () => adopted)
    const onLoginRequired = vi.fn()
    const redirect = vi.fn()
    const storage = memoryStorage()

    expect(auth.isSignedIn()).toBe(false)

    // The app's own redirect, started earlier (a plain load with no session):
    // mints the nonce the callback below must come back with.
    await attemptSilentReauth(baseOptions({ auth, redirect, storage, location: { search: "" } }))
    const state = new URL(redirect.mock.calls[0]![0] as string).searchParams.get("state")
    expect(state).toBeTruthy()

    // The browser lands back from the issuer with a live session: the same
    // nonce comes back in `state`, alongside the authorization code.
    await attemptSilentReauth(
      baseOptions({
        auth,
        exchangeCode,
        onLoginRequired,
        redirect,
        storage,
        location: { search: `?code=abc123&state=${state}` },
      }),
    )

    expect(exchangeCode).toHaveBeenCalledTimes(1)
    expect(exchangeCode).toHaveBeenCalledWith("abc123", REDIRECT_URI)
    expect(auth.isSignedIn()).toBe(true)
    expect(auth.snapshot()).toEqual(adopted)
    expect(onLoginRequired).not.toHaveBeenCalled()
    expect(endSession).not.toHaveBeenCalled()
    expect(redirect).toHaveBeenCalledTimes(1)
  })
})

describe("the callback is checked, not trusted", () => {
  it("never exchanges or adopts a code with no pending attempt in this tab", async () => {
    const auth = signedOutClient()
    const exchangeCode = vi.fn()
    const storage = memoryStorage() // fresh: no redirect was ever made from here

    await attemptSilentReauth(
      baseOptions({ auth, exchangeCode, storage, location: { search: "?code=attacker-code&state=whatever" } }),
    )

    expect(exchangeCode).not.toHaveBeenCalled()
    expect(auth.isSignedIn()).toBe(false)
  })

  it("never exchanges or adopts a code whose state does not match the pending attempt's", async () => {
    const auth = signedOutClient()
    const exchangeCode = vi.fn()
    const redirect = vi.fn()
    const storage = memoryStorage()

    await attemptSilentReauth(baseOptions({ auth, redirect, storage, location: { search: "" } }))
    expect(redirect).toHaveBeenCalledTimes(1)

    await attemptSilentReauth(
      baseOptions({ auth, exchangeCode, storage, location: { search: "?code=attacker-code&state=wrong-nonce" } }),
    )

    expect(exchangeCode).not.toHaveBeenCalled()
    expect(auth.isSignedIn()).toBe(false)
  })

  it("never exchanges or adopts a code with no state at all", async () => {
    const auth = signedOutClient()
    const exchangeCode = vi.fn()
    const redirect = vi.fn()
    const storage = memoryStorage()

    await attemptSilentReauth(baseOptions({ auth, redirect, storage, location: { search: "" } }))
    expect(redirect).toHaveBeenCalledTimes(1)

    await attemptSilentReauth(baseOptions({ auth, exchangeCode, storage, location: { search: "?code=attacker-code" } }))

    expect(exchangeCode).not.toHaveBeenCalled()
    expect(auth.isSignedIn()).toBe(false)
  })

  it("mints a fresh, unguessable nonce for every redirect's state", async () => {
    const redirectA = vi.fn()
    const redirectB = vi.fn()

    await attemptSilentReauth(baseOptions({ redirect: redirectA, location: { search: "" } }))
    await attemptSilentReauth(baseOptions({ redirect: redirectB, location: { search: "" } }))

    const stateA = new URL(redirectA.mock.calls[0]![0] as string).searchParams.get("state")
    const stateB = new URL(redirectB.mock.calls[0]![0] as string).searchParams.get("state")

    expect(stateA).toBeTruthy()
    expect(stateB).toBeTruthy()
    expect(stateA).not.toBe(stateB)
  })
})

describe("no issuer session: the login loop guard", () => {
  it("redirects once to prompt=none, fires the login page once on login_required, and never retries", async () => {
    const auth = signedOutClient()
    const redirect = vi.fn()
    const onLoginRequired = vi.fn()
    const exchangeCode = vi.fn()
    const storage = memoryStorage()
    const options = (search: string): SilentReauthOptions =>
      baseOptions({ auth, redirect, onLoginRequired, exchangeCode, storage, location: { search } })

    // Trigger 1: the client reports no session. A top-level redirect, once.
    await attemptSilentReauth(options(""))
    expect(redirect).toHaveBeenCalledTimes(1)
    const url = new URL(redirect.mock.calls[0]![0] as string)
    expect(url.origin + url.pathname).toBe(`${ISSUER}/oauth/authorize`)
    expect(url.searchParams.get("prompt")).toBe("none")
    expect(url.searchParams.get("client_id")).toBe("runsheet-console")
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT_URI)
    expect(url.searchParams.get("response_type")).toBe("code")
    expect(url.searchParams.get("state")).toBeTruthy()

    // The browser lands back from the issuer: no live session there either.
    await attemptSilentReauth(options("?error=login_required"))
    expect(onLoginRequired).toHaveBeenCalledTimes(1)

    // Trigger 2 (same check, fired again — a re-render, another "no session"
    // event): the guard must stop both a second redirect and a second
    // login-page callback. No loop.
    await attemptSilentReauth(options(""))
    expect(redirect).toHaveBeenCalledTimes(1)
    expect(onLoginRequired).toHaveBeenCalledTimes(1)

    // A repeated callback with the same error is just as guarded.
    await attemptSilentReauth(options("?error=login_required"))
    expect(onLoginRequired).toHaveBeenCalledTimes(1)

    expect(exchangeCode).not.toHaveBeenCalled()
    expect(auth.isSignedIn()).toBe(false)
  })

  it("treats interaction_required and consent_required the same as login_required", async () => {
    const auth = signedOutClient()
    const onLoginRequired = vi.fn()

    await attemptSilentReauth(baseOptions({ auth, onLoginRequired, location: { search: "?error=interaction_required" } }))
    expect(onLoginRequired).toHaveBeenCalledTimes(1)
  })

  it("does not attempt anything when the client already holds a live session", async () => {
    const auth = new AuthClient({
      exchange: vi.fn(),
      tokens: { access_token: "at_0", refresh_token: "rt_0", expires_at: Date.now() + 3_600_000 },
      win: null,
      doc: null,
      channel: null,
    })
    const redirect = vi.fn()

    await attemptSilentReauth(baseOptions({ auth, redirect, location: { search: "" } }))

    expect(redirect).not.toHaveBeenCalled()
  })
})

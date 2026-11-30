/** `prompt=none` silent re-authentication — the recovery path for when
 *  {@link AuthClient} reports the session ended (no refresh token, or the
 *  issuer refused one) but the person may still hold a live session on the
 *  issuer itself. See ADR 001 "Stay signed in", decisions 3 and 4.
 *
 *  This is always a **top-level redirect**, never a hidden iframe: the
 *  issuer's session cookie is third-party inside an iframe on the app's
 *  origin, blocked by Safari's ITP and being phased out in Chrome, so an
 *  iframe would get `login_required` for someone who is not signed out.
 *
 *  A live issuer session comes back as an ordinary authorization code; the
 *  module exchanges it and hands the result to `auth.adopt()`. Anything else
 *  comes back as an OIDC error (`login_required`, `interaction_required` or
 *  `consent_required`) and `onLoginRequired` fires — once. A guard, kept in
 *  `sessionStorage` by default, is what makes "once": `attemptSilentReauth`
 *  is meant to be called on every page load and every "session ended" event
 *  a sleeping laptop, a focus check or a re-render can produce, and only the
 *  first of them may cost a navigation or a callback. Without it, a person
 *  whose issuer session really is gone would bounce through `prompt=none`
 *  again on every one of those triggers — the login loop this module exists
 *  to prevent.
 *
 *  The guard also carries a CSRF nonce, minted fresh into `state` on every
 *  redirect and checked against the callback's `state` before a `code` is
 *  ever exchanged. The query string a callback route reads is exactly as
 *  attacker-controlled as any URL a person can be sent — a `code` an
 *  attacker obtained for their own account, landed on the victim's
 *  `redirectUri` with no pending attempt or the wrong `state`, is dropped
 *  rather than exchanged and adopted into the victim's session. */

import type { AuthClient, Tokens } from "./client"
import { tokensFromResponse } from "./client"

/** sessionStorage key for the loop guard — session-scoped because the guard
 *  belongs to this tab's visit, not to every tab on the origin the way the
 *  token store does. */
export const SILENT_REAUTH_GUARD_KEY = "latchkey.silent-reauth"

/** The OIDC prompt=none error codes that all mean the same thing here: no
 *  code came back, so a visible sign-in is warranted. */
const LOGIN_REQUIRED_ERRORS = new Set(["login_required", "interaction_required", "consent_required"])

export function isLoginRequiredError(error: string): boolean {
  return LOGIN_REQUIRED_ERRORS.has(error)
}

/** What the issuer's `prompt=none` redirect came back with, read from the
 *  callback URL's query string. Neither `code` nor `error` present means this
 *  call is not a callback — the page was not reached by returning from the
 *  issuer. `state` is read alongside `code` so the callback branch can check
 *  it against the guard's before trusting the code — see {@link
 *  attemptSilentReauth}. */
export interface SilentReauthCallback {
  code?: string
  state?: string
  error?: string
}

export function parseSilentReauthCallback(search: string): SilentReauthCallback {
  const params = new URLSearchParams(search)
  return {
    code: params.get("code") ?? undefined,
    state: params.get("state") ?? undefined,
    error: params.get("error") ?? undefined,
  }
}

/** The minimal storage surface the guard needs — satisfied by
 *  `sessionStorage` or a test double. Guarded the way `lib/storage.ts` is: a
 *  blocked or missing storage degrades to doing nothing rather than throwing. */
export interface GuardStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function safeStorage(storage: GuardStorage): GuardStorage {
  return {
    getItem(key) {
      try {
        return storage.getItem(key)
      } catch {
        return null
      }
    },
    setItem(key, value) {
      try {
        storage.setItem(key, value)
      } catch {
        /* storage unavailable */
      }
    },
    removeItem(key) {
      try {
        storage.removeItem(key)
      } catch {
        /* storage unavailable */
      }
    },
  }
}

function defaultStorage(): GuardStorage {
  if (typeof sessionStorage === "undefined") {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  }
  return safeStorage(sessionStorage)
}

/** The guard's own anti-CSRF nonce, alongside the "attempted"/"failed"
 *  status. A `code` on the callback is only ever trusted when it is paired
 *  with the exact `state` this tab minted for a redirect it made — never
 *  because a guard merely exists. */
interface GuardEntry {
  status: "attempted" | "failed"
  state?: string
}

function readGuard(storage: GuardStorage): GuardEntry | null {
  const raw = storage.getItem(SILENT_REAUTH_GUARD_KEY)
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== "object" || parsed === null) return null
    const status = (parsed as Record<string, unknown>).status
    if (status !== "attempted" && status !== "failed") return null
    const state = (parsed as Record<string, unknown>).state
    return { status, state: typeof state === "string" ? state : undefined }
  } catch {
    return null
  }
}

function writeGuard(storage: GuardStorage, entry: GuardEntry): void {
  storage.setItem(SILENT_REAUTH_GUARD_KEY, JSON.stringify(entry))
}

/** A CSRF nonce for the `state` param, minted fresh for every redirect. Never
 *  derived from anything attacker-observable. */
function randomState(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

export interface SilentReauthOptions {
  auth: AuthClient
  /** The authorize endpoint, e.g. `${issuer}/oauth/authorize`. */
  authorizeEndpoint: string
  clientId: string
  redirectUri: string
  /** Exchange an authorization code for tokens — the authorization_code leg,
   *  parallel to {@link TokenEndpointCall} for the refresh leg. Null means
   *  the exchange did not produce a usable token set. */
  exchangeCode: (code: string, redirectUri: string) => Promise<Tokens | null>
  /** The issuer answered `login_required` (or `interaction_required` /
   *  `consent_required`): time for a real, visible sign-in. Fires at most
   *  once per guard — see the module doc for why. */
  onLoginRequired: () => void
  /** Extra authorize params. `state` is reserved: this module mints its own
   *  CSRF nonce for it and overwrites whatever a `state` entry here sets, so
   *  the callback can tell a real reply to its own redirect from a `code`
   *  someone else sent the browser. Carry where the person was in
   *  `redirectUri`'s own path instead. */
  buildParams?: () => Record<string, string>
  /** The top-level navigation. Defaults to `window.location.assign`. Never
   *  call this with anything that renders in place, such as an iframe. */
  redirect?: (url: string) => void
  /** Where the current page's query string is read from. Defaults to
   *  `window.location`. */
  location?: { search: string }
  /** The loop guard's storage. Defaults to `sessionStorage`. */
  storage?: GuardStorage
}

function buildAuthorizeUrl(options: SilentReauthOptions, state: string): string {
  const url = new URL(options.authorizeEndpoint)
  url.searchParams.set("prompt", "none")
  url.searchParams.set("client_id", options.clientId)
  url.searchParams.set("redirect_uri", options.redirectUri)
  url.searchParams.set("response_type", "code")
  for (const [key, value] of Object.entries(options.buildParams?.() ?? {})) {
    url.searchParams.set(key, value)
  }
  // Always wins over a buildParams `state`: this is the CSRF nonce the
  // callback verifies, not a place for app data.
  url.searchParams.set("state", state)
  return url.toString()
}

/** Run one step of silent re-authentication, driven by whatever the current
 *  URL says:
 *
 *  - carries `code` → the issuer had a live session; exchange it and
 *    {@link AuthClient.adopt} the result.
 *  - carries an OIDC error → no live session; call `onLoginRequired`, unless
 *    the guard says that already happened for this attempt.
 *  - carries neither (a plain page load or a "session ended" event) → redirect
 *    top-level to `prompt=none`, unless the guard says an attempt is already
 *    underway or already failed.
 *
 *  Safe to call repeatedly and from anywhere: `auth.subscribe` on every
 *  session-ended notification, and once on the callback route's page load.
 *  At most one navigation and one `onLoginRequired` call happen per guard;
 *  call {@link resetSilentReauthGuard} after an explicit, visible sign-in so
 *  a later session-ended event gets to try again. */
export async function attemptSilentReauth(options: SilentReauthOptions): Promise<void> {
  const storage = options.storage ?? defaultStorage()
  const location = options.location ?? (typeof window !== "undefined" ? window.location : { search: "" })
  const redirect =
    options.redirect ?? ((url: string) => { window.location.assign(url) })

  const callback = parseSilentReauthCallback(location.search)

  if (callback.code) {
    const guard = readGuard(storage)
    // Only a `code` that answers a redirect *this tab* made is trusted: the
    // guard must say an attempt is pending, and its nonce must match the
    // `state` that came back exactly. Anything else — no pending attempt (the
    // link was never a reply to our redirect), a missing `state`, or a
    // mismatched one — is treated as a failed attempt and never reaches
    // `exchangeCode` or `adopt`, so a code an attacker obtained for their own
    // account can never be used to swap the session in this tab (and, via
    // `adopt`'s broadcast, every other tab on the origin).
    const pending = guard?.status === "attempted" && guard.state !== undefined
    const stateMatches = pending && callback.state !== undefined && callback.state === guard.state
    if (!stateMatches) {
      writeGuard(storage, { status: "failed" })
      return
    }
    storage.removeItem(SILENT_REAUTH_GUARD_KEY) // consume the nonce once, before the exchange
    const tokens = await options.exchangeCode(callback.code, options.redirectUri)
    if (tokens) options.auth.adopt(tokens)
    return
  }

  if (callback.error) {
    const alreadyFailed = readGuard(storage)?.status === "failed"
    writeGuard(storage, { status: "failed" })
    if (!alreadyFailed && isLoginRequiredError(callback.error)) options.onLoginRequired()
    return
  }

  // Not a callback: a plain load, or the client reporting no session. Only
  // the first such trigger per guard may cost a navigation.
  if (options.auth.isSignedIn()) return
  if (storage.getItem(SILENT_REAUTH_GUARD_KEY) !== null) return

  const state = randomState()
  writeGuard(storage, { status: "attempted", state })
  redirect(buildAuthorizeUrl(options, state))
}

/** Clear the guard. Call after an explicit, visible sign-in succeeds, so a
 *  later session-ended event is not silenced by a guard left over from a
 *  previous, failed attempt. */
export function resetSilentReauthGuard(storage: GuardStorage = defaultStorage()): void {
  storage.removeItem(SILENT_REAUTH_GUARD_KEY)
}

export interface CreateCodeExchangeOptions {
  tokenEndpoint: string
  clientId: string
  fetchImpl?: typeof fetch
}

/** The default `exchangeCode`: an RFC 6749 §4.1.3 authorization_code grant,
 *  form encoded. Resolves to null on anything that is not a usable token
 *  set — an authorization code is single-use, so there is nothing to retry. */
export function createCodeExchange(
  options: CreateCodeExchangeOptions,
): (code: string, redirectUri: string) => Promise<Tokens | null> {
  const doFetch = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args))
  return async (code, redirectUri) => {
    const response = await doFetch(options.tokenEndpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: options.clientId,
      }).toString(),
      credentials: "omit",
    })
    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      body = null
    }
    if (response.status < 200 || response.status >= 300) return null
    return tokensFromResponse(body, "", Date.now())
  }
}

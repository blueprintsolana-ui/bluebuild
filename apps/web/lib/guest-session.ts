/**
 * Guest sessions: people can make designs before signing in. The browser keeps
 * a random token that the backend treats as the guest's identity; after signing
 * in, the token is handed over once so the guest's designs move to the account.
 */
import { webConfig } from "./config";

const GUEST_TOKEN_KEY = "bluebuild:guest-token";

let memoryToken: string | null = null;

function newGuestToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return `bbguest_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** The token saved in this browser, if a guest session was ever started. */
export function storedGuestToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(GUEST_TOKEN_KEY) || memoryToken;
  } catch {
    return memoryToken;
  }
}

/** This browser's guest token, made on first use. */
export function guestToken(): string {
  const existing = storedGuestToken();
  if (existing) return existing;
  memoryToken = newGuestToken();
  try {
    window.localStorage.setItem(GUEST_TOKEN_KEY, memoryToken);
  } catch {
    // Private windows can block storage; the token then lasts for this page visit.
  }
  return memoryToken;
}

export function forgetGuestToken() {
  memoryToken = null;
  try {
    window.localStorage.removeItem(GUEST_TOKEN_KEY);
  } catch {
    // Nothing stored to remove.
  }
}

function apiUrl(): string {
  const trimmed = (webConfig.apiBaseUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) return "/api";
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}

/**
 * Move the guest's designs into the signed-in account. Resolves true when the
 * token is finished with (moved, or rejected as invalid) and can be forgotten.
 */
export async function claimGuestDesigns(token: string, accountToken: string | null): Promise<boolean> {
  if (!accountToken) return false;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${apiUrl()}/bluebuild/claim-guest`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accountToken}` },
      body: JSON.stringify({ guest_token: token }),
      signal: controller.signal,
    });
    return res.ok || res.status === 400 || res.status === 422;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

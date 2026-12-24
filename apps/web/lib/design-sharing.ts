/** "Public or private?" choice for a finished design (see apps/api/bluebuild_sharing.py). */
import { launchpadApiUrl } from "./launchpad";

export type DesignVisibility = "public" | "private";

export type DesignSharing = {
  visibility: DesignVisibility;
  decided: boolean;
  consider_funding: boolean;
};

export type FundingItem = {
  project_id: string;
  title: string;
  prompt: string;
  owner_user_id: string;
  decided_at: string;
};

/** Designs whose question was closed in this browser; they stay private. */
const CLOSED_KEY = "bluebuild:sharing-closed";
/** A guest picked "public" and was sent to sign in; finished once they're back. */
const PENDING_KEY = "bluebuild:pending-share";
const PENDING_MAX_AGE_MS = 30 * 60 * 1000;

export async function request<T>(path: string, init: RequestInit, token: string | null): Promise<T> {
  const response = await fetch(`${launchpadApiUrl()}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof body?.detail === "string" ? body.detail : "Something went wrong. Please try again.");
  }
  return body as T;
}

export function fetchDesignSharing(projectId: string, token: string | null) {
  return request<DesignSharing>(`/bluebuild/sharing/${encodeURIComponent(projectId)}`, {}, token);
}

export function saveDesignSharing(projectId: string, visibility: DesignVisibility, considerFunding: boolean, token: string | null) {
  return request<DesignSharing>(
    `/bluebuild/sharing/${encodeURIComponent(projectId)}`,
    { method: "PUT", body: JSON.stringify({ visibility, consider_funding: considerFunding }) },
    token,
  );
}

export function fetchFundingList(token: string | null) {
  return request<{ items: FundingItem[] }>("/bluebuild/funding", {}, token);
}

function readJson(key: string): any {
  try {
    return JSON.parse(window.localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be blocked; the question may then be asked again.
  }
}

export function sharingClosedHere(projectId: string): boolean {
  const closed = readJson(CLOSED_KEY);
  return Array.isArray(closed) && closed.includes(projectId);
}

export function closeSharingHere(projectId: string) {
  const closed = readJson(CLOSED_KEY);
  const others = Array.isArray(closed) ? closed.filter((id) => id !== projectId) : [];
  writeJson(CLOSED_KEY, [...others, projectId].slice(-200));
}

export function rememberPendingShare(projectId: string, considerFunding: boolean) {
  writeJson(PENDING_KEY, { projectId, considerFunding, at: Date.now() });
}

/** Take the unfinished "make it public" choice for this design, if there is a recent one. */
export function takePendingShare(projectId: string): { considerFunding: boolean } | null {
  const pending = readJson(PENDING_KEY);
  if (!pending || pending.projectId !== projectId) return null;
  writeJson(PENDING_KEY, null);
  return Date.now() - Number(pending.at) < PENDING_MAX_AGE_MS ? { considerFunding: pending.considerFunding === true } : null;
}

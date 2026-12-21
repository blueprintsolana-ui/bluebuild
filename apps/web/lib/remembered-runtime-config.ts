/**
 * The last settings the server sent this browser. The chat opens from them right
 * away and refreshes in the background, so nobody waits for a server waking up.
 * The settings contract never contains keys or other secrets.
 */
import type { RuntimeConfigContract } from "./config";

const STORAGE_KEY = "bluebuild:runtime-config";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function rememberedRuntimeConfig(identityKey: string): RuntimeConfigContract | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    if (saved?.identityKey !== identityKey || !(Date.now() - saved.savedAt < MAX_AGE_MS)) return null;
    const config = saved.config;
    return config?.generation && config.images && config.workflow && config.provider_setup ? config : null;
  } catch {
    return null;
  }
}

export function rememberRuntimeConfig(identityKey: string, config: RuntimeConfigContract) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ identityKey, savedAt: Date.now(), config }));
  } catch {
    // Storage can be blocked or full; the next visit just loads normally.
  }
}

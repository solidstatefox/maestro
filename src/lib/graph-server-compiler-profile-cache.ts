import type { GraphServerCompilerProfile } from "./sparql-fragment-factories";

const profiles = new Map<string, GraphServerCompilerProfile>();
const listeners = new Set<() => void>();
let revision = 0;
function publish(): void { revision += 1; for (const listener of listeners) listener(); }
export function subscribeGraphServerCompilerProfileCache(listener: () => void): () => void {
  listeners.add(listener); return () => listeners.delete(listener);
}
export function getGraphServerCompilerProfileRevision(): number { return revision; }

export function rememberGraphServerCompilerProfile(profile: GraphServerCompilerProfile): void {
  if (!profile.endpoint.trim() || !profile.software.product.trim()) return;
  const key = profile.endpoint.trim();
  const previous = profiles.get(key);
  if (previous && JSON.stringify(previous) === JSON.stringify(profile)) return;
  profiles.set(key, profile); publish();
}

export function getCachedGraphServerCompilerProfile(endpoint: string): GraphServerCompilerProfile | null {
  return profiles.get(endpoint.trim()) ?? null;
}

/** Withdraw a previously verified profile while its source is being rechecked. */
export function forgetGraphServerCompilerProfile(endpoint: string): void {
  if (profiles.delete(endpoint.trim())) publish();
}

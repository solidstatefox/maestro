import type { GraphServerCompilerProfile } from "./sparql-fragment-factories";

const profiles = new Map<string, GraphServerCompilerProfile>();

export function rememberGraphServerCompilerProfile(profile: GraphServerCompilerProfile): void {
  if (!profile.endpoint.trim() || !profile.software.product.trim()) return;
  profiles.set(profile.endpoint.trim(), profile);
}

export function getCachedGraphServerCompilerProfile(endpoint: string): GraphServerCompilerProfile | null {
  return profiles.get(endpoint.trim()) ?? null;
}

/** Withdraw a previously verified profile while its source is being rechecked. */
export function forgetGraphServerCompilerProfile(endpoint: string): void {
  profiles.delete(endpoint.trim());
}

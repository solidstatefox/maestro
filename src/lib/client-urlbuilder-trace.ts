"use client";

export type UrlBuilderRequestTrace = {
  source: "network" | "cache";
  url?: string;
};

let latest: UrlBuilderRequestTrace | null = null;
const listeners = new Set<(trace: UrlBuilderRequestTrace | null) => void>();

export function publishUrlBuilderRequest(trace: UrlBuilderRequestTrace): void {
  latest = trace;
  for (const listener of listeners) listener(latest);
}

export function getUrlBuilderRequest(): UrlBuilderRequestTrace | null {
  return latest;
}

export function clearUrlBuilderRequest(): void {
  latest = null;
  for (const listener of listeners) listener(null);
}

export function subscribeUrlBuilderRequest(listener: (trace: UrlBuilderRequestTrace | null) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

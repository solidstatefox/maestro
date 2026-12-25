export type ProviderInspectorQuery = {
  id: string;
  label: string;
  kind: "fct" | "sparql";
  query: string;
  addr?: string;
  sequence: number;
};

const queriesByComponent = new Map<string, ProviderInspectorQuery[]>();
const listenersByComponent = new Map<string, Set<(queries: readonly ProviderInspectorQuery[]) => void>>();

function publish(componentUrn: string) {
  const snapshot = queriesByComponent.get(componentUrn) ?? [];
  for (const listener of listenersByComponent.get(componentUrn) ?? []) listener(snapshot);
}

export function registerProviderInspectorQuery(
  componentUrn: string,
  query: ProviderInspectorQuery,
): void {
  if (!componentUrn || !query.query.trim()) return;
  const current = queriesByComponent.get(componentUrn) ?? [];
  if (current.some(item => item.id === query.id)) return;
  queriesByComponent.set(componentUrn, [...current, query]);
  publish(componentUrn);
}

export function getProviderInspectorQueries(componentUrn: string): readonly ProviderInspectorQuery[] {
  return queriesByComponent.get(componentUrn) ?? [];
}

export function subscribeProviderInspectorQueries(
  componentUrn: string,
  listener: (queries: readonly ProviderInspectorQuery[]) => void,
): () => void {
  const listeners = listenersByComponent.get(componentUrn) ?? new Set();
  listeners.add(listener);
  listenersByComponent.set(componentUrn, listeners);
  listener(getProviderInspectorQueries(componentUrn));
  return () => {
    listeners.delete(listener);
    if (!listeners.size) listenersByComponent.delete(componentUrn);
  };
}

export function clearProviderInspectorQueries(componentUrn: string): void {
  queriesByComponent.delete(componentUrn);
  publish(componentUrn);
}

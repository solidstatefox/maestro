export type ProviderXsltSparqlQuery = {
  id: string;
  label: string;
  query: string;
  addr?: string;
  sequence: number;
};

const queriesByComponent = new Map<string, ProviderXsltSparqlQuery[]>();
const listenersByComponent = new Map<string, Set<(queries: readonly ProviderXsltSparqlQuery[]) => void>>();

function publish(componentUrn: string) {
  const snapshot = queriesByComponent.get(componentUrn) ?? [];
  for (const listener of listenersByComponent.get(componentUrn) ?? []) listener(snapshot);
}

export function registerProviderXsltSparqlQuery(
  componentUrn: string,
  query: ProviderXsltSparqlQuery,
): void {
  if (!componentUrn || !query.query.trim()) return;
  const current = queriesByComponent.get(componentUrn) ?? [];
  if (current.some(item => item.id === query.id)) return;
  queriesByComponent.set(componentUrn, [...current, query]);
  publish(componentUrn);
}

export function getProviderXsltSparqlQueries(componentUrn: string): readonly ProviderXsltSparqlQuery[] {
  return queriesByComponent.get(componentUrn) ?? [];
}

export function subscribeProviderXsltSparqlQueries(
  componentUrn: string,
  listener: (queries: readonly ProviderXsltSparqlQuery[]) => void,
): () => void {
  const listeners = listenersByComponent.get(componentUrn) ?? new Set();
  listeners.add(listener);
  listenersByComponent.set(componentUrn, listeners);
  listener(getProviderXsltSparqlQueries(componentUrn));
  return () => {
    listeners.delete(listener);
    if (!listeners.size) listenersByComponent.delete(componentUrn);
  };
}

export function clearProviderXsltSparqlQueries(componentUrn: string): void {
  queriesByComponent.delete(componentUrn);
  publish(componentUrn);
}

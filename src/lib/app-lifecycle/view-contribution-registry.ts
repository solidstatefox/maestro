/**
 * Query-scoped Whiteboard registry for View contributions.
 *
 * This is a projection of capabilities discovered and validated by their
 * owning lifecycle actors; it is not a second approval or execution authority.
 * Every registration is tagged with the query generation that discovered it.
 */
export type ViewContributionKind =
  | "perspective" | "category" | "sunburst" | "policy" | "provider" | "graph";

export type ViewContribution = {
  id: string;
  label: string;
  kind: ViewContributionKind;
  source: string;
  queryKey: string;
  /** True only after the owning discovery/approval lifecycle says it is usable. */
  available: boolean;
  /** Optional UI action; execution remains owned by the contributing feature. */
  activate?: () => void;
  metadata?: Readonly<Record<string, unknown>>;
};

export type ViewContributionSnapshot = Readonly<{
  queryKey: string;
  generation: number;
  contributions: readonly ViewContribution[];
}>;

export type ViewContributionRegistration = Pick<
  ViewContribution, "id" | "label" | "kind" | "source" | "available"
> & Partial<Pick<ViewContribution, "activate" | "metadata">>;

export function createViewContributionRegistry(initialQueryKey = "") {
  let queryKey = initialQueryKey;
  let generation = 0;
  let entries = new Map<string, ViewContribution>();
  let snapshot: ViewContributionSnapshot = Object.freeze({
    queryKey, generation, contributions: Object.freeze([]),
  });
  const listeners = new Set<() => void>();

  const publish = () => {
    snapshot = Object.freeze({
      queryKey,
      generation,
      contributions: Object.freeze([...entries.values()]),
    });
    for (const listener of listeners) listener();
  };

  return {
    /** A new query invalidates every prior contribution and every old lease. */
    beginQuery(nextQueryKey: string): number {
      if (nextQueryKey === queryKey) return generation;
      queryKey = nextQueryKey;
      generation += 1;
      entries = new Map();
      publish();
      return generation;
    },

    /** Register/update a contribution only for the current query generation. */
    register(
      registration: ViewContributionRegistration,
      scope: { queryKey: string; generation: number },
    ): (() => void) | null {
      if (scope.queryKey !== queryKey || scope.generation !== generation) return null;
      if (!registration.id.trim() || !registration.label.trim() || !registration.source.trim()) {
        throw new Error("A View contribution requires stable id, label, and source values.");
      }
      const key = registration.id;
      entries.set(key, { ...registration, queryKey });
      publish();
      // The lease cannot unregister a replacement registration or a later query.
      const registered = entries.get(key);
      return () => {
        if (scope.queryKey !== queryKey || scope.generation !== generation) return;
        if (entries.get(key) !== registered) return;
        entries.delete(key);
        publish();
      };
    },

    update(
      id: string,
      patch: Partial<Pick<ViewContribution, "label" | "available" | "activate" | "metadata">>,
      scope: { queryKey: string; generation: number },
    ): boolean {
      if (scope.queryKey !== queryKey || scope.generation !== generation) return false;
      const current = entries.get(id);
      if (!current) return false;
      entries.set(id, { ...current, ...patch });
      publish();
      return true;
    },

    unregister(id: string, scope: { queryKey: string; generation: number }): boolean {
      if (scope.queryKey !== queryKey || scope.generation !== generation || !entries.has(id)) return false;
      entries.delete(id);
      publish();
      return true;
    },

    getSnapshot: (): ViewContributionSnapshot => snapshot,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

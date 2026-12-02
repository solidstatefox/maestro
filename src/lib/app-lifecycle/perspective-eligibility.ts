import type { DiscoveredViewProvider } from "../personal-sparql-reads";

/** Discovery evidence is deliberately not the lifetime of an approved runtime.
 * An immutable scope includes the exact query, account, policy and History visit.
 * Only positive results for that scope can be retained during revalidation. */
export type PerspectiveEligibility = Readonly<{ scope: string; items: readonly DiscoveredViewProvider[] }>;
export const emptyPerspectiveEligibility = (): PerspectiveEligibility => ({scope:"",items:[]});
export const positiveDiscovery = (phase: string) => phase === "ready" || phase === "partial";
export const pendingDiscovery = (phase: string) => ["loading", "waiting", "inactive"].includes(phase);
export function perspectiveDiscoveryScope(key: string): string {
  try { const [scope] = JSON.parse(key); return typeof scope === "string" ? scope : ""; }
  catch { return ""; }
}
/** Presentation captions and matched class evidence cannot restart scripts. All
 * executable inputs, furniture declarations and provider identity can. */
export function perspectiveImplementationKey(p: DiscoveredViewProvider): string {
  return JSON.stringify([p.uri,p.template,p.stylesheet,p.shapeUri??"",p.queryStylesheet??"",p.resultStylesheet??"",p.paletteStylesheet??"",p.furniture??"",p.editorTab??"",p.execution??"",[...new Set(p.acceptedClasses??[])].sort(),[...new Set(p.endpointDiscoveryQueries??[])].sort()]);
}
export function reconcilePerspectiveEligibility(previous: PerspectiveEligibility, input: {
  scope: string; authorizedContext: boolean; current: boolean; phase: string; items: readonly DiscoveredViewProvider[];
}): PerspectiveEligibility {
  if (!input.authorizedContext || !input.scope) return emptyPerspectiveEligibility();
  const retained = previous.scope === input.scope ? previous.items : [];
  if (input.current && positiveDiscovery(input.phase)) {
    const incoming = new Map(input.items.map(p=>[p.uri,p]));
    // Preserve order of existing buttons. A completed negative result removes
    // an omitted provider; a partial result only authorizes its positive items.
    const items = retained.flatMap(p=>{const next=incoming.get(p.uri);incoming.delete(p.uri);return next?[next]:[];});
    return {scope:input.scope,items:[...items,...incoming.values()]};
  }
  if (!input.current || pendingDiscovery(input.phase)) return {scope:input.scope,items:retained};
  return {scope:input.scope,items:[]};
}

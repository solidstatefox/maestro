import { parseFctAuthoringTree } from "./fct-query-clone";
import { activeTransportedFacets } from "./fct-facet-alias";
import type { FctQueryNode } from "./fct-query-api";

export type RecordFacetProjectionStep = { iri: string; direction: "forward" | "reverse" };
export type RecordFacetProjectionPath = { path: RecordFacetProjectionStep[] };

/** Project the live view carrier's in-scope relationships for the Record funnel.
 * Transported <a> aliases are resolved to their original relationship paths;
 * they are never treated as ordinary predicates or silently discarded. */
export function recordFacetProjectionFromQuery(queryXml: string): RecordFacetProjectionPath[] {
  const tree = parseFctAuthoringTree(queryXml);
  const findScope = (nodes: FctQueryNode[]): FctQueryNode[] | null => {
    if (nodes.some(node => node.name === "view")) return nodes;
    for (const node of nodes) {
      if (node.children.some(child => child.name === "view")) return nodes;
      const nested = findScope(node.children);
      if (nested) return nested;
    }
    return null;
  };
  const siblings = findScope(tree.children) ?? [];
  const direct = siblings.flatMap(node =>
    (node.name === "property" || node.name === "property-of") && node.attributes.iri
      ? [{ path: [{ iri: node.attributes.iri, direction: node.name === "property" ? "forward" as const : "reverse" as const }] }]
      : []);
  const aliases = activeTransportedFacets(tree).filter(alias => alias.descendant).map(alias => ({
    path: alias.path.map(step => ({ iri: step.iri, direction: step.direction })),
  }));
  const unique = new Map<string, RecordFacetProjectionPath>();
  for (const item of [...direct, ...aliases]) {
    if (!item.path.length || item.path.length > 12 || item.path.some(step => !step.iri)) continue;
    unique.set(JSON.stringify(item.path), item);
  }
  return [...unique.values()].slice(0, 100);
}

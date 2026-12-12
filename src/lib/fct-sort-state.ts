import type { FctQueryNode } from "./fct-query";

/** A root navigation starts a new population and must not inherit a sort key
 * that referenced a node from the previous query tree. */
export function clearFctSortAttributes(node: FctQueryNode): FctQueryNode {
  const attributes = { ...node.attributes };
  delete attributes["sort-asc"];
  delete attributes["sort-desc"];
  return { ...node, attributes };
}

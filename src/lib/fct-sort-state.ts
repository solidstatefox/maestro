/** A root navigation starts a new population and must not inherit a sort key
 * that referenced a node from the previous query tree. */
export function clearFctSortAttributes<T extends { attributes: Record<string, string> }>(node: T): T {
  const attributes = { ...node.attributes };
  delete attributes["sort-asc"];
  delete attributes["sort-desc"];
  return { ...node, attributes };
}

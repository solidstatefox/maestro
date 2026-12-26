/** One parent-indexed FCT path resolver for the query tree and XML compiler.
 * Node identity is an FCT query ID, never a positional SPARQL alias.
 * Index once, then follow parents from the referenced node to the focus.
 */
export type FctPathNode<T> = { children: T[]; name?: string; id?: string; attributes: Record<string, string> };
export type FctPathHop = { id: string; iri: string; direction: "forward" | "reverse";
  /** Set on every hop of a non-descendant reference: the node whose binding is read. */
  ref?: string };
export type FctPathIndex<T extends FctPathNode<T>> = {
  byId: Map<string, T>;
  parents: Map<T, T | null>;
};
export function indexFctPaths<T extends FctPathNode<T>>(root: T): FctPathIndex<T> {
  const byId = new Map<string, T>();
  const parents = new Map<T, T | null>();
  const visit = (node: T, parent: T | null) => {
    if (parents.has(node)) throw new Error("FCT query graph is not a tree.");
    parents.set(node, parent);
    const id = node.id || node.attributes.id;
    if (id) {
      if (byId.has(id)) throw new Error(`Duplicate FCT query-tree ID: ${id}`);
      byId.set(id, node);
    }
    for (const child of node.children) visit(child, node);
  };
  visit(root, null);
  return { byId, parents };
}
/** Resolve href by walking *up* from its target to its focus (O(depth)).
 * The returned path is focus-to-target and includes per-hop direction.
 */
export function getPath<T extends FctPathNode<T>>(
  index: FctPathIndex<T>, focus: T, href: string,
): { target: T; path: FctPathHop[] } | null {
  const target = index.byId.get(href);
  if (!target) return null;
  const reversed: FctPathHop[] = [];
  let node: T | null | undefined = target;
  while (node && node !== focus) {
    if (node.name !== "property" && node.name !== "property-of") return null;
    const iri = node.attributes.iri ?? "";
    if (!iri) return null;
    reversed.push({ id: node.id || node.attributes.id || "", iri,
      direction: node.name === "property" ? "forward" : "reverse" });
    node = index.parents.get(node);
  }
  return node === focus && reversed.length ? { target, path: reversed.reverse() } : null;
}

/** Direction of travel between any two nodes: up to the common ancestor, then down.
 * An upward hop traverses its edge backwards, so its direction is inverted. */
export function getReferencePath<T extends FctPathNode<T>>(
  index: FctPathIndex<T>, from: T, href: string,
): { target: T; path: FctPathHop[]; up: T[]; down: T[] } | null {
  const target = index.byId.get(href);
  if (!target || target === from) return null;
  const chain = (start: T): T[] => {
    const nodes: T[] = [];
    for (let node: T | null | undefined = start; node; node = index.parents.get(node)) nodes.push(node);
    return nodes;
  };
  const fromChain = chain(from), targetChain = chain(target);
  const common = fromChain.find(node => targetChain.includes(node));
  if (!common) return null;
  const climbed = fromChain.slice(0, fromChain.indexOf(common));
  const down = targetChain.slice(0, targetChain.indexOf(common)).reverse();
  const hop = (node: T, upward: boolean): FctPathHop | null => {
    const iri = node.attributes.iri;
    if ((node.name !== "property" && node.name !== "property-of") || !iri) return null;
    return { id: node.id || node.attributes.id || "", iri,
      direction: (node.name === "property") !== upward ? "forward" : "reverse" };
  };
  const hops = [...climbed.map(node => hop(node, true)), ...down.map(node => hop(node, false))];
  if (!hops.length || hops.some(item => !item)) return null;
  // `up` lists the nodes reached while climbing; `down` those reached descending.
  return { target, path: hops as FctPathHop[], up: fromChain.slice(1, climbed.length + 1), down };
}

import type { FctQueryTree } from "./fct-query";
import { requireFctExecutionAddress } from "./fct-execution-address";

/** Consumers declare root-document dependencies; the compiler stays unaware
 * of the feature that needs them. */
export type FctQueryDependencyRequirements = Readonly<{
  rootAttributes?: Readonly<Record<string, string>>;
  namespaces?: Readonly<Record<string, string>>;
}>;

const validName = /^[A-Za-z_][A-Za-z0-9._-]*$/;
const validNamespace = /^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^`\\]+$/;

export function mergeFctQueryDependencyRequirements(
  ...requirements: readonly FctQueryDependencyRequirements[]
): FctQueryDependencyRequirements {
  const rootAttributes: Record<string, string> = Object.create(null);
  const namespaces: Record<string, string> = Object.create(null);
  for (const requirement of requirements) {
    for (const [name, value] of Object.entries(requirement.rootAttributes ?? {})) {
      if (!name || name === "id" || name === "graph" || name.startsWith("xmlns:") || !value.trim())
        throw new Error(`Invalid query dependency root attribute: ${name}`);
      if (name === "aux-addr") requireFctExecutionAddress(value);
      const prior = rootAttributes[name];
      if (prior !== undefined && prior !== value)
        throw new Error(`Conflicting query dependency for root attribute ${name}`);
      rootAttributes[name] = value;
    }
    for (const [prefix, namespace] of Object.entries(requirement.namespaces ?? {})) {
      if (!validName.test(prefix) || prefix === "xml" || prefix === "xmlns" || !validNamespace.test(namespace))
        throw new Error(`Invalid query dependency namespace ${prefix}`);
      const prior = namespaces[prefix];
      if (prior !== undefined && prior !== namespace)
        throw new Error(`Conflicting query dependency namespace ${prefix}`);
      namespaces[prefix] = namespace;
    }
  }
  return Object.freeze({
    ...(Object.keys(rootAttributes).length ? { rootAttributes: Object.freeze(rootAttributes) } : {}),
    ...(Object.keys(namespaces).length ? { namespaces: Object.freeze(namespaces) } : {}),
  });
}

/** Apply dependency requirements without silently overwriting query metadata. */
export function applyFctQueryDependencyRequirements(
  tree: FctQueryTree,
  requirements: FctQueryDependencyRequirements = {},
): FctQueryTree {
  const merged = mergeFctQueryDependencyRequirements(requirements);
  const attributes = { ...tree.attributes };
  for (const [name, value] of Object.entries(merged.rootAttributes ?? {})) {
    if (attributes[name] !== undefined && attributes[name] !== value)
      throw new Error(`Query dependency conflicts with existing @${name}`);
    attributes[name] = value;
  }
  for (const [prefix, namespace] of Object.entries(merged.namespaces ?? {})) {
    const name = `xmlns:${prefix}`;
    if (attributes[name] !== undefined && attributes[name] !== namespace)
      throw new Error(`Query dependency conflicts with existing ${name}`);
    attributes[name] = namespace;
  }
  if (attributes["aux-addr"] !== undefined) requireFctExecutionAddress(attributes["aux-addr"]);
  return { ...tree, attributes };
}

/** Expand a QName using the namespace declarations on the query root. */
export function resolveFctQueryQualifiedName(tree: FctQueryTree, reference: string): string {
  const match = /^([A-Za-z_][A-Za-z0-9._-]*):([A-Za-z_][A-Za-z0-9._-]*)$/.exec(reference);
  if (!match) throw new Error(`Invalid qualified definition reference: ${reference}`);
  const namespace = tree.attributes[`xmlns:${match[1]}`];
  if (!namespace) throw new Error(`Undeclared query namespace prefix: ${match[1]}`);
  return namespace + match[2];
}

/** aux-addr is authoritative for auxiliary definitions; no primary-address fallback. */
export function requireFctQueryAuxiliaryAddress(tree: FctQueryTree): string {
  const address = tree.attributes["aux-addr"];
  if (!address) throw new Error("Query requires an auxiliary definition graph, but @aux-addr is missing.");
  requireFctExecutionAddress(address);
  return address;
}

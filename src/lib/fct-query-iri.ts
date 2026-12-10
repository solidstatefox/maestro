import { createFctIriContext, type FctIriContext } from "./fct-iri";
import type { FctQueryNode, FctQueryTree } from "./fct-query";

export type FctQueryIriApi = Readonly<{
  expand(value: string, nodeId?: string): string;
  equals(left: string, right: string, leftNodeId?: string, rightNodeId?: string): boolean;
  expandAttributes(elementNames: readonly string[], attributeName?: string): FctQueryTree;
}>;

function namespaceDeclarations(attributes: Readonly<Record<string, string>>): Record<string, string> {
  const declarations: Record<string, string> = {};
  for (const [name, value] of Object.entries(attributes)) {
    const match = /^xmlns:([A-Za-z_][A-Za-z0-9_.-]*)$/.exec(name);
    if (match && value) declarations[match[1]] = value;
  }
  return declarations;
}

/** Namespace scope is inherited from <query> and then shadowed by declarations
 * on each descendant, exactly as it is in an XML DOM. */
export function createFctQueryIriApi(tree: FctQueryTree): FctQueryIriApi {
  const context: FctIriContext = createFctIriContext(namespaceDeclarations(tree.attributes));
  const scopes = new Map<string, Readonly<Record<string, string>>>();
  const visit = (
    nodes: readonly FctQueryNode[],
    inherited: Readonly<Record<string, string>>,
  ): void => {
    for (const node of nodes) {
      const scope = { ...inherited, ...namespaceDeclarations(node.attributes) };
      scopes.set(node.id, scope);
      visit(node.children, scope);
    }
  };
  visit(tree.children, namespaceDeclarations(tree.attributes));
  const scopeAt = (nodeId?: string) => nodeId ? scopes.get(nodeId) : undefined;

  return Object.freeze({
    expand(value: string, nodeId?: string) {
      return context.expand(value, scopeAt(nodeId));
    },
    equals(left: string, right: string, leftNodeId?: string, rightNodeId?: string) {
      return context.equals(left, right, scopeAt(leftNodeId), scopeAt(rightNodeId));
    },
    expandAttributes(elementNames: readonly string[], attributeName = "iri") {
      const targets = new Set(elementNames);
      const expandNodes = (
        nodes: readonly FctQueryNode[],
        inherited: Readonly<Record<string, string>>,
      ): FctQueryNode[] => nodes.map(node => {
        const scope = { ...inherited, ...namespaceDeclarations(node.attributes) };
        const attributes = { ...node.attributes };
        if (targets.has(node.name) && attributes[attributeName] !== undefined) {
          attributes[attributeName] = context.expand(attributes[attributeName], scope);
        }
        return { ...node, attributes, children: expandNodes(node.children, scope) };
      });
      return {
        ...tree,
        attributes: { ...tree.attributes },
        children: expandNodes(tree.children, namespaceDeclarations(tree.attributes)),
      };
    },
  });
}

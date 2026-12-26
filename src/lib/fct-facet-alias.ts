"use client";

import type { FctQueryTree, FctQueryNode } from "./fct-query-api";
import { getReferencePath, indexFctPaths, type FctPathHop } from "./fct-get-path";

export type TransportedFacet = {
  /** Stable identity of this <a>, independent of repeated predicate IRIs. */
  id: string;
  /** Exact descendant relationship being transported. */
  href: string;
  /** The selected strict ancestor owning <a>, including the query root. */
  parentId: string;
  target: FctQueryNode;
  /** False for ancestor, sibling and cousin references. */
  descendant: boolean;
  /** The relationship chain travelled from owner to target, not a new synthetic predicate. */
  path: FctPathHop[];
};

/** Compare stable anchor identity, never freshly allocated getPath hop objects. */
export function sameTransportedFacetIdentity(a: TransportedFacet | undefined, b: TransportedFacet | undefined): boolean {
  if (!a || !b) return a === b;
  return a.id === b.id && a.href === b.href && a.parentId === b.parentId &&
    a.path.length === b.path.length && a.path.every((hop, index) => {
      const other = b.path[index];
      return hop.id === other.id && hop.iri === other.iri && hop.direction === other.direction;
    });
}

const isRelationship = (node: FctQueryNode) => node.name === "property" || node.name === "property-of";
const hasView = (node: FctQueryNode) => node.name === "view" || node.children.some(hasView);

/** An FCT focus is the immediate parent of the authoritative <view>. */
function activeCarrier(tree: FctQueryTree): FctQueryTree | FctQueryNode | null {
  const find = (parent: FctQueryTree | FctQueryNode): FctQueryTree | FctQueryNode | null => {
    if (parent.children.some(node => node.name === "view")) return parent;
    for (const child of parent.children) {
      if (!hasView(child)) continue;
      const located = find(child);
      if (located) return located;
    }
    return null;
  };
  return find(tree);
}

export type TransportedTone = "focus" | "up" | "down";

export const transportedToneClass: Record<TransportedTone, string> = {
  focus: "!bg-emerald-100/80 !text-emerald-900 dark:!bg-emerald-950/55 dark:!text-emerald-100",
  up: "!bg-red-100/80 !text-red-900 dark:!bg-red-950/55 dark:!text-red-100",
  down: "!bg-violet-100/80 !text-violet-900 dark:!bg-violet-950/55 dark:!text-violet-100",
};

/** Preview from the live focus to any node that can own an <a>. Climbing nodes
 * are "up" (red), descending nodes "down" (violet), and the focus stays green. */
export function transportedAnchorPath(tree: FctQueryTree, ownerId: string):
  { ids: string[]; path: TransportedFacet["path"]; tones: Map<string, TransportedTone> } | null {
  const focus = activeCarrier(tree);
  if (!focus || focus === tree || !isRelationship(focus as FctQueryNode)) return null;
  const index = indexFctPaths<FctQueryTree | FctQueryNode>(tree);
  const owner = ownerId === tree.attributes.id ? tree : index.byId.get(ownerId);
  if (!owner || (owner !== tree && !isRelationship(owner as FctQueryNode))) return null;
  const focusId = (focus as FctQueryNode).id;
  const travel = getReferencePath(index, focus, ownerId === tree.attributes.id ? tree.attributes.id ?? "" : ownerId);
  if (!travel) return null;
  const idOf = (node: FctQueryTree | FctQueryNode) => "id" in node ? node.id : node.attributes.id ?? "";
  const tones = new Map<string, TransportedTone>([[focusId, "focus"]]);
  for (const node of travel.up) tones.set(idOf(node), "up");
  for (const node of travel.down) tones.set(idOf(node), "down");
  const stored = getReferencePath(index, owner, focusId);
  return stored ? { ids: [...tones.keys()], path: stored.path, tones } : null;
}

/** An alias is a viewer-plane <a> child of its owner, with href naming any
 * other relationship node. Legacy sibling anchors are readable. */
export function resolveTransportedFacets(tree: FctQueryTree): TransportedFacet[] {
  const index = indexFctPaths<FctQueryTree | FctQueryNode>(tree);
  const results: TransportedFacet[] = [];
  const visit = (parent: FctQueryTree | FctQueryNode) => {
    for (const child of parent.children) {
      if (child.name === "a") {
        const href = child.attributes.href;
        const parentId = "id" in parent ? parent.id : parent.attributes.id;
        if (!href || href === parentId) continue;
        const resolved = getReferencePath(index, parent, href);
        if (resolved && isRelationship(resolved.target as FctQueryNode)) {
          const descendant = resolved.up.length === 0;
          results.push({ id: child.id, href, parentId, descendant, target: resolved.target as FctQueryNode,
            path: descendant ? resolved.path : resolved.path.map(hop => ({ ...hop, ref: href })) });
        }
      } else if (isRelationship(child)) visit(child);
    }
  };
  visit(tree);
  return results;
}

/** Toggle exactly this owner's alias, not a same-IRI neighbor. */
export function toggleTransportedAnchor(tree: FctQueryTree, ancestorId: string): FctQueryTree {
  if (!transportedAnchorPath(tree, ancestorId)) return tree;
  const focus = activeCarrier(tree) as FctQueryNode;
  const existing = resolveTransportedFacets(tree).find(item => item.parentId === ancestorId && item.href === focus.id);
  if (existing) {
    const prune = (nodes: FctQueryNode[]): FctQueryNode[] => nodes
      .filter(node => node.id !== existing.id)
      .map(node => ({ ...node, children: prune(node.children) }));
    return { ...tree, children: prune(tree.children) };
  }
  const anchor: FctQueryNode = {
    id: `transported-anchor-${ancestorId}-${focus.id}`,
    name: "a", attributes: { href: focus.id }, children: [],
  };
  if (ancestorId === tree.attributes.id) return { ...tree, children: [...tree.children, anchor] };
  const add = (nodes: FctQueryNode[]): FctQueryNode[] => nodes.map(node =>
    node.id === ancestorId && isRelationship(node)
      ? { ...node, children: [...node.children, anchor] }
      : { ...node, children: add(node.children) });
  return { ...tree, children: add(tree.children) };
}

/** The scope of an alias is the node which owns <a>, not the terminal value. */
export function activeTransportedFacets(tree: FctQueryTree): TransportedFacet[] {
  const carrier = activeCarrier(tree);
  if (!carrier) return [];
  const id = "id" in carrier ? carrier.id : carrier.attributes.id;
  return resolveTransportedFacets(tree).filter(alias => alias.parentId === id &&
    !["no", "false", "0"].includes((alias.target.attributes.isVisible ?? "true").trim().toLowerCase()));
}

"use client";
import {pruneUnusedAxes} from "./tensor/axis-authoring";

import { useMemo, useSyncExternalStore } from "react";
import { CURRENT_FCT_QUERY_VERSION } from "../constants";
import { mergeFctIdCounters, mergeFctNodeCounters, pureLetterRange, ensureFctQueryIds } from "./fct-node-identity";
import { cloneFctQueryTree } from "./fct-query-clone";
import { dependentFctNodeReferences, deletionReferenceId, FctNodeInUseError } from "./fct-value-references";
import { serializeFctQuery } from "./fct-query-serialize";
import { createFctQueryIriApi } from "./fct-query-iri";
export { serializeFctQuery } from "./fct-query-serialize";

export type FctNodeName = string;

export type FctUiResultSummary = {
  /** Display label of the first record returned by the active view. */
  label: string;
  /** Result-set count (ct) for that same view. */
  count: number | null;
  /**
   * Identity of the record the label came from. The next breadcrumb badge is
   * resolved from this record, so a whole badge chain describes one record path.
   */
  uri?: string;
  termType?: "uri" | "literal" | "bnode";
  zeroClasses?: boolean;
};

export type FctQueryNode = {
  id: string;
  /** Compatibility lookup for view, root search and facet controls; not an XML ID. */
  uiKey?: string;
  name: FctNodeName;
  attributes: Record<string, string>;
  text?: string;
  children: FctQueryNode[];
  /**
   * Ephemeral presentation metadata only. It is attached as a non-enumerable
   * property by the UI and must never become part of query serialization,
   * snapshots, clones, or query notifications.
   */
  uiResultSummary?: FctUiResultSummary;
};

/** A value binding as represented by the FCT <value> element.
 * `text` is the lexical value; metadata is preserved rather than inferred.
 * `attributes` allows schema-supported FCT value attributes beyond the common
 * datatype, xml:lang, and op fields.
 */
export type FctValue = {
  text: string;
  datatype?: string;
  lang?: string;
  op?: string;
  attributes?: Record<string, string>;
};

export type FctValueInput = string | FctValue;

export type FctQueryTree = {
  name: "query";
  attributes: Record<string, string>;
  children: FctQueryNode[];
  /** Ephemeral, non-enumerable UI metadata; never part of the FCT query. */
  uiResultSummary?: FctUiResultSummary;
};

export type FctQueryState = {
  /** The one authoritative query tree. */
  tree: FctQueryTree;

  /** Incremented after every state update. */
  revision: number;
};

const QUERY_NAMESPACE = "http://openlinksw.com/services/facets/1.0";
const RDFS_LABEL_URI = "http://www.w3.org/2000/01/rdf-schema#label";

function createInitialState(): FctQueryState {
  return {
    tree: ensureFctQueryIds({
      name: "query",
      attributes: {
        xmlns: QUERY_NAMESPACE,
        version: CURRENT_FCT_QUERY_VERSION,
        // Never assume a Virtuoso inference ruleset exists on every endpoint.
        inference: "",
        "same-as": "SAME_AS_OFF",
        ifp: "IFP_OFF",
        sponger: "off",
        "sponger-on": "describe",
      },
      children: [
        {
          id: "query-text",
          name: "text",
          attributes: { property: RDFS_LABEL_URI },
          text: "",
          children: [],
        },
        {
          id: "query-view",
          name: "view",
          attributes: {
            type: "text",
            limit: "30",
            offset: "0",
          },
          children: [],
        },
      ],
    }),
    revision: 0,
  };
}






/** Normalize a string or structured value into an FCT value node payload. */
function normalizeFctValue(value: FctValueInput): FctValue {
  return typeof value === "string" ? { text: value } : value;
}

function fctValueAttributes(value: FctValueInput, defaultDatatype?: string): Record<string, string> {
  const normalized = normalizeFctValue(value);
  const attributes = { ...(normalized.attributes ?? {}) };
  if (normalized.datatype !== undefined) attributes.datatype = normalized.datatype;
  else if (defaultDatatype !== undefined && attributes.datatype === undefined) attributes.datatype = defaultDatatype;
  if (normalized.lang !== undefined) attributes["xml:lang"] = normalized.lang;
  if (normalized.op !== undefined) attributes.op = normalized.op;
  return attributes;
}

function fctValueKey(value: FctValueInput): string {
  const normalized = normalizeFctValue(value);
  return JSON.stringify([
    normalized.text,
    normalized.datatype ?? normalized.attributes?.datatype ?? (typeof value === "string" ? "uri" : ""),
    normalized.lang ?? normalized.attributes?.["xml:lang"] ?? "",

    normalized.op ?? "",
    normalized.attributes ?? {},
  ]);
}

function addValue(id: string, value: FctValueInput, defaultDatatype?: string): FctQueryNode {
  const normalized = normalizeFctValue(value);
  return {
    id,
    name: "value",
    attributes: fctValueAttributes(value, defaultDatatype),
    text: normalized.text,
    children: [],
  };
}




type Listener = () => void;




/**
 * Attach a view to a relationship in a query snapshot without creating a
 * duplicate sibling relationship node. This is used by query-derived widgets
 * (such as Group by) that need an isolated query variant; lookup is restricted
 * to the exact sibling scope containing the view.
 */
export function attachViewToPropertyInQueryTree(
  sourceTree: FctQueryTree,
  iri: string,
  relationship: "property" | "property-of",
  view: FctQueryNode,
  relationshipId: string,
): FctQueryTree {
  // This query enumerates facet values, not result records. A text view also
  // projects search excerpts, which can repeat the same RDF value when it
  // matches multiple text fields. The list view projects only the target RDF
  // term and lets SPARQL DISTINCT remove join multiplicity at the query level.
  const leafView: FctQueryNode = {
    ...view,
    attributes: { ...view.attributes, type: "list", offset: "0" },
    children: [],
  };
  const attach = (nodes: FctQueryNode[]): FctQueryNode[] => {
    // View ownership is a structural FCT fact, never an @id convention.
    if (nodes.some(node => node.name === "view")) {
      const withoutView = nodes.filter(node => node.name !== "view");
      const existing = withoutView.find(node => node.name === relationship && node.attributes.iri === iri);
      if (existing) {
        return withoutView.map(node => node === existing
          ? { ...node, children: [...node.children.filter(child => child.name !== "view"), leafView] }
          : node);
      }
      return [...withoutView, {
        id: relationshipId,
        name: relationship,
        attributes: { iri },
        children: [leafView],
      }];
    }
    return nodes.map((node) => ({ ...node, children: attach(node.children) }));
  };
  return { ...sourceTree, attributes: { ...sourceTree.attributes }, children: attach(sourceTree.children) };
}

function cloneQueryTree(tree: FctQueryTree): FctQueryTree {
  return cloneFctQueryTree(tree, "exact");
}

function isValidQueryTree(tree: unknown): tree is FctQueryTree {
  if (!tree || typeof tree !== "object") return false;
  const candidate = tree as Partial<FctQueryTree>;
  return candidate.name === "query" &&
    !!candidate.attributes && typeof candidate.attributes === "object" &&
    Array.isArray(candidate.children);
}

function assertFctNodeCanBeDeleted(tree: FctQueryTree, nodeId: string): void {
  const xml = typeof DOMParser === "undefined" ? undefined
    : new DOMParser().parseFromString(serializeFctQuery(tree), "application/xml");
  if (xml?.documentElement.localName === "parsererror") throw new Error("Cannot inspect query dependencies: invalid FCT XML.");
  const dependents = dependentFctNodeReferences(tree, nodeId, xml);
  if (dependents.length) throw new FctNodeInUseError(nodeId, dependents);
}

function createQueryStore(initialTree?: FctQueryTree) {
  let state: FctQueryState = initialTree
    ? { tree: ensureFctQueryIds(cloneQueryTree(initialTree)), revision: 0 }
    : createInitialState();
  const listeners = new Set<Listener>();


  function notify() {
    for (const listener of listeners) {
      listener();
    }
  }

  function stripLegacyViewLanguage(nodes: FctQueryNode[]): FctQueryNode[] {
    return nodes.map(node => ({ ...node,
      attributes: node.name === "view"
        ? Object.fromEntries(Object.entries(node.attributes).filter(([key]) => key !== "indexLang"))
        : { ...node.attributes },
      children: stripLegacyViewLanguage(node.children),
    }));
  }

  function updateTree(
    update: (tree: FctQueryTree) => FctQueryTree,
  ) {
    const proposed = update(state.tree);
    const updated = { ...proposed, children: stripLegacyViewLanguage(proposed.children) };
    const nextTree = ensureFctQueryIds({
      ...updated,
      attributes: { ...updated.attributes,
        ctr: mergeFctNodeCounters(state.tree.attributes.ctr, updated.attributes.ctr, state.tree.attributes.version, updated.attributes.version),
        uctr: mergeFctIdCounters(state.tree.attributes.uctr, updated.attributes.uctr, "base36", pureLetterRange),
        rctr: mergeFctIdCounters(state.tree.attributes.rctr, updated.attributes.rctr, "base36"),
      },
    });
    state = {
      ...state,
      tree: nextTree,
      revision: state.revision + 1,
    };
    notify();
  }

  /** Replace the authoritative query with a validated snapshot, e.g. one restored from a share URL. */
  function replaceTree(tree: FctQueryTree) {
    if (!isValidQueryTree(tree)) throw new TypeError("Invalid FCT query tree");
    const clonedTree = ensureFctQueryIds({ ...cloneQueryTree(tree), children: stripLegacyViewLanguage(tree.children) });
    const rootUriValues = clonedTree.children.filter(
      (node) => node.name === "value" && node.attributes.datatype === "uri",
    );
    state = {
      tree: clonedTree,
      revision: state.revision + 1,
    };

    // Old shared URLs may contain duplicate or empty fixed-subject values.
    // Reconcile them through the same setValue API used by live edits.
    if (rootUriValues.length) {
      const selected = rootUriValues.find((node) => (node.uiKey === "query-uri-value" || node.id === "query-uri-value") && node.text?.trim())
        ?? rootUriValues.find((node) => node.text?.trim());
      setValue(
        null,
        selected?.text?.trim() ? [{ text: selected.text, datatype: "uri" }] : [],
        { replaceExisting: true, idPrefix: "query-uri-value" },
      );
      return;
    }
    notify();
  }

  /** Set/remove any query-root attribute without narrowing the XML schema. */
  function setQueryAttribute(name: string, value: string | null) {
    if (!name.trim()) return;
    updateTree((tree) => {
      const attributes = { ...tree.attributes };
      if (value === null) delete attributes[name];
      else attributes[name] = value;
      // The graphsite is encoded in the first portion of addr. Update both
      // together so clearing the field cannot leave a stale GRAPH restriction.
      if (name === "graph") {
        const address = attributes.addr ?? "";
        const separator = address.indexOf("@");
        if (separator >= 0) {
          attributes.addr = `${value?.trim() ?? ""}@${address.slice(separator + 1)}`;
        }
      }
      return { ...tree, attributes };
    });
  }

  /** Generic source-of-truth tree mutations for schema-supported FCT nodes. */
  function setNodeAttribute(nodeId: string, name: string, value: string | null) {
    if (!name.trim()) return;
    updateTree((tree) => {
      const target = findNodeInTree(tree, nodeId);
      if (!target || target.name === "value") return tree;
      return {
        ...tree,
        children: updateNodeRecursively(tree.children, nodeId, (node) => {
          const attributes = { ...node.attributes };
          if (value === null) delete attributes[name];
          else attributes[name] = value;
          return { ...node, attributes };
        }),
      };
    });
  }

  function setNodeText(nodeId: string, text: string | undefined) {
    updateTree((tree) => {
      const target = findNodeInTree(tree, nodeId);
      if (!target || target.name === "value") return tree;
      return { ...tree, children: updateNodeRecursively(tree.children, nodeId, (node) => ({ ...node, text })) };
    });
  }

  function insertNode(parentId: string | null, node: FctQueryNode, index?: number) {
    // Value nodes must be created through setValue so existence and scope are
    // resolved by one API instead of by each caller.
    if (node.name === "value") return;
    updateTree((tree) => {
      if (parentId && !findNodeInTree(tree, parentId)) return tree;
      const insert = (children: FctQueryNode[]) => {
        const next = [...children];
        const at = index === undefined ? next.length : Math.max(0, Math.min(next.length, Math.floor(index)));
        const clone = (item: FctQueryNode): FctQueryNode => ({
          ...item,
          attributes: { ...item.attributes },
          children: item.children.map(clone),
        });
        next.splice(at, 0, clone(node));
        return next;
      };
      return updateChildrenAtParent(tree, parentId, insert);
    });
  }

  /**
   * Set RDF value bindings in one exact scope. This is the only API operation
   * that creates value nodes; callers choose whether to replace the scope's
   * current bindings or merge distinct bindings into them.
   */
  function setValue(
    parentId: string | null,
    valuesInput: FctValueInput[],
    options: { replaceExisting?: boolean; idPrefix?: string } = {},
  ) {
    const idPrefix = options.idPrefix ?? "value";
    // A query-root value is the fixed subject, so the root scope can contain
    // at most one binding. For batch calls, the final value is the requested
    // state; property/property-of scopes may legitimately contain many values.
    const inputValues = parentId === null ? valuesInput.slice(-1) : valuesInput;
    const replaceExisting = parentId === null || options.replaceExisting === true;
    const uniqueValues = new Map<string, FctValueInput>();
    for (const value of inputValues) {
      const normalized = normalizeFctValue(value);
      if (!normalized.text.trim() && !(normalized.attributes?.rangeStart || normalized.attributes?.rangeEnd || normalized.attributes?.from || normalized.attributes?.fromView)) continue;
      uniqueValues.set(fctValueKey(value), value);
    }

    updateTree((tree) => {
      const parent = parentId === null ? null : findNodeInTree(tree, parentId);
      if (parentId !== null && !parent) return tree;
      const currentChildren = parent ? parent.children : tree.children;
      const existingValues = currentChildren.filter((node) => node.name === "value");
      // Preserve the node's allocated compact identity when a value survives a
      // merge or replacement. Only genuinely new bindings consume new IDs.
      const existingByValue = new Map(existingValues.map((node) => {
        const key = fctValueKey({
          text: node.text ?? "",
          datatype: node.attributes.datatype,
          lang: node.attributes["xml:lang"],
          op: node.attributes.op,
          attributes: Object.fromEntries(Object.entries(node.attributes).filter(([name]) =>
            !["datatype", "xml:lang", "op"].includes(name))),
        });
        return [key, node] as const;
      }));
      const retainedValues = replaceExisting
        ? []
        : existingValues.filter((node) => ![...uniqueValues.keys()].some((key) => existingByValue.get(key) === node));
      const nextValues = [
        ...retainedValues,
        ...[...uniqueValues.entries()]
          .filter(([key]) => replaceExisting || !existingByValue.has(key))
          .map(([key, value]) => {
            const prior = existingByValue.get(key);
            const next = addValue(
              (idPrefix === "query-uri-value" ? idPrefix : `${idPrefix}-${encodeURIComponent(key)}`),
              value,
              typeof value === "string" ? "uri" : undefined,
            );
            return prior ? { ...next, id: prior.id, uiKey: prior.uiKey, children: prior.children.filter(child => child.name !== "axis") } : next;
          }),
      ];
      const children = [
        ...currentChildren.filter((node) => node.name !== "value"),
        ...nextValues,
      ];
      if (parent) {
        return {
          ...tree,
          children: replaceNode(tree.children, parent.id, { ...parent, children }),
        };
      }
      return { ...tree, children };
    });
  }

  /** Edit exactly one <value> while preserving its ID and sibling bindings.
   * A null valueId inserts a new reference in the selected relationship.
   * FCT IDs remain allocated by the existing ensureFctQueryIds machinery. */
  function upsertValueBinding(parentId: string, valueId: string | null, value: FctValueInput) {
    updateTree((tree) => {
      const parent = findNodeInTree(tree, parentId);
      if (!parent || !["property", "property-of"].includes(parent.name)) return tree;
      const normalized = normalizeFctValue(value);
      const attributes = fctValueAttributes(value);
      if (!normalized.text.trim() && !attributes.from && !attributes.fromView &&
          attributes.rangeStart === undefined && attributes.rangeEnd === undefined) return tree;
      const replacement: FctQueryNode = {id: valueId ?? "", name:"value",
        attributes, text:normalized.text, children:[]};
      if (valueId && !parent.children.some(child => child.name === "value" && child.id === valueId)) return tree;
      return {...tree, children:updateNodeRecursively(tree.children,parentId,node => ({
        ...node,
        children:valueId
          ? node.children.map(child => child.id === valueId ? {...replacement,id:child.id,uiKey:child.uiKey,attributes:{...(child.attributes.uid?{uid:child.attributes.uid}:{}),...replacement.attributes},children:[]} : child)
          : [...node.children,replacement],
      }))};
    });
  }

  function replaceQueryNode(nodeId: string, replacement: FctQueryNode) {
    updateTree((tree) => {
      const target = findNodeInTree(tree, nodeId);
      if (!target || target.name === "value" || replacement.name === "value") return tree;
      const clone = (node: FctQueryNode): FctQueryNode => ({
        ...node,
        id: node.id,
        attributes: { ...node.attributes },
        children: node.name === "view" ? [] : node.children.map(clone),
      });
      const stableReplacement = clone({ ...replacement, id: target.id, uiKey: target.uiKey ?? replacement.uiKey });
      function replace(nodes: FctQueryNode[]): FctQueryNode[] {
        const target = nodes.find((node) => (node.id === nodeId || node.uiKey === nodeId));
        if (target) {
          return nodes.map((node) => (node.id === nodeId || node.uiKey === nodeId) ? stableReplacement : node);
        }
        return nodes.map((node) => ({ ...node, children: replace(node.children) }));
      }
      return { ...tree, children: replace(tree.children) };
    });
  }

  function removeQueryNode(nodeId: string) {
    updateTree((tree) => {
      const target = findNodeInTree(tree, nodeId);
      if (target) assertFctNodeCanBeDeleted(tree, target.id);
      if (!target || target.uiKey === "query-view" || target.uiKey === "query-text" ||
          nodeId === "query-view" || nodeId === "query-text") return tree;
      // Never let a generic structural edit orphan the active view. If the
      // selected wrapper contains it, relocate the view to the wrapper's slot.
      const findView = (node: FctQueryNode): FctQueryNode | null =>
        (node.uiKey === "query-view" || node.id === "query-view") ? node : node.children.map(findView).find(Boolean) ?? null;
      const preservedView = findView(target);
      let inserted = false;
      const remove = (nodes: FctQueryNode[]): FctQueryNode[] => {
        const output: FctQueryNode[] = [];
        for (const node of nodes) {
          if ((node.id === nodeId || node.uiKey === nodeId)) {
            if (preservedView && !inserted) {
              output.push(preservedView);
              inserted = true;
            }
            continue;
          }
          output.push({ ...node, children: remove(node.children) });
        }
        return output;
      };
      return { ...tree, children: remove(tree.children) };
    });
  }

  function setSearchText(text: string) {
    updateTree((tree) => ({
      ...tree,
      children: tree.children.map((node) =>
        node.name === "text" && (node.uiKey === "query-text" || node.id === "query-text")
          ? { ...node, text }
          : node,
      ),
    }));
  }

  /** Clear all facet/path constraints and return to a root list view, preserving root settings. */
  function resetQuery() {
    updateTree((tree) => {
      const textNode: FctQueryNode = {
        ...(findNodeInTree(tree, "query-text") ?? { id: "query-text", uiKey: "query-text" }),
        name: "text",
        attributes: { property: RDFS_LABEL_URI },
        text: "",
        children: [],
      };
      const existingView = findNodeInTree(tree, "query-view");
      const viewNode: FctQueryNode = existingView
        ? { ...existingView, children: [], attributes: {
            ...Object.fromEntries(
              Object.entries(existingView.attributes).filter(([name]) =>
                name !== "sort-asc" && name !== "sort-desc" &&
                !["kind", "kindFilter", "kind-property", "kindFilter-property", "kind-role", "kindFilter-role"].includes(name),
              ),
            ),
            type: "list",
            offset: "0",
          } }
        : {
            id: "query-view",
            name: "view",
            attributes: { type: "list", limit: "30", offset: "0" },
            children: [],
          };
      return { ...tree, children: [textNode, viewNode] };
    });
  }

  function setView(type: string) {
    updateTree((tree) => ({
      ...tree,
      children: updateNodeRecursively(tree.children, "query-view", (node) => ({
        ...node,
        attributes: { ...node.attributes, type },
      })),
    }));
  }

  function updateNodeRecursively(
    nodes: FctQueryNode[],
    nodeId: string,
    update: (node: FctQueryNode) => FctQueryNode,
  ): FctQueryNode[] {
    return nodes.map((node) => (node.id === nodeId || node.uiKey === nodeId)
      ? update(node)
      : { ...node, children: updateNodeRecursively(node.children, nodeId, update) });
  }

  function replaceNode(
    nodes: FctQueryNode[],
    nodeId: string,
    replacement: FctQueryNode,
  ): FctQueryNode[] {
    return nodes.map((node) =>
      (node.id === nodeId || node.uiKey === nodeId)
        ? replacement
        : { ...node, children: replaceNode(node.children, nodeId, replacement) },
    );
  }

function findNode(node: FctQueryNode, nodeId: string): FctQueryNode | null {
    if ((node.id === nodeId || node.uiKey === nodeId)) return node;
    for (const child of node.children) {
      const found = findNode(child, nodeId);
      if (found) return found;
    }
    return null;
  }

  function updateChildrenAtParent(
    tree: FctQueryTree,
    parentId: string | null,
    update: (children: FctQueryNode[]) => FctQueryNode[],
  ): FctQueryTree {
    if (parentId === null || parentId === "query-root") {
      return { ...tree, children: update(tree.children) };
    }
    function visit(node: FctQueryNode): FctQueryNode {
      if (node.id === parentId) return { ...node, children: update(node.children) };
      return { ...node, children: node.children.map(visit) };
    }
    return { ...tree, children: tree.children.map(visit) };
  }

  function findNodeInTree(tree: FctQueryTree, nodeId: string): FctQueryNode | null {
    for (const child of tree.children) {
      const found = findNode(child, nodeId);
      if (found) return found;
    }
    return null;
  }

  function getViewNode(tree: FctQueryTree = state.tree): FctQueryNode | null {
    return findNodeInTree(tree, "query-view");
  }


  function getPropertyPath(): { id: string; uri: string; name: string }[] {
    const path: FctQueryNode[] = [];
    function findPath(nodes: FctQueryNode[], ancestors: FctQueryNode[]): boolean {
      for (const node of nodes) {
        const nextAncestors = [...ancestors, node];
        if ((node.uiKey === "query-view" || node.id === "query-view")) {
          // The breadcrumb is the structural path to the active <view>, not
          // the generated ID prefix of each relationship. A relationship that
          // was originally a property filter can become the focus when the view
          // is moved into it; its ID may remain property-filter-* even though
          // it now defines the active path. Derive focus from ancestry so those
          // moves keep the breadcrumb trail in sync with the source-of-truth tree.
          path.push(...nextAncestors.filter((item) =>
            (item.name === "property" || item.name === "property-of") &&
            typeof item.attributes.iri === "string" &&
            item.attributes.iri.length > 0,
          ));
          return true;
        }
        if (findPath(node.children, nextAncestors)) return true;
      }
      return false;
    }
    findPath(state.tree.children, []);
    return path.map((node) => ({ id: node.id, uri: node.attributes.iri ?? "", name: node.name }));
  }

  function getActiveViewScopeParent(tree: FctQueryTree = state.tree): FctQueryNode | null {
    const parent = findParentOfNode(tree.children, "query-view");
    return parent?.parentId ? findNodeInTree(tree, parent.parentId) : null;
  }

  function getPropertiesAtNode(parentId: string | null = null): string[] {
    const parent = parentId ? findNodeInTree(state.tree, parentId) : getActiveViewScopeParent();
    const children = parent ? parent.children : state.tree.children;
    return [...new Set(children.filter((node) =>
      node.name === "property" && (node.uiKey ?? node.id).startsWith("property-filter-") && typeof node.attributes.iri === "string",
    ).map((node) => node.attributes.iri))];
  }

  function getClassesAtNode(parentId: string | null = null): string[] {
    const parent = parentId ? findNodeInTree(state.tree, parentId) : null;
    const children = parent ? parent.children : state.tree.children;
    return children
      .filter((node) => node.name === "class" && typeof node.attributes.iri === "string")
      .map((node) => node.attributes.iri);
  }

  /**
   * The only method allowed to insert a <property> node into the query tree.
   * It always checks the current authoritative tree by IRI before insertion.
   * properties wrap the active <view> at its current scope.
   */
  function addProperty(uri: string, kind: "filter" | "path", parentId: string | null = null): void {
    const normalizedUri = uri.trim();
    if (!normalizedUri) return;
    updateTree((tree) => {
      const viewParent = findParentOfNode(tree.children, "query-view");
      const scopeParentId = parentId ?? viewParent?.parentId ?? null;
      const scopeParent = scopeParentId ? findNodeInTree(tree, scopeParentId) : null;
      const scope = scopeParent ? scopeParent.children : tree.children;
      const view = findNodeInTree(tree, "query-view");
      if (!view) return tree;
      if (kind === "filter") {
        if (scope.some((node) => node.name === "property" && node.attributes.iri === normalizedUri)) return tree;
        const filter: FctQueryNode = {
          id: `property-filter-${encodeURIComponent(normalizedUri)}`,
          name: "property",
          attributes: { iri: normalizedUri },
          children: [],
        };
        return updateChildrenAtParent(tree, scopeParentId, (children) => [...children, filter]);
      }
      if (getPropertyPathFromTree(tree).some((item) => item.uri === normalizedUri)) return tree;
      const relationship: FctQueryNode = {
        id: `property-path-${Date.now()}-${encodeURIComponent(normalizedUri)}`,
        name: "property",
        attributes: { iri: normalizedUri },
        children: [{ ...view, children: [] }],
      };
      const withoutView = (nodes: FctQueryNode[]): FctQueryNode[] => nodes.flatMap((node) =>
        (node.uiKey === "query-view" || node.id === "query-view") ? [] : [{ ...node, children: withoutView(node.children) }],
      );
      const base = { ...tree, children: withoutView(tree.children) };
      return updateChildrenAtParent(base, scopeParentId, (children) => [
        ...children.filter((node) => !(node.name === "property" && node.attributes.iri === normalizedUri)),
        relationship,
      ]);
    });
  }

  function addPropertyToNode(parentId: string | null, uri: string) {
    addProperty(uri, "filter", parentId);
  }

  /**
   * Resolve a property filter in the active view's scope. At the query root,
   * filters are siblings of <view>; inside a property path, they are children
   * of the path node that contains <view>.
   */
  function findScopedProperty(
    tree: FctQueryTree,
    parentId: string | null,
    uri: string,
  ): FctQueryNode | null {
    const parent = parentId
      ? findNodeInTree(tree, parentId)
      : getActiveViewScopeParent(tree);
    if (parentId && !parent) return null;
    const siblings = parent ? parent.children : tree.children;
    return siblings.find(
      (node) => node.name === "property" && node.attributes.iri === uri,
    ) ?? null;
  }

  function setPropertyValues(parentId: string | null, uri: string, valuesInput: FctValueInput[]) {
    const normalizedUri = uri.trim();
    if (!normalizedUri) return;
    const property = findScopedProperty(state.tree, parentId, normalizedUri);
    if (!property) return;
    setValue(property.id, valuesInput, {
      replaceExisting: true,
      idPrefix: `property-value-${encodeURIComponent(normalizedUri)}`,
    });
  }

  /** Set the range on one exact property occurrence while preserving its other value filters. */
  function setPropertyRange(nodeId: string, start: string, end: string, datatype = "decimal", resolution = "", cell = "", coerce = "") {
    const property = findNodeInTree(state.tree, nodeId);
    if (!property || (property.name !== "property" && property.name !== "property-of")) return;
    const values: FctValueInput[] = property.children
      .filter(node => node.name === "value")
      .flatMap(node => {
        const isRangeValue = node.attributes.rangeStart !== undefined || node.attributes.rangeEnd !== undefined;
        const attributes = Object.fromEntries(Object.entries(node.attributes).filter(([name]) =>
          !["datatype", "xml:lang", "op", "rangeStart", "rangeEnd", "uiResolution", "uiCell"].includes(name) &&
          !(isRangeValue && name === "coerce")));
        const text = node.text ?? "";
        if (!text.trim() && !node.attributes.op && Object.keys(attributes).length === 0) return [];
        return [{
          text,
          datatype: node.attributes.datatype ?? (node.attributes["xml:lang"] ? undefined : "string"),
          lang: node.attributes["xml:lang"],
          op: node.attributes.op,
          attributes,
        }];
      });
    if (start || end) values.push({
      text: "",
      datatype,
      attributes: { ...(start ? { rangeStart: start } : {}), ...(end ? { rangeEnd: end } : {}), ...(resolution ? { uiResolution: resolution } : {}), ...(cell ? { uiCell: cell } : {}), ...(coerce ? { coerce } : {}) },
    });
    setValue(property.id, values, {
      replaceExisting: true,
      idPrefix: `property-range-${encodeURIComponent(property.attributes.iri ?? nodeId)}`,
    });
  }

  function setPropertyValue(parentId: string | null, uri: string, value: FctValueInput, checked: boolean, nodeId?: string) {
    const normalizedUri = uri.trim();
    const normalizedValue = normalizeFctValue(value);
    if (!normalizedUri || !normalizedValue.text.trim()) return;
    const property = nodeId ? findNodeInTree(state.tree, nodeId) : findScopedProperty(state.tree, parentId, normalizedUri);
    if (!property || (property.name !== "property" && property.name !== "property-of") || property.attributes.iri !== normalizedUri) return;

    const values: FctValueInput[] = property.children
      .filter((node) => node.name === "value" && Boolean(node.text))
      .map((node) => ({
        text: node.text ?? "",
        datatype: node.attributes.datatype ?? (node.attributes["xml:lang"] ? undefined : "string"),
        lang: node.attributes["xml:lang"],
        op: node.attributes.op,
        attributes: Object.fromEntries(Object.entries(node.attributes).filter(([name]) =>
          !["datatype", "xml:lang", "op"].includes(name))),
      }));
    const currentKey = fctValueKey(value);
    const existing = values.some((item) => fctValueKey(item) === currentKey);
    const nextValues = checked
      ? existing ? values : [...values, value]
      : values.filter((item) => fctValueKey(item) !== currentKey);
    setValue(property.id, nextValues, {
      replaceExisting: true,
      idPrefix: `property-value-${encodeURIComponent(normalizedUri)}`,
    });
  }

  function removePropertyFromNode(parentId: string | null, uri: string) {
    const normalizedUri = uri.trim();
    if (!normalizedUri) return;

    updateTree((tree) => {
      const parent = parentId ? findNodeInTree(tree, parentId) : getActiveViewScopeParent(tree);
      const hasLocalFilter = Boolean(
        parent?.children.some(
          (child) =>
            child.name === "property" &&
            (child.uiKey ?? child.id).startsWith("property-filter-") &&
            child.attributes.iri === normalizedUri,
        ),
      );

      if (hasLocalFilter && parent) {
        // Remove the active scope's filter from its authoritative location.
        // Use the ID prefix as well as the IRI so a path node with the same
        // predicate can never be deleted accidentally.
        const targetParentId = parent.id;
        function removeAtParent(nodes: FctQueryNode[]): FctQueryNode[] {
          return nodes.map((node) =>
            node.id === targetParentId
              ? {
                  ...node,
                  children: node.children.filter(
                    (child) =>
                      !(
                        child.name === "property" &&
                        (child.uiKey ?? child.id).startsWith("property-filter-") &&
                        child.attributes.iri === normalizedUri
                      ),
                  ),
                }
              : { ...node, children: removeAtParent(node.children) },
          );
        }
        return { ...tree, children: removeAtParent(tree.children) };
      }

      // Compatibility with legacy/root-level filter nodes. The serializer
      // emits view-owned filters as query-level <property> siblings, and older
      if (!parentId && tree.children.some((node) => (node.uiKey === "query-view" || node.id === "query-view"))) {
        return {
          ...tree,
          children: tree.children.filter(
            (node) =>
              !(
                node.name === "property" &&
                (node.uiKey ?? node.id).startsWith("property-filter-") &&
                node.attributes.iri === normalizedUri
              ),
          ),
        };
      }

      return tree;
    });
  }

  function navigateToPropertyPath(targetId: string) {
    updateTree((tree) => {
      const view = findNodeInTree(tree, "query-view");
      if (!view) return tree;
      if (targetId === "query-root") {
        const removeView = (nodes: FctQueryNode[]): FctQueryNode[] => nodes.flatMap((node) =>
          (node.uiKey === "query-view" || node.id === "query-view") ? [] : [{ ...node, children: removeView(node.children) }],
        );
        return { ...tree, children: [...removeView(tree.children), { ...view, children: [] }] };
      }
      let found = false;
      const removeView = (nodes: FctQueryNode[]): FctQueryNode[] => nodes.flatMap((node) =>
        (node.uiKey === "query-view" || node.id === "query-view") ? [] : [{ ...node, children: removeView(node.children) }],
      );
      const base = { ...tree, children: removeView(tree.children) };
      const insert = (nodes: FctQueryNode[]): FctQueryNode[] => nodes.map((node) => {
        if ((node.id === targetId || node.uiKey === targetId) && (node.name === "property" || node.name === "property-of")) {
          found = true;
          return { ...node, children: [...node.children, { ...view, children: [] }] };
        }
        return { ...node, children: insert(node.children) };
      });
      const children = insert(base.children);
      return found ? { ...base, children } : tree;
    });
  }

  /**
   * Move the active <view> to a relationship chosen from the breadcrumb's
   * sibling menu. The target is resolved only within the requested focus node's
   * scope: either a sibling at the same parent level, or a relationship exposed
   *
   * wrapper for navigation. Its children are lifted into the focus node's scope,
   * and the existing view node is attached to the selected relationship. Other
   * query nodes are preserved; all changes go through updateTree/listeners.
   */
  function moveViewToSibling(currentFocusId: string, targetId: string) {
    const focusMatch = findParentOfNode(state.tree.children, currentFocusId);
    const targetMatch = findParentOfNode(state.tree.children, targetId);
    if (!focusMatch || !targetMatch || focusMatch.parentId !== targetMatch.parentId) return;
    navigateToPropertyPath(targetId);
  }

  function findParentOfNode(nodes: FctQueryNode[], targetId: string, parentId: string | null = null): { parentId: string | null } | null {
    for (const node of nodes) {
      if ((node.id === targetId || node.uiKey === targetId)) return { parentId };
      const found = findParentOfNode(node.children, targetId, node.id);
      if (found) return found;
    }
    return null;
  }

  function addNestedProperty(uri: string) {
    addProperty(uri, "path");
  }

  /**
   * Enter a reverse relationship (<property-of>) using the same path semantics
   * as addNestedProperty. A role filter already in the tree is promoted into
   * the path instead of being duplicated.
   */
  function addNestedPropertyOf(uri: string) {
    const normalizedUri = uri.trim();
    if (!normalizedUri) return;

    updateTree((originalTree) => {
      const view = findNodeInTree(originalTree, "query-view");
      if (!view) return originalTree;

      // Existing reverse paths are idempotent. The UI normally navigates to
      // these before calling this method, but keep the query API defensive.
      const viewAncestors = (() => {
        function find(nodes: FctQueryNode[], ancestors: FctQueryNode[] = []): FctQueryNode[] | null {
          for (const node of nodes) {
            if ((node.uiKey === "query-view" || node.id === "query-view")) return ancestors;
            const result = find(node.children, [...ancestors, node]);
            if (result) return result;
          }
          return null;
        }
        return find(originalTree.children) ?? [];
      })();
      if (viewAncestors.some((node) =>
        node.name === "property-of" && (node.uiKey ?? node.id).startsWith("role-filter-") &&
        node.attributes.iri === normalizedUri,
      )) return originalTree;

      const existingRole = (() => {
        function findScope(nodes: FctQueryNode[]): FctQueryNode[] | null {
          for (const node of nodes) {
            if (node.children.some((child) => (child.uiKey === "query-view" || child.id === "query-view"))) return node.children;
            const result = findScope(node.children);
            if (result) return result;
          }
          return nodes.some((node) => (node.uiKey === "query-view" || node.id === "query-view")) ? nodes : null;
        }
        return (findScope(originalTree.children) ?? []).find(
          (node) => node.name === "property-of" && (node.uiKey ?? node.id).startsWith("role-filter-") &&
            node.children.length === 0 && node.attributes.iri === normalizedUri,
        ) ?? null;
      })();

      // Remove only the active scope's role filter before promoting it to a
      // path, so filters in sibling scopes remain independent.
      function removeExistingRole(nodes: FctQueryNode[]): FctQueryNode[] {
        return nodes
          .filter((node) => node.id !== existingRole?.id)
          .map((node) => ({ ...node, children: removeExistingRole(node.children) }));
      }
      const baseTree = existingRole
        ? { ...originalTree, children: removeExistingRole(originalTree.children) }
        : originalTree;
      const rolePath: FctQueryNode = {
        id: existingRole?.id ?? `role-filter-${encodeURIComponent(normalizedUri)}`,
        name: "property-of",
        attributes: { iri: normalizedUri },
        children: [...(existingRole?.children ?? []), view],
      };

      function wrapView(nodes: FctQueryNode[]): FctQueryNode[] {
        return nodes.flatMap((node) => {
          if ((node.uiKey === "query-view" || node.id === "query-view")) return [rolePath];
          return [{ ...node, children: wrapView(node.children) }];
        });
      }
      return { ...baseTree, children: wrapView(baseTree.children) };
    });
  }

  function getPropertyPathFromTree(tree: FctQueryTree): { id: string; uri: string; name: string }[] {
    const path: FctQueryNode[] = [];
    function findPath(nodes: FctQueryNode[], ancestors: FctQueryNode[]): boolean {
      for (const node of nodes) {
        const nextAncestors = [...ancestors, node];
        if ((node.uiKey === "query-view" || node.id === "query-view")) {
          // Keep pure tree operations consistent with getPropertyPath(): any
          // property/property-of ancestor of the active view is a focus-path
          // node, regardless of whether it started life as a filter node.
          path.push(...nextAncestors.filter((item) =>
            (item.name === "property" || item.name === "property-of") &&
            typeof item.attributes.iri === "string" &&
            item.attributes.iri.length > 0,
          ));
          return true;
        }
        if (findPath(node.children, nextAncestors)) return true;
      }
      return false;
    }
    findPath(tree.children, []);
    return path.map((node) => ({ id: node.id, uri: node.attributes.iri ?? "", name: node.name }));
  }

  function insertClassAtScope(
    tree: FctQueryTree,
    parentId: string | null,
    classNode: FctQueryNode,
  ): FctQueryTree {
    // A scope is either the query root or a property-path node. Keep the
    // class constraint alongside that scope's view, before <view> in XML.
    if (parentId) {
      function appendAtScope(nodes: FctQueryNode[]): FctQueryNode[] {
        return nodes.map((node) => {
          if (node.id !== parentId) {
            return { ...node, children: appendAtScope(node.children) };
          }
          const children = [...node.children];
          const viewIndex = children.findIndex((child) => (child.uiKey === "query-view" || child.id === "query-view"));
          children.splice(viewIndex < 0 ? children.length : viewIndex, 0, classNode);
          return { ...node, children };
        });
      }
      return { ...tree, children: appendAtScope(tree.children) };
    }

    const children = [...tree.children];
    const viewIndex = children.findIndex((child) => (child.uiKey === "query-view" || child.id === "query-view"));
    children.splice(viewIndex < 0 ? children.length : viewIndex, 0, classNode);
    return { ...tree, children };
  }

  function addClassToNode(parentId: string | null, uri: string) {
    const normalizedUri = uri.trim();
    if (!normalizedUri) return;
    updateTree((tree) => {
      const parent = parentId ? findNodeInTree(tree, parentId) : null;
      const scopeChildren = parent ? parent.children : tree.children;
      if (scopeChildren.some((child) => child.name === "class" && child.attributes.iri === normalizedUri)) {
        return tree;
      }
      const node: FctQueryNode = {
        id: `class-${parentId ? `${encodeURIComponent(parentId)}-` : "root-"}${encodeURIComponent(normalizedUri)}`,
        name: "class",
        attributes: { iri: normalizedUri },
        children: [],
      };
      return insertClassAtScope(tree, parentId, node);
    });
  }

  function removeClassFromNode(parentId: string | null, uri: string) {
    const normalizedUri = uri.trim();
    updateTree((tree) => {
      if (parentId) {
        function remove(nodes: FctQueryNode[]): FctQueryNode[] {
          return nodes.map((node) => node.id === parentId
            ? { ...node, children: node.children.filter((child) => !(child.name === "class" && child.attributes.iri === normalizedUri)) }
            : { ...node, children: remove(node.children) });
        }
        return { ...tree, children: remove(tree.children) };
      }
      return { ...tree, children: tree.children.filter((node) => !(node.name === "class" && node.attributes.iri === normalizedUri)) };
    });
  }

  /** Force subscribed queries/facets to reload after an external endpoint change. */
  function refresh() {
    updateTree((tree) => ({ ...tree, children: [...tree.children] }));
  }

  /** Add/remove a reverse-property filter in the active view's scope. */
  function setRoleFilter(uri: string, checked: boolean) {
    const normalizedUri = uri.trim();
    if (!normalizedUri) return;
    updateTree((tree) => {
      // Locate the parent that directly contains the active view. Role filters
      // are siblings of that view, just as forward filters are attached to its
      // from leaking into every other scope.
      function findViewParent(nodes: FctQueryNode[]): { parentId: string | null; children: FctQueryNode[] } | null {
        for (const node of nodes) {
          if (node.children.some((child) => (child.uiKey === "query-view" || child.id === "query-view"))) {
            return { parentId: node.id, children: node.children };
          }
          const nested = findViewParent(node.children);
          if (nested) return nested;
        }
        if (nodes.some((node) => (node.uiKey === "query-view" || node.id === "query-view"))) {
          return { parentId: null, children: nodes };
        }
        return null;
      }
      const scope = findViewParent(tree.children);
      if (!scope) return tree;
      const scopedRole = scope.children.find(
        (node) => node.name === "property-of" && (node.uiKey ?? node.id).startsWith("role-filter-") &&
          node.attributes.iri === normalizedUri,
      );
      let nextChildren = scope.children.filter((node) => node.id !== scopedRole?.id);
      if (checked && !scopedRole) {
        const roleNode: FctQueryNode = {
          id: `role-filter-${scope.parentId ? `${encodeURIComponent(scope.parentId)}-` : "root-"}${encodeURIComponent(normalizedUri)}`,
          name: "property-of",
          attributes: { iri: normalizedUri },
          children: [],
        };
        const viewIndex = nextChildren.findIndex((node) => (node.uiKey === "query-view" || node.id === "query-view"));
        nextChildren = [...nextChildren];
        nextChildren.splice(viewIndex < 0 ? nextChildren.length : viewIndex, 0, roleNode);
      } else if (checked) {
        return tree;
      }
      const scopeParentId = scope.parentId;
      if (scopeParentId === null) return { ...tree, children: nextChildren };
      function replaceScope(nodes: FctQueryNode[]): FctQueryNode[] {
        return nodes.map((node) => node.id === scopeParentId
          ? { ...node, children: nextChildren }
          : { ...node, children: replaceScope(node.children) });
      }
      return { ...tree, children: replaceScope(tree.children) };
    });
  }

  /** Bind/unbind a typed value on the active scope's reverse-property filter. */
  function setRoleValue(uri: string, value: FctValueInput, checked: boolean) {
    const normalizedUri = uri.trim();
    const normalizedValue = normalizeFctValue(value);
    if (!normalizedUri || !normalizedValue.text.trim()) return;

    function findViewParent(nodes: FctQueryNode[]): { parentId: string | null; children: FctQueryNode[] } | null {
      for (const node of nodes) {
        if (node.children.some((child) => (child.uiKey === "query-view" || child.id === "query-view"))) return { parentId: node.id, children: node.children };
        const nested = findViewParent(node.children);
        if (nested) return nested;
      }
      if (nodes.some((node) => (node.uiKey === "query-view" || node.id === "query-view"))) return { parentId: null, children: nodes };
      return null;
    }
    const tree = state.tree;
    const scope = findViewParent(tree.children);
    if (!scope) return;
    // An imported/query-restored role can have any node ID. Identify the
    // binding by its position in the active scope and IRI, not an ID prefix.
    const target = scope.children.find((node) =>
      node.name === "property-of" && node.attributes.iri === normalizedUri,
    );
    const findAncestorRole = (nodes: FctQueryNode[]): FctQueryNode | undefined => {
      for (const node of nodes) {
        const containsView = (candidate: FctQueryNode): boolean =>
          (candidate.uiKey === "query-view" || candidate.id === "query-view") || candidate.children.some(containsView);
        if (node.name === "property-of" && node.attributes.iri === normalizedUri && containsView(node)) return node;
        const nested = findAncestorRole(node.children);
        if (nested) return nested;
      }
      return undefined;
    };
    const targetId = target?.id ?? findAncestorRole(tree.children)?.id;
    if (!targetId) return;
    const targetNode = findNodeInTree(tree, targetId);
    if (!targetNode) return;

    const values: FctValueInput[] = targetNode.children
      .filter((node) => node.name === "value" && Boolean(node.text))
      .map((node) => ({
        text: node.text ?? "",
        datatype: node.attributes.datatype,
        lang: node.attributes["xml:lang"],
        op: node.attributes.op,
        attributes: Object.fromEntries(Object.entries(node.attributes).filter(([name]) =>
          !["datatype", "xml:lang", "op"].includes(name))),
      }));
    const wantedKey = fctValueKey(value);
    const existing = values.some((item) => fctValueKey(item) === wantedKey);
    const nextValues = checked
      ? existing ? values : [...values, value]
      : values.filter((item) => fctValueKey(item) !== wantedKey);
    setValue(targetId, nextValues, {
      replaceExisting: true,
      idPrefix: `role-value-${encodeURIComponent(normalizedUri)}`,
    });
  }

  /** Change result pagination through the query API, never through a UI tree edit. */
  function setResultsPage(limit: number, offset: number) {
    const safeLimit = Math.max(1, Math.floor(limit));
    const safeOffset = Math.max(0, Math.floor(offset));
    updateTree((tree) => ({
      ...tree,
      children: updateNodeRecursively(tree.children, "query-view", (node) => ({
        ...node,
        attributes: {
          ...node.attributes,
          limit: String(safeLimit),
          offset: String(safeOffset),
        },
      })),
    }));
  }

  /** Add a class constraint at the supplied scope and switch the active view to results. */
  function showClassResults(uri: string, parentId: string | null = null) {
    const normalizedUri = uri.trim();
    if (!normalizedUri) return;
    updateTree((tree) => {
      const parent = parentId ? findNodeInTree(tree, parentId) : null;
      const scopeChildren = parent ? parent.children : tree.children;
      const alreadyPresent = scopeChildren.some(
        (node) => node.name === "class" && node.attributes.iri === normalizedUri,
      );
      let nextTree = tree;
      if (!alreadyPresent) {
        const classNode: FctQueryNode = {
          id: `class-${parentId ? `${encodeURIComponent(parentId)}-` : "root-"}${encodeURIComponent(normalizedUri)}`,
          name: "class",
          attributes: { iri: normalizedUri },
          children: [],
        };
        nextTree = insertClassAtScope(nextTree, parentId, classNode);
      }
      return {
        ...nextTree,
        children: updateNodeRecursively(nextTree.children, "query-view", (node) => ({
          ...node,
          attributes: {
            ...node.attributes,
            type: "text",
            limit: "30",
            offset: "0",
          },
        })),
      };
    });
  }

  function deleteNode(nodeId: string, confirmation?: { removeDependents: true; expectedQueryXml: string }) {
    updateTree((tree) => {
      if (confirmation && serializeFctQuery(tree) !== confirmation.expectedQueryXml)
        throw new Error("The query changed. Review its current dependencies before removing nodes.");
      const visiting = new Set<string>();
      const remove = (tree: FctQueryTree, nodeId: string): FctQueryTree => {
        const target = findNodeInTree(tree, nodeId);
        if (!target || nodeId === "query-view" || nodeId === "query-text") return tree;
        try { assertFctNodeCanBeDeleted(tree, target.id); }
        catch (error) {
          if (!confirmation?.removeDependents || !(error instanceof FctNodeInUseError)) throw error;
          if (visiting.has(target.id)) throw new Error("Cyclic query deletion dependencies.");
          visiting.add(target.id);
          for (const dependent of error.dependents) {
            if (dependent.kind === "sort-asc" || dependent.kind === "sort-desc") {
              const clearSortReference = (nodes: FctQueryNode[]): FctQueryNode[] => nodes.map(node => {
                if (node.id === dependent.valueId) {
                  const attributes = { ...node.attributes };
                  delete attributes[dependent.kind];
                  return { ...node, attributes };
                }
                return { ...node, children: clearSortReference(node.children) };
              });
              tree = { ...tree, children: clearSortReference(tree.children) };
            } else {
              tree = remove(tree, deletionReferenceId(dependent));
            }
          }
          visiting.delete(target.id);
          assertFctNodeCanBeDeleted(tree, target.id);
        }

        // Delete exactly the selected node. Removing a <value> clears only that
        // binding; its parent <property> filter remains in the authoritative tree.
        const removalId = nodeId;
        const removalTarget = findNodeInTree(tree, removalId);
        if (!removalTarget) return tree;
        const containsView = Boolean(findNode(removalTarget, "query-view"));
        const preservedView = containsView ? findNode(removalTarget, "query-view") : null;
        let insertedView = false;

        function removeAndRelocate(nodes: FctQueryNode[]): FctQueryNode[] {
          const output: FctQueryNode[] = [];
          for (const node of nodes) {
            if (node.id === removalId) {
              if (preservedView && !insertedView) {
                output.push(preservedView);
                insertedView = true;
              }
              continue;
            }
            output.push({ ...node, children: removeAndRelocate(node.children) });
          }
          return output;
        }
        return { ...tree, children: removeAndRelocate(tree.children) };
      };
      return pruneUnusedAxes(remove(tree, nodeId));
    });
  }


  return {
    getSnapshot: () => state,
    replaceTree,

    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setSearchText,
    resetQuery,
    setView,
    setQueryAttribute,
    setNodeAttribute,
    setNodeText,
    insertNode,
    setValue,
    replaceQueryNode,
    removeQueryNode,
    getPropertiesAtNode,
    getClassesAtNode,
    getPropertyPath,
    addProperty: addPropertyToNode,
    removeProperty: removePropertyFromNode,
    setPropertyValues,
    setPropertyRange,
    setPropertyValue,
    setRoleValue,
    addNestedProperty,
    addNestedPropertyOf,
    navigateToPropertyPath,
    moveViewToSibling,
    addClass: addClassToNode,
    removeClass: removeClassFromNode,
    setRoleFilter,
    setResultsPage,
    showClassResults,
    refresh,
    deleteNode,
    upsertValueBinding,
  };
}



// Keep one store instance across imports and Next.js hot reloads.
// Components subscribe to this same store instead of maintaining separate copies.
const globalForFctQuery = globalThis as typeof globalThis & {
  __fctQueryStoreV7?: ReturnType<typeof createQueryStore>;
};

const fctQueryStore =
  globalForFctQuery.__fctQueryStoreV7 ??
  (globalForFctQuery.__fctQueryStoreV7 = createQueryStore());

/**
 * Tree-oriented facade over the same query manipulation engine used by the live
 * store. Each operation receives a tree and returns a new tree; the supplied
 * tree is cloned into an isolated store, so these operations never mutate the
 * live source of truth. Omitting the tree starts from the current live query.
 * An explicitly supplied empty query is valid and remains empty until edited.
 */
export const fctQueryTreeApi = {
  /** CURIE-aware IRI operations use the namespace scope of the addressed node. */
  expandIri(tree: FctQueryTree | undefined, value: string, nodeId?: string): string {
    return createFctQueryIriApi(tree ?? fctQueryStore.getSnapshot().tree).expand(value, nodeId);
  },
  equalsIri(tree: FctQueryTree | undefined, left: string, right: string, leftNodeId?: string, rightNodeId?: string): boolean {
    return createFctQueryIriApi(tree ?? fctQueryStore.getSnapshot().tree).equals(left, right, leftNodeId, rightNodeId);
  },
  equals(tree: FctQueryTree | undefined, left: string, right: string, leftNodeId?: string, rightNodeId?: string): boolean {
    return createFctQueryIriApi(tree ?? fctQueryStore.getSnapshot().tree).equals(left, right, leftNodeId, rightNodeId);
  },
  getTree(tree?: FctQueryTree): FctQueryTree {
    if (tree !== undefined) {
      if (!isValidQueryTree(tree)) throw new TypeError("Invalid FCT query tree");
      return cloneQueryTree(tree);
    }
    return cloneQueryTree(fctQueryStore.getSnapshot().tree);
  },
  /** Detached selection for any derived query; all viewer Group-by markers are stripped. */
  getDataTree(tree?: FctQueryTree): FctQueryTree {
    if (tree !== undefined && !isValidQueryTree(tree)) throw new TypeError("Invalid FCT query tree");
    return cloneFctQueryTree(tree ?? fctQueryStore.getSnapshot().tree, "data");
  },

  setSearchText(tree: FctQueryTree | undefined, text: string): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setSearchText(text));
  },
  resetQuery(tree?: FctQueryTree): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.resetQuery());
  },
  setView(tree: FctQueryTree | undefined, type: string): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setView(type));
  },
  setQueryAttribute(tree: FctQueryTree | undefined, name: string, value: string | null): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setQueryAttribute(name, value));
  },
  setNodeAttribute(tree: FctQueryTree | undefined, nodeId: string, name: string, value: string | null): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setNodeAttribute(nodeId, name, value));
  },
  setNodeText(tree: FctQueryTree | undefined, nodeId: string, text: string | undefined): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setNodeText(nodeId, text));
  },
  setValue(tree: FctQueryTree | undefined, parentId: string | null, values: FctValueInput[], options?: { replaceExisting?: boolean; idPrefix?: string }): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setValue(parentId, values, options));
  },
  insertNode(tree: FctQueryTree | undefined, parentId: string | null, node: FctQueryNode, index?: number): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.insertNode(parentId, node, index));
  },
  replaceNode(tree: FctQueryTree | undefined, nodeId: string, replacement: FctQueryNode): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.replaceQueryNode(nodeId, replacement));
  },
  removeNode(tree: FctQueryTree | undefined, nodeId: string): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.removeQueryNode(nodeId));
  },
  addProperty(tree: FctQueryTree | undefined, uri: string, parentId: string | null = null): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.addProperty(parentId, uri));
  },
  removeProperty(tree: FctQueryTree | undefined, uri: string, parentId: string | null = null): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.removeProperty(parentId, uri));
  },
  setPropertyValues(tree: FctQueryTree | undefined, parentId: string | null, uri: string, values: FctValueInput[]): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setPropertyValues(parentId, uri, values));
  },
  setPropertyRange(tree: FctQueryTree | undefined, nodeId: string, start: string, end: string, datatype = "decimal", resolution = "", cell = "", coerce = ""): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setPropertyRange(nodeId, start, end, datatype, resolution, cell, coerce));
  },
  setPropertyValue(tree: FctQueryTree | undefined, parentId: string | null, uri: string, value: FctValueInput, checked: boolean, nodeId?: string): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setPropertyValue(parentId, uri, value, checked, nodeId));
  },
  setRoleValue(tree: FctQueryTree | undefined, uri: string, value: FctValueInput, checked: boolean): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setRoleValue(uri, value, checked));
  },
  addNestedProperty(tree: FctQueryTree | undefined, uri: string): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.addNestedProperty(uri));
  },
  addNestedPropertyOf(tree: FctQueryTree | undefined, uri: string): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.addNestedPropertyOf(uri));
  },
  addClass(tree: FctQueryTree | undefined, parentId: string | null, uri: string): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.addClass(parentId, uri));
  },
  removeClass(tree: FctQueryTree | undefined, parentId: string | null, uri: string): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.removeClass(parentId, uri));
  },
  setRoleFilter(tree: FctQueryTree | undefined, uri: string, checked: boolean): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setRoleFilter(uri, checked));
  },
  setResultsPage(tree: FctQueryTree | undefined, limit: number, offset: number): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.setResultsPage(limit, offset));
  },
  showClassResults(tree: FctQueryTree | undefined, uri: string, parentId: string | null = null): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.showClassResults(uri, parentId));
  },
  deleteNode(tree: FctQueryTree | undefined, nodeId: string, confirmation?: { removeDependents: true; expectedQueryXml: string }): FctQueryTree {
    return applyTreeOperation(tree, (store) => store.deleteNode(nodeId, confirmation));
  },
  upsertValueBinding(tree: FctQueryTree | undefined, parentId: string, valueId: string | null, value: FctValueInput): FctQueryTree {
    return applyTreeOperation(tree, store => store.upsertValueBinding(parentId, valueId, value));
  },
};

function applyTreeOperation(
  sourceTree: FctQueryTree | undefined,
  operation: (store: ReturnType<typeof createQueryStore>) => void,
): FctQueryTree {
  if (sourceTree !== undefined && !isValidQueryTree(sourceTree)) {
    throw new TypeError("Invalid FCT query tree");
  }
  // No tree argument means this is an ordinary live-query operation: mutate
  // the authoritative store and return its updated snapshot. A supplied tree,
  // including an intentionally empty one, is handled in an isolated store.
  if (sourceTree === undefined) {
    operation(fctQueryStore);
    return cloneQueryTree(fctQueryStore.getSnapshot().tree);
  }
  const isolatedStore = createQueryStore(sourceTree);
  operation(isolatedStore);
  return cloneQueryTree(isolatedStore.getSnapshot().tree);
}

export function useFctQuery() {
  const state = useSyncExternalStore(
    fctQueryStore.subscribe,
    fctQueryStore.getSnapshot,
    fctQueryStore.getSnapshot,
  );

  // Never return the store-owned tree to UI components. Memoize by real store
  // revision so UI-derived metadata can be attached without triggering fetch loops.
  const tree = useMemo(() => cloneQueryTree(state.tree), [state.tree]);
  const iriApi = useMemo(() => createFctQueryIriApi(tree), [tree]);
  return {
    ...state,
    tree,
    expandIri: iriApi.expand,
    equalsIri: iriApi.equals,
    equals: iriApi.equals,
    replaceTree: fctQueryStore.replaceTree,
    setSearchText: fctQueryStore.setSearchText,
    resetQuery: fctQueryStore.resetQuery,
    setView: fctQueryStore.setView,
    setQueryAttribute: fctQueryStore.setQueryAttribute,
    setNodeAttribute: fctQueryStore.setNodeAttribute,
    setNodeText: fctQueryStore.setNodeText,
    insertNode: fctQueryStore.insertNode,
    setValue: fctQueryStore.setValue,
    replaceNode: fctQueryStore.replaceQueryNode,
    removeNode: fctQueryStore.removeQueryNode,
    getPropertiesAtNode: fctQueryStore.getPropertiesAtNode,
    getClassesAtNode: fctQueryStore.getClassesAtNode,
    getPropertyPath: fctQueryStore.getPropertyPath,
    addProperty: fctQueryStore.addProperty,
    removeProperty: fctQueryStore.removeProperty,
    setPropertyValues: fctQueryStore.setPropertyValues,
    setPropertyValue: fctQueryStore.setPropertyValue,
    setRoleValue: fctQueryStore.setRoleValue,
    addNestedProperty: fctQueryStore.addNestedProperty,
    addNestedPropertyOf: fctQueryStore.addNestedPropertyOf,
    navigateToPropertyPath: fctQueryStore.navigateToPropertyPath,
    moveViewToSibling: fctQueryStore.moveViewToSibling,
    addClass: fctQueryStore.addClass,
    removeClass: fctQueryStore.removeClass,
    deleteNode: fctQueryStore.deleteNode,
    setRoleFilter: fctQueryStore.setRoleFilter,
    setResultsPage: fctQueryStore.setResultsPage,
    showClassResults: fctQueryStore.showClassResults,
    refresh: fctQueryStore.refresh,
  };
}
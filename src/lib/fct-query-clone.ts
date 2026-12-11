/** Pure query snapshots. The live store is never passed to consumers by this API. */
import type { FctQueryNode, FctQueryTree } from "./fct-query";
import { XMLBuilder, XMLParser, XMLValidator } from "fast-xml-parser";
import {populationSourceAttributes} from "./population-source";
import { requireFctExecutionAddress } from "./fct-execution-address";

export type FctClonePlane = "exact" | "data";

/** Clone an individual node without retaining ephemeral UI results. */
export function cloneFctQueryNode(node: FctQueryNode, plane: FctClonePlane = "exact"): FctQueryNode {
  const attributes = { ...node.attributes };
  if (node.name === "view") {
    if (Object.hasOwn(attributes, "sort"))
      throw new Error("Malformed FCT Query: <view sort> is not supported; use sort-asc or sort-desc.");
    const type = attributes.type ?? "";
    if ((Object.hasOwn(attributes, "kind") || Object.hasOwn(attributes, "kindFilter")) && !["properties", "properties-in"].includes(type))
      throw new Error("Malformed FCT Query: view kind and kindFilter are valid only for properties and properties-in views.");
    if ((Object.hasOwn(attributes, "kind-property") || Object.hasOwn(attributes, "kindFilter-property")) && type !== "properties")
      throw new Error("Malformed FCT Query: property kind filters are valid only for properties views.");
    if ((Object.hasOwn(attributes, "kind-role") || Object.hasOwn(attributes, "kindFilter-role")) && type !== "properties-in")
      throw new Error("Malformed FCT Query: role kind filters are valid only for properties-in views.");
    delete attributes.indexLang;
    // Legacy <view order> is ignored; sorting is expressed only by sort-asc/sort-desc.
    delete attributes.order;
  }
  if (plane === "data") {
    // Grouping describes the viewer, not the resource selection.
    delete attributes.group;
    // Obsolete Group-by presentation attributes from older share URLs.
    if (node.name === "view") {
      for (const key of ["by", "bucket", "lexical", "previousType", "previousLimit", "previousOffset"]) {
        delete attributes[key];
      }
    }
  }
  const copy: FctQueryNode = {
    ...node,
    attributes,
    children: node.name === "view" ? [] : node.children.filter(child => plane !== "data" || (child.name !== "a" && child.name !== "axis")).map(child => cloneFctQueryNode(child, plane)),
  };
  delete copy.uiResultSummary;
  return copy;
}

/** Exact snapshots are for editing/history; data snapshots are for derived reads. */
export function cloneFctQueryTree(tree: FctQueryTree, plane: FctClonePlane = "exact", executionAddr?: string): FctQueryTree {
  const copy: FctQueryTree = {
    ...tree,
    attributes: { ...tree.attributes, ...(executionAddr === undefined ? {} : { addr: executionAddr }) },
    children: tree.children.filter(node => plane !== "data" || (node.name !== "a" && node.name !== "axis")).map(node => cloneFctQueryNode(node, plane)),
  };
  delete copy.attributes.order;
  delete copy.attributes["order-results"];
  if(plane==="data")for(const attribute of populationSourceAttributes())delete copy.attributes[attribute];
  if (executionAddr !== undefined) {
    const target = requireFctExecutionAddress(executionAddr);
    if ("graph" in copy.attributes) copy.attributes.graph = target.graph;
  }
  delete copy.uiResultSummary;
  return copy;
}

/** A parsed XML element or text node in fast-xml-parser's preserveOrder form. */
export type FctXmlNode = Record<string, unknown>;
const fctXmlOptions = { preserveOrder: true, ignoreAttributes: false, trimValues: false, parseTagValue: false, parseAttributeValue: false, attributeNamePrefix: "@_" } as const;

export function parseFctQuerySnapshot(xml: string): FctXmlNode[] {
  if (XMLValidator.validate(xml) !== true) throw new Error("Invalid FCT query XML for query API snapshot.");
  const nodes = new XMLParser(fctXmlOptions).parse(xml) as FctXmlNode[];
  const validateViews = (entries: FctXmlNode[]): void => {
    for (const entry of entries) {
      const name = Object.keys(entry).find(key => !key.startsWith("#") && !key.startsWith("?") && key !== ":@");
      if (!name) continue;
      const attributes = (entry[":@"] ?? {}) as Record<string, string>;
      if (name === "view") {
        if (Object.hasOwn(attributes, "@_sort"))
          throw new Error("Malformed FCT Query: <view sort> is not supported; use sort-asc or sort-desc.");
        const type = attributes["@_type"] ?? "";
        if ((Object.hasOwn(attributes, "@_kind") || Object.hasOwn(attributes, "@_kindFilter")) && !["properties", "properties-in"].includes(type))
          throw new Error("Malformed FCT Query: view kind and kindFilter are valid only for properties and properties-in views.");
        if ((Object.hasOwn(attributes, "@_kind-property") || Object.hasOwn(attributes, "@_kindFilter-property")) && type !== "properties")
          throw new Error("Malformed FCT Query: property kind filters are valid only for properties views.");
        if ((Object.hasOwn(attributes, "@_kind-role") || Object.hasOwn(attributes, "@_kindFilter-role")) && type !== "properties-in")
          throw new Error("Malformed FCT Query: role kind filters are valid only for properties-in views.");
      }
      const children = entry[name];
      if (Array.isArray(children)) validateViews(children as FctXmlNode[]);
    }
  };
  validateViews(nodes);
  if (!Array.isArray(nodes) || !nodes.some(node => Object.keys(node).some(key => key === "query" || key.endsWith(":query")))) {
    throw new Error("The query API requires an FCT query root.");
  }
  return nodes;
}

export function serializeFctQuerySnapshot(nodes: FctXmlNode[]): string {
  return new XMLBuilder({ ...fctXmlOptions, suppressEmptyNode: true }).build(nodes);
}

/** Detach and readdress any cloned XML query when its execution graph or
 * endpoint differs from the source. The original XML is never mutated. */
export function withFctQueryExecutionAddress(xml: string, executionAddr: string): string {
  const { graph } = requireFctExecutionAddress(executionAddr);
  const nodes = parseFctQuerySnapshot(xml);
  const root = nodes.find(node => Object.keys(node).some(key => key === "query" || key.endsWith(":query")));
  if (!root) throw new Error("The FCT clone requires a query root.");
  const attributes = { ...(root[":@"] as Record<string, string> | undefined), "@_addr": executionAddr };
  if ("@_graph" in attributes) attributes["@_graph"] = graph;
  root[":@"] = attributes;
  return serializeFctQuerySnapshot(nodes);
}

/** Get the address of the displayed FCT XML, not the unrelated live query. */
export function fctQueryExecutionAddress(xml: string): string | undefined {
  try {
    const nodes = parseFctQuerySnapshot(xml);
    const root = nodes.find(node => Object.keys(node).some(key => key === "query" || key.endsWith(":query")));
    const address = (root?.[":@"] as Record<string, string> | undefined)?.["@_addr"];
    return address && requireFctExecutionAddress(address) ? address : undefined;
  } catch { return undefined; }
}

/** An XML query snapshot, shared by the browser XSLT host and Node proxy. */
export function snapshotFctQueryXml(xml: string, plane: FctClonePlane = "data", executionAddr?: string): string {
  // Parsing builds a fully detached representation; the live tree is never exposed.
  const nodes = parseFctQuerySnapshot(xml);
  const walk = (entries: FctXmlNode[]) => {
    for (let index = entries.length - 1; index >= 0; index--) {
      const node = entries[index];
      // <a> is a viewer-plane transported facet reference. Retaining it in
      // a provider's data-plane snapshot would change the derived query or
      // leak an alias column into consumers that did not request one. Axis
      // declarations likewise belong to authoring, not ordinary FCT selection.
      if (plane === "data" && Object.keys(node).some(key => key === "a" || key.endsWith(":a") || key === "axis" || key.endsWith(":axis"))) {
        entries.splice(index, 1);
        continue;
      }
      const attributes = node[":@"] as Record<string, string> | undefined;
      if (attributes && Object.keys(node).some(key => key === "view" || key.endsWith(":view"))) delete attributes["@_indexLang"];
      if (plane === "data" && attributes) {
        delete attributes["@_group"];
        if(Object.keys(node).some(key=>key==="query"||key.endsWith(":query")))for(const attribute of populationSourceAttributes())delete attributes[`@_${attribute}`];
        if (Object.keys(node).some(key => key === "view" || key.endsWith(":view"))) {
          for (const key of ["by", "bucket", "lexical", "previousType", "previousLimit", "previousOffset"]) {
            delete attributes[`@_${key}`];
          }
        }
      }
      for (const child of Object.values(node)) if (Array.isArray(child)) walk(child as FctXmlNode[]);
    }
  };
  walk(nodes);
  const cloned = serializeFctQuerySnapshot(nodes);
  return executionAddr === undefined ? cloned : withFctQueryExecutionAddress(cloned, executionAddr);
}

/** Canonical authoring snapshot adapter for provider/Node consumers. Unlike the
 * browser restoration UI, this does not allocate IDs or create a missing view. */
export function parseFctAuthoringTree(xml: string): FctQueryTree {
  const parts = parseFctQuerySnapshot(xml);
  const element = (part: FctXmlNode): [string, unknown[]] | undefined => {
    const name = Object.keys(part).find(k => !k.startsWith("#") && !k.startsWith("?") && k !== ":@");
    if (!name || !Array.isArray(part[name])) return undefined;
    return [name.split(":").pop()!, part[name] as unknown[]];
  };
  const root = parts.find(p => element(p)?.[0] === "query");
  if (!root) throw new Error("Missing FCT authoring root.");
  const adapt = (part:FctXmlNode):FctQueryNode => {
    const el = element(part);
    if (!el) throw new Error("Invalid FCT authoring element.");
    const [name,raw] = el;
    const attributes = Object.fromEntries(Object.entries((part[":@"] ?? {}) as Record<string,unknown>)
      .filter(([k]) => k.startsWith("@_")).map(([k,v]) => [k.slice(2),String(v)]));
    const id = attributes.id ?? "";
    delete attributes.id;
    const children:FctQueryNode[] = [], text:string[] = [];
    for (const entry of raw as FctXmlNode[]) {
      if (Object.hasOwn(entry,"#text")) text.push(String(entry["#text"] ?? ""));
      else if(element(entry)) children.push(adapt(entry));
    }
    return {name,id,attributes,children,...(text.length?{text:text.join("")}: {})};
  };
  const node = adapt(root);
  return {name:"query",attributes:{...node.attributes,id:node.id},children:node.children};
}

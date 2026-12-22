/** Pure FCT XML serializer used by browser and server routes.
 * Keep it outside the client-only query store so API handlers can create
 * canonical History/bookmark queries without invoking a client reference. */
import { ensureFctQueryIds } from "./fct-node-identity";
import { createFctIriContext } from "./fct-iri";
import type { FctQueryNode, FctQueryTree } from "./fct-query";
import { applyFctQueryDependencyRequirements, type FctQueryDependencyRequirements } from "./fct-query-dependencies";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function serializeNode(node: FctQueryNode, iriContext: ReturnType<typeof createFctIriContext>, inheritedNamespaces: Readonly<Record<string, string>> = {}): string {
  if (node.name === "view" && Object.hasOwn(node.attributes, "sort")) {
    throw new Error("Malformed FCT Query: <view sort> is not supported; use sort-asc or sort-desc.");
  }
  const namespaceBindings = { ...inheritedNamespaces, ...Object.fromEntries(Object.entries(node.attributes)
    .filter(([name]) => name.startsWith("xmlns:")).map(([name, value]) => [name.slice(6), value])) };
  const compactIri = (value: string) => {
    const prefix = /^([A-Za-z_][A-Za-z0-9_.-]*):/.exec(value)?.[1];
    return prefix && namespaceBindings[prefix] ? value : (iriContext.compact(value) ?? value);
  };
  if (node.name === "view") {
    const type = node.attributes.type ?? "";
    if ((Object.hasOwn(node.attributes, "kind") || Object.hasOwn(node.attributes, "kindFilter")) &&
      !["properties", "properties-in"].includes(type))
      throw new Error("Malformed FCT Query: view kind and kindFilter are valid only for properties and properties-in views.");
    if ((Object.hasOwn(node.attributes, "kind-property") || Object.hasOwn(node.attributes, "kindFilter-property")) && type !== "properties")
      throw new Error("Malformed FCT Query: property kind filters are valid only for properties views.");
    if ((Object.hasOwn(node.attributes, "kind-role") || Object.hasOwn(node.attributes, "kindFilter-role")) && type !== "properties-in")
      throw new Error("Malformed FCT Query: role kind filters are valid only for properties-in views.");
  }
  // An empty search means browse without full-text matching. Virtuoso FCT treats
  // <text></text> as a search for the placeholder token (NULL), not as no filter.
  // Keep the empty text node in the client query tree, but omit it on the wire.
  if (node.name === "text" && !(node.text ?? "").trim() && node.children.length === 0) return "";

  // The query controller stores FCT IRI values as expanded IRIs. Compact
  // them here through the shared Sheet/built-in/nsN CURIE registry, declaring
  // only the prefixes actually used by the serialized query.
  const nodeAttributes = Object.fromEntries(Object.entries({ ...node.attributes, id: node.id }).map(([name, value]) => [
    name,
    ["iri", "property", "predicate", "datatype", "sourceValuePredicate", "src"].includes(name) ? compactIri(value) : value,
  ]));
  const attributes = Object.entries(nodeAttributes)
    .filter(([name]) => !(node.name === "view" && ["indexLang", "order"].includes(name)))
    .map(([name, value]) => ` ${name}="${escapeXml(value)}"`)
    .join("");

  if (node.name === "view" || node.name === "a") return `<${node.name}${attributes}/>`;

  // Serialize the value text as supplied by the query tree. XML escaping
  // protects the document syntax; it must not add SPARQL IRI delimiters.
  const textContent = node.text ?? "";
  const valueText = node.name === "value" && ["uri", "url"].includes((node.attributes.datatype ?? "").toLowerCase())
    ? compactIri(textContent)
    : textContent;
  const serializedText = valueText ? escapeXml(valueText) : "";
  // FCT query filters must precede <view>. If a filter is appended after the
  // view node (for example when a user checks a facet after initial browse),
  // emitting the tree's raw child order can cause the endpoint to stop reading
  // the query before it reaches that filter. Always serialize view last at each
  // scope, without changing the authoritative query tree itself.
  const content = [
    serializedText,
    ...node.children
      .filter((child) => child.name !== "view")
      .map((child) => serializeNode(child, iriContext, namespaceBindings)),
    ...node.children
      .filter((child) => child.name === "view")
      .map((child) => serializeNode(child, iriContext, namespaceBindings)),
  ].join("");

  return `<${node.name}${attributes}>${content}</${node.name}>`;
}

export function serializeFctQuery(tree: FctQueryTree, requirements?: FctQueryDependencyRequirements): string {
  // `addr` is the sole serialized address; graph remains a UI compatibility
  // field only and must never leak into executable query XML.
  const serializedTree = ensureFctQueryIds(applyFctQueryDependencyRequirements(tree, requirements));
  const rootAttributes: Record<string, string> = { ...serializedTree.attributes };
  const queryNamespaces = Object.fromEntries(Object.entries(rootAttributes).filter(([name]) => name.startsWith("xmlns:")).map(([name,value]) => [name.slice(6), value]));
  const iriContext = createFctIriContext(queryNamespaces);
  const xmlBody = serializedTree.children.map(node => serializeNode(node, iriContext, queryNamespaces)).join("");
  const usedPrefixes = new Set<string>();
  const expressionAttributes = new Set(["addr", "inference", "sort-asc", "sort-desc", "bucket-expr", "expression", "kindFilter", "kindFilter-property", "kindFilter-role"]);
  const iriAttributes = new Set(["iri", "property", "predicate", "datatype", "sourceValuePredicate", "src"]);
  const addExpressionPrefixes = (source: string) => {
    for (const prefix of iriContext.collectExpressionPrefixes(source)) usedPrefixes.add(prefix);
  };
  const collectUsedPrefixes = (node: FctQueryNode, inherited: Readonly<Record<string, string>> = {}) => {
    const namespaces = { ...inherited, ...Object.fromEntries(Object.entries(node.attributes)
      .filter(([name]) => name.startsWith("xmlns:")).map(([name, value]) => [name.slice(6), value])) };
    const compactIri = (value: string) => {
      const prefix = /^([A-Za-z_][A-Za-z0-9_.-]*):/.exec(value)?.[1];
      return prefix && namespaces[prefix] ? value : (iriContext.compact(value) ?? value);
    };
    for (const [name, value] of Object.entries(node.attributes)) {
      if (iriAttributes.has(name)) addExpressionPrefixes(compactIri(value));
      else if (expressionAttributes.has(name)) addExpressionPrefixes(value);
    }
    if (node.name === "value" && ["uri", "url"].includes((node.attributes.datatype ?? "").toLowerCase()))
      addExpressionPrefixes(compactIri(node.text ?? ""));
    node.children.forEach(child => collectUsedPrefixes(child, namespaces));
  };
  serializedTree.children.forEach(node => collectUsedPrefixes(node, queryNamespaces));
  const declared = new Set(Object.keys(rootAttributes).filter(name => name.startsWith("xmlns:")).map(name => name.slice(6)));
  for (const [prefix, namespace] of Object.entries(iriContext.declarations(usedPrefixes))) {
    if (!declared.has(prefix)) rootAttributes[`xmlns:${prefix}`] = namespace;
  }
  for (const name of Object.keys(rootAttributes)) {
    if (name.startsWith("xmlns:") && !usedPrefixes.has(name.slice(6))) delete rootAttributes[name];
  }
  const attributes = Object.entries(rootAttributes)
    .filter(([name]) => !["graph", "order", "order-results"].includes(name))
    .map(([name, value]) => ` ${name}="${escapeXml(value)}"`)
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<query${attributes}>` +
    serializedTree.children
      .filter((child) => child.name !== "view")
      .map((child) => serializeNode(child, iriContext, queryNamespaces))
      .join("") +
    serializedTree.children
      .filter((child) => child.name === "view")
      .map((child) => serializeNode(child, iriContext, queryNamespaces))
      .join("") +
    `</query>`
  );
}

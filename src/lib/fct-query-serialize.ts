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

function serializeNode(node: FctQueryNode, iriContext: ReturnType<typeof createFctIriContext>): string {
  // An empty search means browse without full-text matching. Virtuoso FCT treats
  // <text></text> as a search for the placeholder token (NULL), not as no filter.
  // Keep the empty text node in the client query tree, but omit it on the wire.
  if (node.name === "text" && !(node.text ?? "").trim() && node.children.length === 0) return "";

  // The query controller stores FCT IRI values as expanded IRIs. Compact
  // them here through the shared Sheet/built-in/nsN CURIE registry, declaring
  // only the prefixes actually used by the serialized query.
  const nodeAttributes = Object.fromEntries(Object.entries({ ...node.attributes, id: node.id }).map(([name, value]) => [
    name,
    ["iri", "property", "predicate", "datatype", "sourceValuePredicate"].includes(name) ? (iriContext.compact(value) ?? value) : value,
  ]));
  const attributes = Object.entries(nodeAttributes)
    .filter(([name]) => !(node.name === "view" && ["indexLang", "order", "sort"].includes(name)))
    .map(([name, value]) => ` ${name}="${escapeXml(value)}"`)
    .join("");

  if (node.name === "view" || node.name === "a") return `<${node.name}${attributes}/>`;

  // Serialize the value text as supplied by the query tree. XML escaping
  // protects the document syntax; it must not add SPARQL IRI delimiters.
  const textContent = node.text ?? "";
  const valueText = node.name === "value" && ["uri", "url"].includes((node.attributes.datatype ?? "").toLowerCase())
    ? (iriContext.compact(textContent) ?? textContent)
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
      .map((child) => serializeNode(child, iriContext)),
    ...node.children
      .filter((child) => child.name === "view")
      .map((child) => serializeNode(child, iriContext)),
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
  const xmlBody = serializedTree.children.map(node => serializeNode(node, iriContext)).join("");
  const usedPrefixes = new Set<string>();
  const expressionAttributes = new Set(["addr", "inference", "sort-asc", "sort-desc", "bucket-expr", "expression", "kindFilter"]);
  const iriAttributes = new Set(["iri", "property", "predicate", "datatype", "sourceValuePredicate"]);
  const addExpressionPrefixes = (source: string) => {
    // Ignore quoted literals and absolute <IRIs>; only CURIE-like tokens in
    // expression syntax contribute namespace declarations.
    iriContext.collectExpressionPrefixes(source);
    let code = "", quote = "", inIri = false, escaped = false;
    for (let index = 0; index < source.length; index++) {
      const character = source[index];
      if (quote) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === quote) quote = "";
        code += " ";
        continue;
      }
      if (inIri) {
        if (character === ">") inIri = false;
        code += " ";
        continue;
      }
      if (character === '"' || character === "'") { quote = character; code += " "; continue; }
      if (character === "<" && /^[A-Za-z][A-Za-z0-9+.-]*:/.test(source.slice(index + 1))) {
        inIri = true; code += " "; continue;
      }
      code += character;
    }
    for (const match of code.matchAll(/(?:^|[^A-Za-z0-9_-])([A-Za-z][A-Za-z0-9_-]*):(?=[A-Za-z0-9_])/g))
      usedPrefixes.add(match[1]);
  };
  const collectUsedPrefixes = (node: FctQueryNode) => {
    for (const [name, value] of Object.entries(node.attributes)) {
      if (iriAttributes.has(name)) addExpressionPrefixes(iriContext.compact(value) ?? value);
      else if (expressionAttributes.has(name)) addExpressionPrefixes(value);
    }
    if (node.name === "value" && ["uri", "url"].includes((node.attributes.datatype ?? "").toLowerCase()))
      addExpressionPrefixes(iriContext.compact(node.text ?? "") ?? node.text ?? "");
    node.children.forEach(collectUsedPrefixes);
  };
  serializedTree.children.forEach(collectUsedPrefixes);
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
      .map((child) => serializeNode(child, iriContext))
      .join("") +
    serializedTree.children
      .filter((child) => child.name === "view")
      .map((child) => serializeNode(child, iriContext))
      .join("") +
    `</query>`
  );
}

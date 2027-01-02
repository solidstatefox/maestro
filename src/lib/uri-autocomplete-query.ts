import { isRootUriOrPrefix } from "@/lib/root-uri-policy";
import { readUriAutocompleteSettings } from "@/lib/uri-autocomplete-settings";
import { buildVirtuosoFullTextExpression } from "@/lib/virtuoso-full-text";
import { getCachedGraphServerCompilerProfile } from "@/lib/graph-server-compiler-profile-cache";
import { createSparqlBuilder } from "@/lib/sparql-builder";
/** Search the selected endpoint's verified text index when available, otherwise
 * use portable SPARQL 1.1 substring matching. IRI rank is likewise conditional
 * on the selected Sheet metadata's positive capability probe. */
const MAX_PREFIX = 160;
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const RDFS_SUBCLASS = "http://www.w3.org/2000/01/rdf-schema#subClassOf";
const RDFS_LABEL = "http://www.w3.org/2000/01/rdf-schema#label";
const validIri = (raw: string) => /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(raw);

/** A single ranked, indexed signal-high query and optional class enrichment.
 * The inner SELECT fixes the TOP N distinct *resource URIs* BEFORE the class
 * join: many rdf:types can never consume suggestions or alter ranking.
 * Labels use FCT signal-high's exact predicate + case-insensitive lexical
 * equality, with a verified vendor index when available. Unknown endpoints
 * never receive Virtuoso-only functions or predicates.
 * The UI's selected signal-high label predicates are passed explicitly.
 * Language-neutral/typed values are never discarded merely for lacking a
 * language tag; the existing FCT text-query matching semantics are retained.
 */
export function createRootUriAutocompleteQuery(
  input: string,
  addr: string,
  options = readUriAutocompleteSettings(),
  propertyUris: readonly string[] = [RDFS_LABEL],
): string | null {
  const text = input.trim();
  if (!addr.includes("@") || text.length < 1 || text.length > MAX_PREFIX ||
      isRootUriOrPrefix(text) || /[\x00-\x1f<>"{}|^`\\]/.test(text)) return null;
  const endpoint = addr.slice(addr.indexOf("@") + 1);
  try { if (!["http:", "https:"].includes(new URL(endpoint).protocol)) return null; }
  catch { return null; }
  const properties = [...new Set(propertyUris)].filter(validIri);
  if (!properties.length || properties.length !== new Set(propertyUris).size) return null;
  const profile = getCachedGraphServerCompilerProfile(endpoint);
  const builder=createSparqlBuilder(profile);
  const matchPlan=builder.buildTextSearch(text,"?matchedLabel");
  const useBif = matchPlan.kind === "virtuoso";
  const operand = useBif ? buildVirtuosoFullTextExpression(text) : null;
  if (useBif && !operand) return null;
  const tokens = text.match(/[\p{L}\p{N}_]+/gu) ?? [];
  if (!tokens.length) return null;
  const limit = Math.max(1, Math.min(10, Math.trunc(options.limit)));
  const graph = addr.slice(0, addr.indexOf("@"));
  const scope = validIri(graph) && graph !== "$ALL$" ? graph : null;
  const portableFilters = tokens.map(token => "CONTAINS(LCASE(STR(?matchedLabel)), " + JSON.stringify(token.toLowerCase()) + ")").join(" && ");
  const triple = useBif
    ? "?uri ?matchedPredicate ?matchedLabel .\n      ?matchedLabel bif:contains " + JSON.stringify(operand) + " ."
    : "?uri ?matchedPredicate ?matchedLabel .\n      FILTER (" + portableFilters + ")";
  const candidate = scope ? `GRAPH <${scope}> { ${triple} }` : triple;
  const typeTriple = `?uri <${RDF_TYPE}> ?type .`;
  const types = scope ? `GRAPH <${scope}> { ${typeTriple} }` : typeTriple;
  const subClassTriples = `?uri <${RDF_TYPE}> ?moreSpecificType .
        ?moreSpecificType <${RDFS_SUBCLASS}>+ ?type .`;
  const subClasses = scope ? `GRAPH <${scope}> { ${subClassTriples} }` : subClassTriples;
  const allowed = properties.map(uri => `<${uri}>`).join(", ");
  const resourceRank=builder.buildResourceRank("?uri");
  const rankOrders=resourceRank.kind==="virtuoso-long-iri-rank"
    ? builder.buildOrderByClause([
        {expression:"?uri",direction:"DESC",resourceRank:true},
        {expression:"STR(?uri)",direction:"ASC"},
      ]).map(order=>\`\${order.direction}(\${order.expression})\`)
    : ["ASC(STR(?uri))"];
  const innerQuery=builder.buildQuery({
    kind:"select",
    projections:["?uri","(SAMPLE(?matchedLabel) AS ?label)"],
    where:[
      candidate,
      \`FILTER(?matchedPredicate IN (\${allowed}))\`,
      "FILTER(isIRI(?uri) && isLiteral(?matchedLabel))",
      \`FILTER(LCASE(STR(?matchedLabel)) = \${JSON.stringify(text.toLowerCase())})\`,
    ],
    groupBy:["?uri"],
    orderBy:rankOrders,
    limit,
  });
  const classEnrichment=[
    types,
    "FILTER(isIRI(?type))",
    \`FILTER NOT EXISTS { \${subClasses} FILTER(?moreSpecificType != ?type) }\`,
  ].join("\n");
  return builder.buildQuery({
    kind:"select",
    projections:["?uri","?label","?type"],
    where:[\`{ \${innerQuery} }\`,\`OPTIONAL {\n\${classEnrichment}\n}\`],
    orderBy:[...rankOrders,"ASC(STR(?type))"],
    prefixes:useBif?[{prefix:"bif",iri:"http://www.openlinksw.com/schemas/bif#"}]:[],
  });
}
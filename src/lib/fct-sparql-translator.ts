import { FCT_VIEW_TYPES, isFctViewType, MAX_PREDICATE_ANALYSIS_CANDIDATES, DEFAULT_PREDICATE_ANALYSIS_CANDIDATES, MAX_PREDICATE_ANALYSIS_INCIDENCE_ROWS, DEFAULT_PREDICATE_ANALYSIS_INCIDENCE_ROWS, type FctViewType, predicateRankAlgorithm, type PredicateRankAlgorithm, predicateSynsetAlgorithm, type PredicateSynsetAlgorithm, parseFctViewTimeout } from "./fct-view-types";
import { isBlankNodeTerm, bnodeDescribeBounds, RDF_REST_IRI } from "./bnode";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { normalizeFctValue } from "./fct-value-policy";
import { guardedNumericRangeFilter, numericLexicalEligible, safeLexicalNumericCast } from "./virtuoso-numeric-coercion";
import { buildVirtuosoFullTextExpression } from "./virtuoso-full-text";
import { ALL_GRAPHS } from "./graph-address-mode";
import { getPath, getReferencePath, indexFctPaths, type FctPathHop } from "./fct-get-path";
import { inspectFctValueReferences, type ReferenceNode } from "./fct-value-references";
import { effectiveMaestroLanguage, validMaestroLanguage } from "./maestro-language";
import type { TensorEvidenceBranch } from "./tensor/compiler";
import { validateTensorEvidenceLimit } from "./tensor/evidence-limits";
import type { TensorEvidenceProjection } from "./tensor/evidence";
import { sankeyEvidencePaths } from "./sankey-evidence";
import { fctVar, fctOutputVar, fctTextValueVar, fctTextPredicateVar, fctTextResourceTypeVar, validateInlineFctExpression, allowedBifFunctionsFromChain } from "./fct-inline-expressions";
import { validateDerivedSparqlBlock } from "./fct-sparql-block";
import { createFctIriContext, type FctIriContext } from "./fct-iri";
import type { GraphServerCompilerProfile } from "./sparql-fragment-factories";
import { createSparqlBuilder, type SparqlBuilder, type SparqlBuilderDirective } from "./sparql-builder";
import { browserLog } from "./maestro-client-logging";
import { getCachedGraphServerCompilerProfile } from "./graph-server-compiler-profile-cache";

type XmlNode = {
  name: string;
  attributes: Record<string, string>;
  text: string;
  children: XmlNode[];
  /** Namespace bindings inherited from ancestors, with local declarations shadowing them. */
  namespaceBindings: Readonly<Record<string, string>>;
  iriContext: FctIriContext;
};

/** Internal compiler pass; never supplied in FCT XML or exposed as another view. */
/** Structural ranking and clustering use the original incidence stream.
 * FUR has independent population, coverage and value-frequency projections.
 * No projection serializes discovered predicate IRIs into VALUES. */
export type PredicateAnalysisStage = { kind: "incidence" | "coverage" | "value-counts"; offset: number; limit: number }
  | { kind: "population" };

/** Internal, read-only correlated projection. Not a public FCT view or route. */
export type TensorEvidenceStage = { branches: readonly TensorEvidenceBranch[]; maxRows: number };
export type FctSparqlView = FctViewType;
export type CompiledFctQuery = {
  query: string;
  /** One-shot diagnostic describing the compiler-selected query language anchor. */
  languageFilterTrace?: string;
  /** Canonical root Query Tree ID used to derive compiler projection names. */
  rootNodeId?: string;
  tensorEvidence?: TensorEvidenceProjection;
  view: FctSparqlView;
  limit: number;
  offset: number;
  timeoutMs: number;
  maxPredicateCandidates?: number;
  maxPredicateIncidenceRows?: number;
  predicateRankAlgorithm?: PredicateRankAlgorithm;
  predicateSynset?: { algorithm: PredicateSynsetAlgorithm; carrier: string; confidenceN: number; budgetQuery: string; ruleBudgetQuery?: string; pairCandidate?: string };
  target: string;
  focusRelationship?: { predicate: string; direction: "forward" | "reverse" };
  graphOnly: boolean;
  countOnly: boolean;
  /** A discovery GRAPH ?g query has a data-binding pattern, not an empty body. */
  graphDiscoveryHasSourcePattern?: boolean;
  /** Scoped personal-status constraints, resolved against session graphs on the server. */
  statusBindings: Array<{ variable: string; uri: string; addr?: string }>;
  /** Unpaginated datatype distribution over exactly the same facet-value scope. */
  datatypeEvidenceQuery?: string;
  datatypeEvidenceViewId?: string;
  datatypeEvidenceNodeId?: string;
  datatypeEvidencePredicate?: string;
  /** Cheap population-scoped ASK; omit aggregate for resource-only properties. */
  datatypeLiteralProbeQuery?: string;
  /** A literal-focused DESCRIBE projects incoming Roles as SPARQL SELECT triples. */
  describeLiteral?: boolean;
  /** Opt-in bnode closure uses typed SELECT triples in a single response. */
  describeExpanded?: boolean;
  describeMaxTriples?: number;
  badgeColumns?: Array<{ colName: string; property: string; direction: "forward" | "reverse" }>;
  /** XML projection columns identified by query-tree IDs (anchor IDs for multihop). */
  listValueProjections?: Array<{ id: string; property: string; direction: "forward" | "reverse"; path?: string[]; hops?: FctPathHop[]; boundValues?: SparqlBindingTerm[]; ref?: string }>;
  /** Explicit resource page order; merge-values cannot reorder or omit it. */
  resourcePage?: SparqlBindingTerm[];
  projectionScope?: string;
  /** Internal SPARQL binding to legacy FCT/protocol binding (server adapter only). */
  bindingAliases?: Record<string, string>;
};

/*
 * Deliberately small SPARQL AST. This is the supported SPARQL subset used by
 * the FCT translator, including Virtuoso's DEFINE, bif:contains and quad-map
 * forms. Query generation must go through serializeSparqlQuery(); compiler
 * code must not assemble SPARQL text fragments itself.
 */
export type SparqlTerm =
  | { kind: "variable"; name: string }
  | { kind: "iri"; value: string }
  | { kind: "literal"; value: string; language?: string; datatype?: SparqlTerm }
  | { kind: "raw-term"; value: string };

export type SparqlExpression =
  | { kind: "term"; term: SparqlTerm }
  | { kind: "binary"; operator: string; left: SparqlExpression; right: SparqlExpression; diagnosticCallerId?: string }
  | { kind: "function"; name: string; args: SparqlExpression[] }
  | { kind: "aggregate"; name: "COUNT" | "SAMPLE" | "MAX" | "SUM"; distinct: boolean; expression: SparqlExpression }
  | { kind: "in"; value: SparqlExpression; options: SparqlTerm[] };

export type SparqlPattern =
  | { kind: "triple"; subject: SparqlTerm; predicate: SparqlTerm; object: SparqlTerm; options?: SparqlDirective[] }
  | { kind: "path"; subject: SparqlTerm; predicate: SparqlTerm; modifier: "*"; object: SparqlTerm }
  | { kind: "property-path"; subject: SparqlTerm; steps: readonly { iri: string; inverse: boolean }[]; modifier: "*" | "+"; object: SparqlTerm }
  | { kind: "bind"; expression: SparqlExpression; as: SparqlTerm }
  | { kind: "full-text"; value: SparqlTerm; search: SparqlTerm }
  | { kind: "filter"; expression: SparqlExpression; mandatoryIriEquality?: true; diagnosticCallerId?: string }
  | { kind: "values"; variable: SparqlTerm; values: SparqlTerm[] }
  | { kind: "group"; patterns: SparqlPattern[] }
  | { kind: "union"; branches: SparqlPattern[][] }
  | { kind: "exists"; patterns: SparqlPattern[] }
  | { kind: "not-exists"; patterns: SparqlPattern[] }
  | { kind: "optional"; patterns: SparqlPattern[] }
  | { kind: "graph"; graph: SparqlTerm; patterns: SparqlPattern[] }
  | { kind: "service"; endpoint: SparqlTerm; patterns: SparqlPattern[] }
  | { kind: "subquery"; query: SparqlSelectQuery }
  | { kind: "quad-map"; map: SparqlTerm; graph: SparqlTerm; patterns: SparqlPattern[] }
  | { kind: "raw-pattern"; value: string };

type FctValueReferenceResolver = {
  subjects: ReadonlyMap<string, string>;
  rootId: string;
  buildPopulation: (targetId: string, valueId: string, ancestors: ReadonlySet<string> | undefined, member: SparqlTerm) => SparqlSelectQuery;
  ancestors?: ReadonlySet<string>;
};

export type SparqlProjection = { expression: SparqlExpression; as?: SparqlTerm };
export type SparqlOrder = { expression: SparqlExpression; direction: "ASC" | "DESC" };
export type SparqlDirective = SparqlBuilderDirective;
export type SparqlSelectQuery = {
  kind: "select" | "describe" | "ask";
  describe?: SparqlTerm;
  preserveScopeBindings?: boolean;
  directives: SparqlDirective[];
  distinct?: boolean;
  projections: SparqlProjection[];
  where: SparqlPattern[];
  groupBy?: SparqlExpression[];
  orderBy?: SparqlOrder[];
  limit?: number;
  offset?: number;
};

type SparqlDocument = { kind: "document"; query: SparqlSelectQuery; iriContext: FctIriContext; serverProfile?: GraphServerCompilerProfile; toString(): string };

class SparqlQueryDocument implements SparqlDocument {
  readonly kind = "document" as const;

  constructor(readonly query: SparqlSelectQuery, readonly iriContext: FctIriContext = createFctIriContext(), readonly serverProfile?: GraphServerCompilerProfile) {}

  toString(): string {
    return serializeSparqlQuery(this);
  }
}

const parser = new XMLParser({
  // Namespace declarations and qualified attributes (notably xmlns:prefix
  // and xml:lang) are compiler input. Preserve qualified names here; toNode
  // resolves explicit FCT element prefixes against their in-scope namespace.
  removeNSPrefix: false,
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  parseTagValue: false,
  // Preserve source text here; FCT value normalization is explicit and shared.
  trimValues: false,
});

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const RDFS_SUBCLASS_OF = "http://www.w3.org/2000/01/rdf-schema#subClassOf";


const variable = (name: string): SparqlTerm => ({ kind: "variable", name: name.replace(/^\?/, "") });
const iriTerm = (value: string): SparqlTerm => ({ kind: "iri", value });
const literalTerm = (value: string, language?: string, datatype?: SparqlTerm): SparqlTerm => ({ kind: "literal", value, ...(language ? { language } : {}), ...(datatype ? { datatype } : {}) });
const termExpr = (term: SparqlTerm): SparqlExpression => ({ kind: "term", term });
export type SparqlExpr = SparqlExpression;
export type SparqlGroupPattern = SparqlPattern;
export type SparqlPath = Readonly<{kind:"any-path";iris:readonly SparqlTerm[]}> | Readonly<{kind:"one-or-more";iri:SparqlTerm}>;
/** Constructors take a term or an expression; their kinds never overlap. */
const asExpr = (value:SparqlTerm|SparqlExpression):SparqlExpression =>
  value.kind==="variable"||value.kind==="iri"||value.kind==="literal"||value.kind==="raw-term" ? termExpr(value) : value;
export const literal = (value:string|boolean):SparqlExpression => termExpr(typeof value==="boolean" ? {kind:"raw-term",value:String(value)} : literalTerm(value));
export const call = (name:string,...args:(SparqlTerm|SparqlExpression)[]):SparqlExpression => ({kind:"function",name,args:args.map(asExpr)});
export const filter = (expression:SparqlExpression):SparqlPattern => ({kind:"filter",expression});
export const bind = (expression:SparqlTerm|SparqlExpression,as:SparqlTerm):SparqlPattern => ({kind:"bind",expression:asExpr(expression),as});
export const values = (target:SparqlTerm,terms:readonly SparqlTerm[]):SparqlPattern => ({kind:"values",variable:target,values:[...terms]});
export const optional = (...patterns:SparqlPattern[]):SparqlPattern => ({kind:"optional",patterns});
export const union = (...branches:SparqlPattern[][]):SparqlPattern => ({kind:"union",branches});
export function triple(subject:SparqlTerm,predicate:SparqlTerm|SparqlPath,object:SparqlTerm):SparqlPattern {
 if("kind" in predicate && predicate.kind==="any-path") return {kind:"property-path",subject,steps:predicate.iris.flatMap(item=>[{iri:(item as Extract<SparqlTerm,{kind:"iri"}>).value,inverse:false},{iri:(item as Extract<SparqlTerm,{kind:"iri"}>).value,inverse:true}]),modifier:"*",object};
 if("kind" in predicate && predicate.kind==="one-or-more") return {kind:"property-path",subject,steps:[{iri:(predicate.iri as Extract<SparqlTerm,{kind:"iri"}>).value,inverse:false}],modifier:"+",object};
 return {kind:"triple",subject,predicate:predicate as SparqlTerm,object};
}
export function fctVariable(name:string):SparqlTerm {
 const bare=name.replace(/^\?/,"");
 if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(bare))throw new Error("Invalid SPARQL variable name.");
 return variable(bare);
}
export function fctIri(value:string):SparqlTerm {
 if(!isSafeAbsoluteIri(value))throw new Error("Invalid SPARQL IRI.");
 return iriTerm(value);
}
export const fctLiteral = literalTerm;
export const fctIn = (value:SparqlTerm|SparqlExpression,options:readonly SparqlTerm[]):SparqlExpression => ({kind:"in",value:asExpr(value),options:[...options]});

const binary = (operator: string, left: SparqlExpression, right: SparqlExpression): SparqlExpression => ({ kind: "binary", operator, left, right });
export const fctBinary = (operator:string,left:SparqlTerm|SparqlExpression,right:SparqlTerm|SparqlExpression):SparqlExpression => binary(operator,asExpr(left),asExpr(right));

/** Parse producer-supplied SPARQL ORDER BY expressions.
 * sort-asc/sort-desc are an opaque producer contract: the compiler does not
 * resolve FCT node IDs, rewrite variables, or infer provider semantics. */
function parseFctSortOrders(root: XmlNode, viewNode: XmlNode | null, serverProfile?: GraphServerCompilerProfile): SparqlOrder[] {
  const ascending = (viewNode?.attributes["sort-asc"] ?? "").trim();
  const descending = (viewNode?.attributes["sort-desc"] ?? "").trim();
  if (ascending && descending) throw new Error("Malformed FCT Query: specify either sort-asc or sort-desc, not both.");
  const source = ascending || descending;
  if (!source) return [];
  const knownNodeIds = new Set<string>();
  const collectIds = (node: XmlNode) => {
    const id = node.attributes.id ?? "";
    if (/^[a-z][a-z0-9]*$/.test(id)) knownNodeIds.add(id);
    for (const child of node.children) collectIds(child);
  };
  collectIds(root);
  if (source.length > 8192) throw new Error("Malformed FCT Query: sort expression exceeds 8192 characters.");
  const expressions: string[] = [];
  let start = 0, depth = 0, quote = "", iri = false, escaped = false;
  const fail = (): never => { throw new Error("Malformed FCT Query: invalid producer-supplied ORDER BY expression."); };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = "";
      continue;
    }
    if (iri) { if (ch === ">") iri = false; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === "<" && /[A-Za-z][A-Za-z0-9+.-]*:/.test(source.slice(i + 1))) { iri = true; continue; }
    if (ch === "{" || ch === "}" || ch === ";" || ch === "#" || ch.charCodeAt(0) < 0x20) fail();
    if (ch === "(") depth++;
    else if (ch === ")") { if (--depth < 0) fail(); }
    else if (ch === "," && depth === 0) {
      const expression = source.slice(start, i).trim();
      if (!expression) fail();
      expressions.push(expression);
      start = i + 1;
    }
  }
  if (quote || iri || depth !== 0) fail();
  const last = source.slice(start).trim();
  if (!last) fail();
  expressions.push(last);
  const builder = createSparqlBuilder(serverProfile);
  const parsed=expressions.map(sourceExpression => {
    const explicit = /^(ASC|DESC)\s*\(([\s\S]+)\)$/i.exec(sourceExpression);
    const rawExpression = explicit ? explicit[2].trim() : sourceExpression;
    if (!rawExpression) fail();
    if (/(?:<LONG::IRI_RANK>|\bIRI_RANK)\s*\(/i.test(rawExpression) && !builder.supportsIriRank)
      throw new Error("Malformed FCT Query: IRI_RANK sorting requires a verified Virtuoso capability.");
    const expression = builder.buildSortExpression(rawExpression);
    const withoutLiterals = expression.replace(/"[^"]*"|'[^']*'/g, "").replace(/<[^>]*>/g, "");
    const referencedIds = [...withoutLiterals.matchAll(/\?([a-z][a-z0-9]*)/g)].map(match => match[1]);
    if (!referencedIds.length || referencedIds.some(id => !knownNodeIds.has(id))) {
      browserLog.error("fct.sort.compile.rejected", { count:referencedIds.length, itemCount:knownNodeIds.size });
      throw new Error("Malformed FCT Query: sort expression references an unknown FCT node ID.");
    }
    const direction=explicit ? explicit[1].toUpperCase() as "ASC"|"DESC" : ascending ? "ASC" : "DESC";
    browserLog.info("fct.sort.compile.accepted", { count:referencedIds.length, direction });
    return {expression,direction};
  });
  return builder.buildOrderByClause(parsed).map(order=>({
    expression:termExpr({kind:"raw-term",value:order.expression}),direction:order.direction,
  }));
}

/** Parse the bounded, read-only expression fragment carried by kindFilter.
 * This grammar is generic: no Kind identifiers, registry or runtime state.
 * Only the reserved operand is substituted; literals and IRIs remain intact.
 * Reject anything outside the expression grammar before serialization. */
export function bindFctFilterExpression(raw:string, operand:string):string {
  const fail=():never=>{throw new Error("Malformed FCT Query: invalid kindFilter expression.");};
  if(raw.length>32768 || !raw.trim())return fail();
  const lexer=/\s*(\?value\b|&&|\|\||!=|!|[(),]|"(?:[^"\\\x00-\x1f]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*"|<[A-Za-z][A-Za-z0-9+.-]*:[^<>"{}|^`\\\s]*>|[A-Za-z][A-Za-z0-9_:]*)/gy;
  const tokens:string[]=[];
  for(let pos=0;pos<raw.length;) {
    if(!raw.slice(pos).trim())break;
    lexer.lastIndex=pos;
    const match=lexer.exec(raw);
    if(!match || tokens.length>=2048)return fail();
    tokens.push(match[1]);pos=lexer.lastIndex;
  }
  let cursor=0, depth=0;
  const take=(expected?:string):string=>{
    const token=tokens[cursor++];
    if(token===undefined || (expected!==undefined && token!==expected))return fail();
    return token;
  };
  const peek=()=>tokens[cursor];
  const functions:Readonly<Record<string,number>>={isIRI:1,isLiteral:1,isBlank:1,isNumeric:1,"bif:isstring":1,STR:1,DATATYPE:1,REGEX:3};
  function primary():string {
    if(++depth>64)return fail();
    const token=take();let result:string;
    if(token==="("){result=`(${expression()})`;take(")");}
    else if(token==="?value")result=operand;
    else if(token.startsWith('"')){
      const value=JSON.parse(token) as string;
      // Canonicalize escapes, so e.g. a Unicode escape cannot introduce
      // syntax when the endpoint parses the generated SPARQL.
      if(/[\x00-\x07\x0b\x0e-\x1f]/.test(value))return fail();
      result=JSON.stringify(value);
    }
    else if(token.startsWith("<"))result=token;
    else if(Object.prototype.hasOwnProperty.call(functions,token)) {
      take("(");const args:string[]=[];
      for(let i=0;i<functions[token];i++){if(i)take(",");args.push(expression());}
      take(")");result=`${token}(${args.join(", ")})`;
    }else return fail();
    --depth;return result;
  }
  function unary():string {
    if(peek()==="!"){take("!");if(++depth>64)return fail();const child=unary();--depth;return `!${child}`;}
    let value=primary();
    if(peek()==="!="){take("!=");value+=` != ${primary()}`;}
    if(peek()==="IN"){
      take("IN");take("(");const items:string[]=[];
      do {const iri=take();if(!iri.startsWith("<"))return fail();items.push(iri);if(peek()!==",")break;take(",");}while(true);
      take(")");value+=` IN (${items.join(", ")})`;
    }
    return value;
  }
  function conjunction():string {let value=unary();while(peek()==="&&"){take();value+=` && ${unary()}`;}return value;}
  function expression():string {let value=conjunction();while(peek()==="||"){take();value+=` || ${conjunction()}`;}return value;}
  const result=expression();if(cursor!==tokens.length || !tokens.includes("?value"))return fail();
  return result;
}
function withoutNodeRangeFilters(patterns: SparqlPattern[], nodeIds: ReadonlySet<string>): SparqlPattern[] {
  const result: SparqlPattern[] = [];
  for (const pattern of patterns) {
    if (pattern.kind === "filter" && pattern.diagnosticCallerId && nodeIds.has(pattern.diagnosticCallerId)) continue;
    if (pattern.kind === "union") {
      result.push({ ...pattern, branches: pattern.branches.map(branch => withoutNodeRangeFilters(branch, nodeIds)) });
      continue;
    }
    if (pattern.kind === "subquery") {
      result.push({ ...pattern, query: { ...pattern.query, where: withoutNodeRangeFilters(pattern.query.where, nodeIds) } });
      continue;
    }
    if ("patterns" in pattern) {
      result.push({ ...pattern, patterns: withoutNodeRangeFilters(pattern.patterns, nodeIds) });
      continue;
    }
    result.push(pattern);
  }
  return result;
}

function viewValueFilter(attributes:Record<string,string>|undefined, term:SparqlTerm, iriContext: FctIriContext = createFctIriContext()):SparqlPattern[] {
  const raw=attributes?.kindFilter?.trim();
  if(!raw){
    if(attributes?.kind && attributes.kind!=="all")throw new Error("Malformed FCT Query: selected view kind requires kindFilter.");
    return [];
  }
  return [{kind:"filter",expression:termExpr({kind:"raw-term",value:`(${bindFctFilterExpression(raw,serializeTerm(term, iriContext))})`})}];
}

function compactRawSparqlIris(source: string, iriContext: FctIriContext): string {
  let output = "", quote = "", escaped = false;
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (quote) {
      output += character;
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      output += character;
      continue;
    }
    if (character === "<") {
      const end = source.indexOf(">", index + 1);
      const candidate = end > index ? source.slice(index + 1, end) : "";
      if (end > index && /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s<>]+$/.test(candidate)) {
        const curie = iriContext.compact(candidate);
        if (curie) {
          output += curie;
          index = end;
          continue;
        }
        // Absolute IRIs such as a graph namespace ending in "/" have no
        // non-empty QName local part. They remain valid SPARQL IRIs.

      }
    }
    output += character;
  }
  return output;
}

function serializeTerm(term: SparqlTerm, iriContext: FctIriContext = createFctIriContext()): string {
  switch (term.kind) {
    case "variable": return `?${term.name}`;
    case "iri": {
      const curie = iriContext.compact(term.value);
      return curie ?? `<${term.value}>`;
    }
    case "raw-term": return compactRawSparqlIris(term.value, iriContext);
    case "literal": {
      // Prefer single-quoted syntax when it preserves Virtuoso's documented
      // full-text form, e.g. '"Glossary*"'. Otherwise use escaped double quotes.
      const quote = term.value.includes('"') && !term.value.includes("'") ? "'" : '"';
      const escaped = term.value
        .replace(/\\/g, "\\\\")
        .replace(new RegExp(quote, "g"), `\\${quote}`)
        .replace(/\r/g, "\\r")
        .replace(/\n/g, "\n")
        .replace(/\t/g, "\\t");
      const value = `${quote}${escaped}${quote}`;
      if (term.language) return `${value}@${term.language}`;
      if (term.datatype) return `${value}^^${serializeTerm(term.datatype, iriContext)}`;
      return value;
    }
  }
}

function serializeExpression(expression: SparqlExpression, iriContext: FctIriContext = createFctIriContext()): string {
  switch (expression.kind) {
    case "term": return serializeTerm(expression.term, iriContext);
    case "binary": return `(${serializeExpression(expression.left, iriContext)} ${expression.operator} ${serializeExpression(expression.right, iriContext)})`;
    case "function": return `${expression.name}(${expression.args.map(item => serializeExpression(item, iriContext)).join(", ")})`;
    case "aggregate": return `${expression.name}(${expression.distinct ? "DISTINCT " : ""}${serializeExpression(expression.expression, iriContext)})`;
    case "in": return `(${serializeExpression(expression.value, iriContext)} IN (${expression.options.map(term => serializeTerm(term, iriContext)).join(", ")}))`;
  }
}

/** Collect adjacent FILTER expressions and serialize them together.
 * The collection is deliberately scope-local: serializePatterns creates a
 * fresh instance for each WHERE/group/GRAPH/OPTIONAL/UNION body.
 */
class SparqlFilter {
  private readonly expressions: Array<{ expression: SparqlExpression; callerId?: string }> = [];

  add(expression: SparqlExpression, callerId?: string): void {
    this.expressions.push({ expression, callerId });
  }

  toString(depth = 0, iriContext: FctIriContext = createFctIriContext()): string {
    if (!this.expressions.length) return "";
    const indent = "  ".repeat(depth);
    return this.expressions
      .map(({ expression, callerId }) => `${callerId ? `${indent}# LANG caller: ${callerId}\n` : ""}${indent}FILTER ${serializeExpression(expression, iriContext)}`)
      .join("\n");
  }
}

/** For builder plans, whose callers do not emit a prefix table: never abbreviate IRIs. */
export function serializeStandalonePatterns(patterns: readonly SparqlPattern[]): string {
  return serializePatterns(patterns, 0, { ...createFctIriContext(), compact: () => undefined });
}

export function serializeFctPatterns(patterns: readonly SparqlPattern[], iriContext: FctIriContext = createFctIriContext()): string {
  return serializePatterns(patterns, 0, iriContext);
}

function serializePatterns(patterns: readonly SparqlPattern[], depth = 0, iriContext: FctIriContext = createFctIriContext(), serverProfile?: GraphServerCompilerProfile): string {
  const lines: string[] = [];
  let filters = new SparqlFilter();
  const flushFilters = () => {
    const serialized = filters.toString(depth, iriContext);
    if (serialized) lines.push(serialized);
    filters = new SparqlFilter();
  };
  for (const pattern of patterns) {
    if (pattern.kind === "filter") {
      filters.add(pattern.expression, pattern.diagnosticCallerId);
      continue;
    }
    flushFilters();
    lines.push(serializePattern(pattern, depth, iriContext, serverProfile));
  }
  flushFilters();
  return lines.filter(Boolean).join("\n");
}

function serializePattern(pattern: SparqlPattern, depth = 0, iriContext: FctIriContext = createFctIriContext(), serverProfile?: GraphServerCompilerProfile): string {
  const indent = "  ".repeat(depth);
  switch (pattern.kind) {
    case "triple": {
      const options = pattern.options?.length
        ? ` OPTION (${pattern.options.map((option) => `${option.name} ${serializeTerm(literalTerm(option.value), iriContext)}`).join(", ")})`
        : "";
      return `${indent}${serializeTerm(pattern.subject, iriContext)} ${serializeTerm(pattern.predicate, iriContext)} ${serializeTerm(pattern.object, iriContext)}${options} .`;
    }
    case "path": return `${indent}${serializeTerm(pattern.subject, iriContext)} ${serializeTerm(pattern.predicate, iriContext)}${pattern.modifier} ${serializeTerm(pattern.object, iriContext)} .`;
    case "property-path": {
      if (!pattern.steps.length) throw new Error("A SPARQL property path requires at least one step.");
      const path = pattern.steps.map(step => (step.inverse ? "^" : "") + serializeTerm(iriTerm(step.iri), iriContext)).join("|");
      return `${indent}${serializeTerm(pattern.subject, iriContext)} (${path})${pattern.modifier} ${serializeTerm(pattern.object, iriContext)} .`;
    }
    case "bind": return `${indent}BIND(${serializeExpression(pattern.expression, iriContext)} AS ${serializeTerm(pattern.as, iriContext)})`;
    case "full-text": return `${indent}${serializeTerm(pattern.value, iriContext)} bif:contains ${serializeTerm(pattern.search, iriContext)} .`;
    case "filter": return `${indent}FILTER ${serializeExpression(pattern.expression, iriContext)}`;
    case "values": return `${indent}VALUES ${serializeTerm(pattern.variable, iriContext)} { ${pattern.values.map(term => term.kind === "iri" ? `<${term.value}>` : serializeTerm(term, iriContext)).join(" ")} }`;
    case "group": return `${indent}{\n${serializePatterns(pattern.patterns, depth + 1, iriContext, serverProfile)}\n${indent}}`;
    case "union": return pattern.branches.map((branch) => `${indent}{\n${serializePatterns(branch, depth + 1, iriContext, serverProfile)}\n${indent}}`).join("\n" + indent + "UNION\n");
    case "exists": return `${indent}FILTER EXISTS {\n${serializePatterns(pattern.patterns, depth + 1, iriContext, serverProfile)}\n${indent}}`;
    case "not-exists": return `${indent}FILTER NOT EXISTS {\n${serializePatterns(pattern.patterns, depth + 1, iriContext, serverProfile)}\n${indent}}`;
    case "optional": return `${indent}OPTIONAL {\n${serializePatterns(pattern.patterns, depth + 1, iriContext, serverProfile)}\n${indent}}`;
    case "service": return `${indent}SERVICE ${serializeTerm(pattern.endpoint, iriContext)} {\n${serializePatterns(pattern.patterns, depth + 1, iriContext, serverProfile)}\n${indent}}`;
    case "graph": return `${indent}GRAPH ${serializeTerm(pattern.graph, iriContext)} {\n${serializePatterns(pattern.patterns, depth + 1, iriContext, serverProfile)}\n${indent}}`;
    case "subquery": return `${indent}{\n${serializeSparqlQuery(new SparqlQueryDocument(pattern.query, iriContext, serverProfile), false, false).split("\n").map((line) => `${indent}  ${line}`).join("\n")}\n${indent}}`;
    case "quad-map": return `${indent}quad map ${serializeTerm(pattern.map, iriContext)} { graph ${serializeTerm(pattern.graph, iriContext)} {\n${serializePatterns(pattern.patterns, depth + 2, iriContext, serverProfile)}\n${indent}  } }`;
    case "raw-pattern": return pattern.value.split("\n").map(line => `${indent}${line}`).join("\n");
  }
}

/** Scope-safe constant propagation for mandatory conjunctive graph patterns.
 * No lexical SPARQL rewriting, no numeric/literal identity conversion.
 * Complex scopes, inference, projections, expressions and external aliases
 * retain their original bindings. Subqueries are independent documents. */
function propagateMandatoryIris(query:SparqlSelectQuery):SparqlSelectQuery {
  if(query.preserveScopeBindings || query.directives.length || query.kind === "describe") return query;
  const wrapper=query.where.length===1 && query.where[0].kind==="graph" && query.where[0].graph.kind==="iri" ? query.where[0] : null;
  const patterns=wrapper ? wrapper.patterns : query.where;
  if(patterns.some(p=>p.kind!=="triple"&&p.kind!=="filter"&&p.kind!=="full-text" || p.kind==="triple"&&!!p.options?.length)) return query;
  type IriTerm=Extract<SparqlTerm,{kind:"iri"}>;
  const candidates=new Map<string,{term:IriTerm; filters:Set<SparqlPattern>; conflict:boolean}>();
  for(const p of patterns){
    if(p.kind!=="filter"||!p.mandatoryIriEquality)continue;
    const e=p.expression;
    const lhs=e.kind==="binary"&&e.operator==="="?e.left:e.kind==="in"&&e.options.length===1?e.value:null;
    const term=e.kind==="binary"&&e.right.kind==="term"?e.right.term:e.kind==="in"?e.options[0]:undefined;
    if(lhs?.kind!=="term"||lhs.term.kind!=="variable"||term?.kind!=="iri")continue;
    const name=lhs.term.name,existing=candidates.get(name);
    if(existing){existing.conflict ||= existing.term.value!==term.value;existing.filters.add(p);}
    else candidates.set(name,{term,filters:new Set([p]),conflict:false});
  }
  // Check exact AST variable identity, and conservatively check opaque terms
  // for references. False positives merely leave the original query intact.
  const mentions=(value:unknown,name:string):boolean=>{
    if(typeof value==="string")return new RegExp(`\\?${name}(?![a-zA-Z0-9_])`).test(value);
    if(!value||typeof value!=="object")return false;
    if(Array.isArray(value))return value.some(v=>mentions(v,name));
    const record=value as Record<string,unknown>;
    return record.kind==="variable"&&record.name===name||Object.values(record).some(v=>mentions(v,name));
  };
  const bindings=new Map<string,IriTerm>(), removed=new Set<SparqlPattern>();
  for(const [name,c] of candidates){
    if(c.conflict||!/^\w+$/.test(name))continue;
    if(mentions([query.projections,query.groupBy,query.orderBy],name))continue;
    // SELECT * (including raw projections) must not lose its bound columns.
    if(query.projections.some(p=>p.expression.kind==="term"&&p.expression.term.kind==="raw-term"&&p.expression.term.value==="*"))continue;
    if(!patterns.some(p=>p.kind==="triple"&&[p.subject,p.predicate,p.object].some(t=>t.kind==="variable"&&t.name===name)))continue;
    if(patterns.some(p=>!c.filters.has(p)&&(p.kind!=="triple"?mentions(p,name):[p.subject,p.predicate,p.object].some(t=>t.kind!=="variable"&&mentions(t,name)))))continue;
    bindings.set(name,c.term);for(const p of c.filters)removed.add(p);
  }
  if(!bindings.size)return query;
  const replace=(t:SparqlTerm):SparqlTerm=>t.kind==="variable"?bindings.get(t.name)??t:t;
  const optimized=patterns.filter(p=>!removed.has(p)).map(p=>p.kind==="triple"?{...p,subject:replace(p.subject),predicate:replace(p.predicate),object:replace(p.object)}:p);
  return {...query,where:wrapper?[{...wrapper,patterns:optimized}]:optimized};
}

/** Isolate independent mandatory constraints only when duplicate removal is
 * provably immaterial. Never move opaque expressions or cross graph scopes. */
function isolateExistentialConstraints(query: SparqlSelectQuery): SparqlSelectQuery {
  if (query.preserveScopeBindings || query.directives.length || query.kind !== "select") return query;
  const plainVariable = (e: SparqlExpression) => e.kind === "term" && e.term.kind === "variable";
  const safeProjection = (e: SparqlExpression) => plainVariable(e) ||
    (e.kind === "aggregate" && e.name === "COUNT" && e.distinct && plainVariable(e.expression));
  if (!query.projections.length || !query.projections.every(p => safeProjection(p.expression))) return query;
  if (!query.distinct && !query.projections.some(p => p.expression.kind === "aggregate")) return query;
  if (query.groupBy?.some(e => !plainVariable(e))) return query;
  // Ordering expressions can observe removed variables or nondeterminism.
  if (query.orderBy?.length) return query;
  const wrapper = query.where.length === 1 && query.where[0].kind === "graph" && query.where[0].graph.kind === "iri" ? query.where[0] : null;
  const patterns = wrapper ? wrapper.patterns : query.where;
  const variables = (value: unknown): Set<string> | null => {
    const names = new Set<string>();
    const walk = (x: unknown): boolean => {
      if (!x || typeof x !== "object") return true;
      if (Array.isArray(x)) return x.every(walk);
      const r = x as Record<string, unknown>;
      if (r.kind === "raw-term") return false;
      if (r.kind === "variable") { names.add(String(r.name)); return true; }
      return Object.values(r).every(walk);
    };
    return walk(value) ? names : null;
  };
  // Restrict filters to deterministic comparisons; full-text stays outside.
  const safeFilter = (e: SparqlExpression): boolean => e.kind === "term" ||
    (e.kind === "binary" && ["=", "!=", "<", ">", "<=", ">=", "&&", "||"].includes(e.operator) && safeFilter(e.left) && safeFilter(e.right)) || e.kind === "in";
  if (patterns.some(p => p.kind !== "triple" && p.kind !== "filter" && p.kind !== "full-text" ||
      p.kind === "triple" && !!p.options?.length || p.kind === "filter" && !safeFilter(p.expression))) return query;
  const refs = patterns.map(variables);
  if (refs.some(r => r === null)) return query;
  const live = variables([query.projections, query.groupBy]);
  if (!live) return query;
  for (let i = 0; i < patterns.length; i++) if (patterns[i].kind === "full-text") for (const v of refs[i]!) live.add(v);
  const keep = new Set<number>();
  // Transitive closure of all variables reachable from observable bindings.
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < patterns.length; i++) {
      if (keep.has(i) || ![...refs[i]!].some(v => live.has(v))) continue;
      keep.add(i); changed = true;
      for (const v of refs[i]!) live.add(v);
    }
  }
  const outer = patterns.filter((_, i) => keep.has(i));
  const independent = patterns.filter((_, i) => !keep.has(i));
  if (!outer.some(p => p.kind === "triple") || !independent.some(p => p.kind === "triple")) return query;
  const optimized: SparqlPattern[] = [...outer, {kind: "exists", patterns: independent}];
  return {...query, where: wrapper ? [{...wrapper, patterns: optimized}] : optimized};
}

function serializeSparqlQuery(document: SparqlDocument, optimize = true, includePrologue = true): string {
  const iriContext = document.iriContext;
  const query = optimize ? isolateExistentialConstraints(propagateMandatoryIris(document.query)) : document.query;
  // The FCT-specific AST owns RDF/SPARQL pattern semantics; the shared builder
  // owns complete query-document serialization for every Graph Server.
  const builder=createSparqlBuilder(document.serverProfile);
  const projections=query.projections.map(item=>item.as
    ? `(${serializeExpression(item.expression,iriContext)} AS ${serializeTerm(item.as,iriContext)})`
    : serializeExpression(item.expression,iriContext));
  const where=serializePatterns(query.where,0,iriContext,document.serverProfile);
  const groupBy=query.groupBy?.map(expression=>`(${serializeExpression(expression,iriContext)})`);
  const orderBy=query.orderBy?.map(item=>`${item.direction} (${serializeExpression(item.expression,iriContext)})`);
  const prefixSource=[projections.join("\n"),where,groupBy?.join(" "),orderBy?.join(" ")].filter(Boolean).join("\n");
  // The context tracks CURIEs emitted while serializing the complete AST.
  // Emit only QNames present in the final query, excluding literals and IRIs.
  const serializedPrefixes = new Set(iriContext.collectExpressionPrefixes(prefixSource));
  const hasVirtuosoBif = /\bbif:[A-Za-z_][A-Za-z0-9_]*/i.test(prefixSource);
  const declarations = { ...iriContext.declarations(), ...(hasVirtuosoBif ? { bif: "http://www.openlinksw.com/schemas/bif#" } : {}) };
  const prefixes = includePrologue ? Object.entries(declarations)
    .filter(([prefix]) => serializedPrefixes.has(prefix) || (prefix === "bif" && hasVirtuosoBif))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([prefix, iri]) => ({prefix,iri})) : [];
  return builder.buildQuery({
    kind:query.kind==="describe"?"describe":query.kind,
    ...(query.kind==="describe"&&query.describe?{describe:serializeTerm(query.describe,iriContext)}:{}),
    ...(query.kind==="select"?{projections,distinct:query.distinct}:{}),
    directives:query.directives,
    prefixes,
    where:[where],
    ...(groupBy?.length?{groupBy}:{}),
    ...(orderBy?.length?{orderBy}:{}),
    ...(query.limit!==undefined?{limit:query.limit}:{}),
    ...(query.offset!==undefined?{offset:query.offset}:{}),
  });
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function nodeText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value && typeof value === "object" && "#text" in value) return String((value as Record<string, unknown>)["#text"] ?? "");
  return "";
}

function toNode(name: string, value: unknown, inheritedNamespaces: Readonly<Record<string, string>> = {}, iriContext: FctIriContext = createFctIriContext()): XmlNode {
  const record = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const attributes = Object.fromEntries(Object.entries(record)
    .filter(([key, item]) => key.startsWith("@_") && item !== undefined && item !== null)
    .map(([key, item]) => [key.slice(2), String(item)]));
  const namespaceBindings: Record<string, string> = { ...inheritedNamespaces };
  for (const [attribute, namespace] of Object.entries(attributes)) {
    if (attribute === "xmlns") namespaceBindings[""] = namespace;
    else if (attribute.startsWith("xmlns:")) namespaceBindings[attribute.slice(6)] = namespace;
  }
  // FCT providers may serialize generated nodes with an explicit prefix
  // (for example <fct:view>) even when the surrounding query uses the
  // default namespace. Canonicalize only elements whose prefix resolves to
  // the FCT namespace; preserve unrelated qualified element names.
  const elementName = (() => {
    const separator = name.indexOf(":");
    if (separator <= 0) return name;
    const prefix = name.slice(0, separator);
    const namespace = namespaceBindings[prefix];
    return namespace === "http://openlinksw.com/services/facets/1.0"
      ? name.slice(separator + 1)
      : name;
  })();
  // FCT IRI-valued attributes are ordinary strings in XML. Resolve their
  // QName/CURIE values explicitly against the declarations in scope here.
  const iriAttributes = new Set(["iri", "property", "predicate", "datatype", "sourceValuePredicate", "src"]);
  for (const [attribute, lexical] of Object.entries(attributes)) {
    if (!iriAttributes.has(attribute)) continue;
    attributes[attribute] = iriContext.expand(lexical, namespaceBindings);
  }
  const children: XmlNode[] = [];
  for (const [childName, childValue] of Object.entries(record)) {
    if (childName.startsWith("@_") || childName === "#text") continue;
    // Explicit metadata whitelist: discard the entire Axis subtree before
    // reference inspection, view discovery or ordinary SPARQL compilation.
    if (childName === "axis") continue;
    for (const child of asArray(childValue)) children.push(toNode(childName, child, namespaceBindings, iriContext));
  }
  return {
    name: elementName, attributes,
    text: nodeText(record["#text"] ?? (typeof value === "string" ? value : "")),
    children, namespaceBindings: Object.freeze(namespaceBindings), iriContext,
  };
}

function isSafeAbsoluteIri(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^\`\\\u0000-\u0020]*$/.test(value);
}

function iri(value: string, iriContext?: FctIriContext, namespaceScope?: Readonly<Record<string, string>>): SparqlTerm | null {
  const trimmed = value.trim();
  const expanded = iriContext ? iriContext.expand(trimmed, namespaceScope) : trimmed;
  return isSafeAbsoluteIri(expanded) ? iriTerm(expanded) : null;
}

function collectFctXmlNamespaces(value: unknown): Readonly<Record<string,string>> {
  const namespaces: Record<string,string> = {};
  const ambiguous = new Set<string>();
  const visit = (current: unknown) => {
    if (!current || typeof current !== "object") return;
    if (Array.isArray(current)) { current.forEach(visit); return; }
    for (const [key, child] of Object.entries(current as Record<string,unknown>)) {
      if (key.startsWith("@_xmlns:") && typeof child === "string") {
        const prefix = key.slice(8), namespace = child.trim();
        if (!prefix || !isSafeAbsoluteIri(namespace)) continue;
        if (Object.prototype.hasOwnProperty.call(namespaces,prefix) && namespaces[prefix] !== namespace) {
          ambiguous.add(prefix); delete namespaces[prefix];
        } else if (!ambiguous.has(prefix)) namespaces[prefix] = namespace;
      } else if (!key.startsWith("@_")) visit(child);
    }
  };
  visit(value);
  return Object.freeze(namespaces);
}
function valueTerm(node: XmlNode, preserveLexicalForm = false): SparqlTerm | null {
  const datatype = (node.attributes.datatype ?? "").trim();
  const language = (node.attributes["xml:lang"] ?? node.attributes.lang ?? "").trim();
  const value = preserveLexicalForm ? node.text : normalizeFctValue(node.text);
  if (datatype.toLowerCase() === "uri" || datatype.toLowerCase() === "url") {
    return iri(value, node.iriContext, node.namespaceBindings);
  }
  if (isBlankNodeTerm(datatype)) return null;
  if (language && !/^[A-Za-z]+(?:-[A-Za-z0-9]+)*$/.test(language)) return null;
  if (language) return literalTerm(value, language);
  if (!datatype || ["string", "literal", "plainstring", "http://www.openlinksw.com/schemas/facets/dtp/plainstring"].includes(datatype.toLowerCase())) return literalTerm(value);
  // Native FCT datatype shortcuts are XSD types, not absolute IRIs.
  const xsdLocalTypes = new Set(["string", "boolean", "decimal", "integer", "int", "long", "short", "byte", "double", "float", "date", "dateTime", "time", "gYear", "gYearMonth", "nonNegativeInteger", "positiveInteger", "unsignedLong", "unsignedInt"]);
  const datatypeIri = xsdLocalTypes.has(datatype) ? iri(`http://www.w3.org/2001/XMLSchema#${datatype}`, node.iriContext) : iri(datatype, node.iriContext, node.namespaceBindings);
  return datatypeIri ? literalTerm(value, undefined, datatypeIri) : null;
}

function searchTerms(searchText: string): SparqlTerm | null {
  const expression = buildVirtuosoFullTextExpression(searchText);
  return expression === null ? null : literalTerm(expression);
}

/** Use vendor rank only when the Sheet profile positively verifies it.
 * GraphDB's FCT dialect does not accept descending ORDER BY, so omit the
 * implicit entity-rank order entirely for that builder. */
function entityRankOrder(term: SparqlTerm, serverProfile?: GraphServerCompilerProfile): SparqlOrder | null {
  const builder = createSparqlBuilder(serverProfile);
  const source=term.kind==="variable"?`?${term.name}`:"?rank";
  const order=builder.buildOrderByClause([{expression:source,direction:"DESC",resourceRank:true}])[0];
  return order?{expression:termExpr({kind:"raw-term",value:order.expression}),direction:order.direction}:null;
}

function fullTextPatterns(searchText: string, textProperty: string | undefined, exact: boolean, typeFilter: string, rootBinding: string, iriContext: FctIriContext, builder: SparqlBuilder): SparqlPattern[] | null {
  const textObject = variable(fctTextValueVar(rootBinding).slice(1));
  const plan = builder.buildTextSearch(searchText, fctTextValueVar(rootBinding));
  const strategy = plan.kind === "virtuoso" ? "virtuoso-bif" : "portable-substring";
  const search = plan.kind === "virtuoso" ? searchTerms(plan.searchText) : null;
  const tokens = plan.tokens;
  if (!tokens.length || (strategy === "virtuoso-bif" && !search)) return null;
  const textPredicate = variable(fctTextPredicateVar(rootBinding).slice(1));
  const resourceType = variable(fctTextResourceTypeVar(rootBinding).slice(1));
  const portableTextFilters: SparqlExpression[] = tokens.map((token): SparqlExpression => ({
    kind: "function",
    name: "CONTAINS",
    args: [
      { kind: "function", name: "LCASE", args: [{ kind: "function", name: "STR", args: [termExpr(textObject)] }] },
      termExpr(literalTerm(token.toLowerCase())),
    ],
  }));
  const portableTextExpression = portableTextFilters.slice(1).reduce(
    (left, right) => binary("&&", left, right),
    portableTextFilters[0]!,
  );
  const patterns: SparqlPattern[] = [
    { kind: "triple", subject: variable(rootBinding), predicate: textPredicate, object: textObject },
    ...(strategy === "virtuoso-bif" && search
      ? [{ kind: "full-text", value: textObject, search } satisfies SparqlPattern]
      : [{ kind: "filter", expression: portableTextExpression } satisfies SparqlPattern]),
    ...(exact ? [{ kind: "filter", expression: binary("=",
      { kind: "function", name: "LCASE", args: [{ kind: "function", name: "STR", args: [termExpr(textObject)] }] },
      termExpr(literalTerm(searchText.toLowerCase()))) } satisfies SparqlPattern] : []),
  ];
  // Resource-type restriction is part of the authoritative FCT <text> node,
  // not a post-processing filter. Keep it independent of selected label predicates.
  const types = typeFilter.split(/[\s,]+/).filter(Boolean);
  if (types.length) {
    if (types.some((type) => type !== "class" && type !== "property")) throw new Error("Unsupported text type value.");
    const classTypes = ["http://www.w3.org/2000/01/rdf-schema#Class", "http://www.w3.org/2002/07/owl#Class"];
    const propertyTypes = ["http://www.w3.org/1999/02/22-rdf-syntax-ns#Property", "http://www.w3.org/2002/07/owl#ObjectProperty", "http://www.w3.org/2002/07/owl#DatatypeProperty", "http://www.w3.org/2002/07/owl#AnnotationProperty"];
    const eligible = [...new Set(types.flatMap((type) => type === "class" ? classTypes : propertyTypes))];
    patterns.push({ kind: "triple", subject: variable(rootBinding), predicate: iri("http://www.w3.org/1999/02/22-rdf-syntax-ns#type")!, object: resourceType });
    patterns.push({ kind: "filter", expression: { kind: "in", value: termExpr(resourceType), options: eligible.map((uri) => iri(uri)!) } });
  }
  const property = (textProperty ?? "").trim();
  // An omitted text/@property (or property="none") searches any property.
  // Otherwise accept a whitespace- or comma-separated list of predicate IRIs.
  if (property && property.toLowerCase() !== "none") {
    const propertyTerms = property.split(/[\s,]+/).filter(Boolean).map(uri => iri(uri, iriContext));
    if (!propertyTerms.length || propertyTerms.some((term) => !term)) {
      throw new Error("The FCT <text> property attribute must contain one or more IRIs, or 'none'.");
    }
    // Retain the matched predicate in a private, root-owned binding.
    // The serialization pass can bind a singleton only when it is not exposed.
    patterns.push({ kind:"filter", expression:{kind:"in",value:termExpr(textPredicate),options:propertyTerms as SparqlTerm[]}, ...(propertyTerms.length===1?{mandatoryIriEquality:true as const}:{}) });
  }
  return patterns;
}

function compileConstraints(
  nodes: XmlNode[],
  subject: SparqlTerm,
  patterns: SparqlPattern[],
  errors: string[],
  state: { next: number; target: SparqlTerm | null; targetParent: SparqlTerm | null; serverProfile?: GraphServerCompilerProfile; focusParent?: { term: SparqlTerm; predicate: string; direction: "forward" | "reverse" }; focusAncestors?: SparqlTerm[]; statusBindings: Array<{ variable: string; uri: string; addr?: string }>; badgeColumns?: Array<{ colName: string; property: string; direction: "forward" | "reverse"; variable: SparqlTerm }>; grouping: Array<{ subject: SparqlTerm; predicate: SparqlTerm; direction: "forward" | "reverse"; nodeId: string; optional?: boolean }>; relationBindings: Map<string, SparqlTerm>; variableOverrides?: Map<string,string>; mergeProjectionNodes?: ReadonlySet<XmlNode>; references?: FctValueReferenceResolver; tensorEvidence?: boolean },
  isViewScope = true,
  ancestors: SparqlTerm[] = [subject],
): void {
  // A @uid groups sibling relationships into one logical OR. Preserve one
  // common related variable across alternatives: the view carrier may be in
  // one branch while another branch supplies the same focus binding.
  const orGroups = new Map<string, XmlNode[]>();
  for (const item of nodes) {
    if ((item.name !== "property" && item.name !== "property-of") || state.mergeProjectionNodes?.has(item) || !item.attributes.uid) continue;
    const uid = item.attributes.uid;
    if (!/^[a-z0-9]+$/.test(uid)) { errors.push(`Invalid FCT OR identifier: ${uid}`); continue; }
    orGroups.set(uid, [...(orGroups.get(uid) ?? []), item]);
  }
  const handledOr = new Set<string>();
  for (const node of nodes) {
    // In merge-values, direct relationships beside the authoritative view
    // are projection declarations, not population constraints. Derived
    // projection columns are evaluated later against the exact resource page
    // by compileFctDerivedColumnObservation; do not run their BIND validation
    // against a relation binding that this projection-only pass intentionally
    // does not construct.
    if (state.mergeProjectionNodes?.has(node)) continue;
    const uid = (node.name === "property" || node.name === "property-of") ? node.attributes.uid : undefined;
    const alternatives = uid ? orGroups.get(uid) : undefined;
    if (uid && alternatives && alternatives.length > 1) {
      if (handledOr.has(uid)) continue;
      handledOr.add(uid);
      const branches: SparqlPattern[][] = [];
      const next = state.next;
      let largestNext = next;
      const viewCarrierId = alternatives.find(alternative => alternative.children.some(child => child.name === "view"))?.attributes.id ?? "";
      for (const alternative of alternatives) {
        const branch: SparqlPattern[] = [];
        const branchState = { ...state, next,
          statusBindings: [...state.statusBindings],
          grouping: [...state.grouping],
          relationBindings: new Map(state.relationBindings),
          variableOverrides: new Map(state.variableOverrides ?? []),
          ...(state.badgeColumns ? { badgeColumns: [...state.badgeColumns] } : {}) };
        const alternativeId = alternative.attributes.id ?? "";
        if (viewCarrierId && alternativeId && alternativeId !== viewCarrierId)
          branchState.variableOverrides!.set(alternativeId, viewCarrierId);
        compileConstraints([{ ...alternative, attributes: Object.fromEntries(Object.entries(alternative.attributes).filter(([key]) => key !== "uid")) }],
          subject, branch, errors, branchState, isViewScope, ancestors);
        largestNext = Math.max(largestNext, branchState.next);
        if (branchState.target) state.target = branchState.target;
        if (branchState.targetParent) state.targetParent = branchState.targetParent;
        if (branchState.focusParent) state.focusParent = branchState.focusParent;
        if (branchState.focusAncestors) state.focusAncestors = branchState.focusAncestors;
        state.statusBindings.push(...branchState.statusBindings.slice(state.statusBindings.length));
        state.grouping.push(...branchState.grouping.slice(state.grouping.length));
        if (state.badgeColumns && branchState.badgeColumns)
          state.badgeColumns.push(...branchState.badgeColumns.slice(state.badgeColumns.length));
        for (const [rid, term] of branchState.relationBindings) if (!state.relationBindings.has(rid)) state.relationBindings.set(rid, term);
        branches.push(branch);
      }
      state.next = largestNext;
      patterns.push({ kind: "union", branches });
      continue;
    }
    if (node.name === "view") {
      state.target = subject;
      state.focusAncestors = ancestors;
      compileConstraints(node.children, subject, patterns, errors, state, false, ancestors);
    } else if (node.name === "text") {
      continue;
    } else if (node.name === "property" || node.name === "property-of") {
      // Provider-generated facets compute a binding from an already bound
      // sibling, never an invented RDF predicate. pid references the spawning
      // relationship's rid; the structure determines the shared query scope.
      if (node.attributes.derive === "sparql-block") {
        const source = state.relationBindings.get(node.attributes.pid || "");
        const id = node.attributes.id || "", block = node.attributes.expression || "";
        if (!source || !id) { errors.push("SPARQL Block requires an earlier source relationship and node ID."); continue; }
        try {
          const permitted = new Set<string>([state.references?.rootId || "", ...Array.from(state.relationBindings.values()).filter(t=>t.kind==="variable").map(t=>(t as {name:string}).name), ...Array.from(state.variableOverrides?.keys() ?? [])]);
          const validated = validateDerivedSparqlBlock(block, permitted);
          const correlatedSubject = state.references?.subjects.get(id);
          if (correlatedSubject) patterns.push({kind:"bind",expression:termExpr(subject),as:variable(correlatedSubject)});
          const relatedId = state.variableOverrides?.get(id) ?? id;
          patterns.push({kind:"raw-pattern",value:validated.block.replace(/\?output\b/g,"?"+relatedId)});
          if (state.variableOverrides?.has(id)) patterns.push({kind:"bind",expression:termExpr(variable(relatedId)),as:variable(id)});
          if (node.attributes.rid) state.relationBindings.set(node.attributes.rid, variable(relatedId));
          if(node.children.some(c=>c.name==="view")){state.targetParent=subject;state.focusParent={term:subject,predicate:node.attributes.iri || "",direction:"forward"};}
          compileConstraints(node.children,variable(relatedId),patterns,errors,state,node.children.some(c=>c.name==="view"),[...ancestors,variable(relatedId)]);
        } catch (e) { errors.push(e instanceof Error?e.message:String(e)); }
        continue;
      }
      if (["inline","function"].includes(node.attributes.derive ?? "")) {
        const source = state.relationBindings.get(node.attributes.pid || "");
        const id = node.attributes.id || "", expression = node.attributes.expression || "";
        if (!source || !id) {errors.push("Inline facet requires an earlier source relationship and node ID.");continue;}
        try {
          // Available variables are the canonical variables of relationships
          // actually compiled in this scope, including their ancestors.
          const permitted = new Set<string>([state.references?.rootId || "", ...Array.from(state.relationBindings.values()).filter(t=>t.kind==="variable").map(t=>(t as {name:string}).name), ...Array.from(state.variableOverrides?.keys() ?? [])]);
          validateInlineFctExpression(expression,permitted,allowedBifFunctionsFromChain(node.attributes.functionChain,name=>createSparqlBuilder(state.serverProfile).allowsExtensionFunction(name)));
        } catch (e) {errors.push(e instanceof Error?e.message:String(e));continue;}
        const correlatedSubject = state.references?.subjects.get(id);
        if (correlatedSubject) patterns.push({kind:"bind",expression:termExpr(subject),as:variable(correlatedSubject)});
        const related=variable(state.variableOverrides?.get(id) ?? id);
        patterns.push({kind:"bind",expression:termExpr({kind:"raw-term",value:`(${expression})`}),as:related});
        if (state.variableOverrides?.has(id)) patterns.push({kind:"bind",expression:termExpr(related),as:variable(id)});
        if(node.attributes.rid)state.relationBindings.set(node.attributes.rid,related);
        if(node.children.some(c=>c.name==="view")){
          state.targetParent=subject;
          state.focusParent={term:subject,predicate:node.attributes.iri || "",direction:"forward"};
        }
        compileConstraints(node.children,related,patterns,errors,state,
          node.children.some(c=>c.name==="view"),[...ancestors,related]);
        continue;
      }
      if (node.attributes.derive === "split") {
        const correlatedSubject = state.references?.subjects.get(node.attributes.id ?? "");
        if (correlatedSubject) patterns.push({kind:"bind",expression:termExpr(subject),as:variable(correlatedSubject)});
        const source = state.relationBindings.get(node.attributes.pid || "");
        const delimiter = node.attributes.splitPattern || "";
        if (!source || !delimiter || delimiter.length > 2000) {
          errors.push("Malformed derived split facet: source rid and delimiter pattern are required.");
          continue;
        }
        const sourceValuePredicate = node.attributes.sourceValuePredicate || "";
        const predicate = sourceValuePredicate ? iri(sourceValuePredicate, node.iriContext) : null;
        if (sourceValuePredicate && !predicate) {
          errors.push("Malformed derived split facet: invalid source-value predicate.");
          continue;
        }
        const lex = predicate ? variable(`mc_s_${state.next++}`) : source;
        if (predicate) patterns.push({kind:"triple",subject:source,predicate,object:lex});
        patterns.push({kind:"filter",expression:{kind:"function",name:"isLiteral",args:[termExpr(lex)]}});
        const normalized = variable(`mc_s_${state.next++}`);
        patterns.push({kind:"bind",as:normalized,expression:{kind:"function",name:"REPLACE",args:[
          {kind:"function",name:"STR",args:[termExpr(lex)]},termExpr(literalTerm(delimiter)),termExpr(literalTerm(";")),termExpr(literalTerm("i"))]}});
        const index = variable(`mc_s_${state.next++}`);
        patterns.push({kind:"values",variable:index,values:Array.from({length:64},(_,i)=>({kind:"raw-term",value:String(i)} as SparqlTerm))});
        const tokenPattern = {kind:"function",name:"CONCAT",args:[termExpr(literalTerm("^(?:[^;]*;){")),
          {kind:"function",name:"STR",args:[termExpr(index)]},termExpr(literalTerm("}([^;]+)(?:;.*)?$"))]} as SparqlExpression;
        patterns.push({kind:"filter",expression:{kind:"function",name:"REGEX",args:[termExpr(normalized),tokenPattern]}});
        const extracted = variable(`mc_s_${state.next++}`);
        patterns.push({kind:"bind",as:extracted,expression:{kind:"function",name:"REPLACE",args:[
          termExpr(normalized),tokenPattern,termExpr(literalTerm("$1"))]}});
        const nodeId = node.attributes.id || `mc_s_${state.next++}`;
        const related = variable(state.variableOverrides?.get(nodeId) ?? nodeId);
        patterns.push({kind:"bind",as:related,expression:{kind:"function",name:"REPLACE",args:[
          termExpr(extracted),termExpr(literalTerm("^\\s+|\\s+$")),termExpr(literalTerm(""))]}});
        if (state.variableOverrides?.has(nodeId)) patterns.push({kind:"bind",expression:termExpr(related),as:variable(nodeId)});
        patterns.push({kind:"filter",expression:binary(">",{kind:"function",name:"STRLEN",args:[termExpr(related)]},termExpr({kind:"raw-term",value:"0"}))});
        if (node.attributes.rid) state.relationBindings.set(node.attributes.rid, related);
        if (node.children.some(child=>child.name==="view")) {
          state.targetParent=subject;
          state.focusParent={term:subject,predicate:node.attributes.iri || "",direction:"forward"};
        }
        compileConstraints(node.children,related,patterns,errors,state,
          node.children.some(child=>child.name==="view"),[...ancestors,related]);
        continue;
      }
      if (node.attributes.derive === "regex") {
        const correlatedSubject = state.references?.subjects.get(node.attributes.id ?? "");
        if (correlatedSubject) patterns.push({kind:"bind",expression:termExpr(subject),as:variable(correlatedSubject)});
        const parentId = node.attributes.pid || "";
        const source = state.relationBindings.get(parentId);
        const pattern = node.attributes.pattern || "";
        const capture = node.attributes.capture || "";
        if (!source || !pattern || pattern.length > 2000 ||
          !/^[1-9]$/.test(capture)) {
          errors.push("Malformed derived regex facet: a preceding source rid, pattern, and capture group (1–9) are required.");
          continue;
        }
        const sourceValuePredicate = node.attributes.sourceValuePredicate || "";
        const predicate = sourceValuePredicate ? iri(sourceValuePredicate) : null;
        if (sourceValuePredicate && !predicate) {
          errors.push("Malformed derived regex facet: sourceValuePredicate must be a valid RDF predicate IRI.");
          continue;
        }
        const sourceLexical = predicate ? variable(`mc_s_${state.next++}`) : source;
        if (predicate) {
          patterns.push({ kind: "triple", subject: source, predicate, object: sourceLexical });
          patterns.push({ kind: "filter", expression: { kind: "function", name: "isLiteral", args: [termExpr(sourceLexical)] } });
        }
        const nodeId = node.attributes.id || `mc_s_${state.next++}`;
        const related = variable(state.variableOverrides?.get(nodeId) ?? nodeId);
        const lexical: SparqlExpression = { kind: "function", name: "STR", args: [termExpr(sourceLexical)] };
        patterns.push({kind: "filter", expression: {kind: "function", name: "REGEX", args: [lexical, termExpr(literalTerm(pattern))]}});
        patterns.push({kind: "bind", expression: {kind: "function", name: "REPLACE", args: [lexical, termExpr(literalTerm(pattern)), termExpr(literalTerm(`$${capture}`))]}, as: related});
        if (state.variableOverrides?.has(nodeId)) patterns.push({kind:"bind",expression:termExpr(related),as:variable(nodeId)});
        if (node.attributes.rid) state.relationBindings.set(node.attributes.rid, related);
        if (node.children.some(child => child.name === "view")) {
          state.targetParent = subject;
          state.focusParent = {term: subject, predicate: node.attributes.iri || "", direction: "forward"};
        }
        compileConstraints(node.children, related, patterns, errors, state,
          node.children.some(child => child.name === "view"), [...ancestors, related]);
        continue;
      }
      // merge-values is an explicit population-preserving enrichment view.
      // Its added columns are never FCT WHERE constraints. list-values has
      // no such exception and retains ordinary AND/uid selection.
      // Every other relationship is an FCT constraint, regardless of who added it.
      // A root-level isLabel property with no children is a label declaration,
      // not a population constraint. Its value is fetched only through the
      // opt-in OPTIONAL label-sort patterns, so resources lacking that label
      // remain in the Browse population. A property with values or a nested
      // view remains an ordinary FCT constraint.
      if (ancestors.length === 1 && node.name === "property" &&
          /^(true|1|yes)$/i.test(node.attributes.isLabel ?? "") && node.children.length === 0 && !node.attributes.rid && !node.attributes.uid) continue;
      const predicate = iri(node.attributes.iri ?? "", node.iriContext);
      if (!predicate) {
        errors.push(`The FCT <${node.name}> node has a missing or invalid IRI.`);
        continue;
      }
      // Group markers are resolved in the same compilation walk as the normal
      // relationship. Immediate siblings of <view>, or its carrier, are the
      // only legal grouping scope. Do not perform a separate XML validation pass.
      const grouped = !state.tensorEvidence && (node.attributes.group ?? "").trim().toLowerCase() === "true";
      if (grouped) {
        const viewNearby = nodes.some((sibling) => sibling.name === "view" ||
          ((sibling.name === "property" || sibling.name === "property-of") && sibling.children.some((child) => child.name === "view")));
        if (!viewNearby) {
          throw new Error(`Malformed FCT Query: group="true" on <${node.name} iri="${node.attributes.iri ?? ""}">` +
            ` id="${node.attributes.id ?? ""}" has no <view> in its immediate scope.`);
        }
        state.grouping.push({ subject, predicate, direction: node.name === "property" ? "forward" : "reverse", nodeId: node.attributes.id ?? "", optional: ["yes","true","1"].includes((node.attributes.isOptional ?? "").trim().toLowerCase()) });
      }
      const nodeId = node.attributes.id || `mc_s_${state.next++}`;
        const related = variable(state.variableOverrides?.get(nodeId) ?? nodeId);
      // from="id" compares against the *subject at the referenced path*.
      // BIND is in the same OR branch as the referenced relationship, so an
      // absent branch never lends a binding to an unrelated solution.
      const subjectReference = state.references?.subjects.get(node.attributes.id ?? "");
      if (node.attributes.rid) state.relationBindings.set(node.attributes.rid, related);
      const options: SparqlDirective[] = [...createSparqlBuilder(state.serverProfile).buildTripleOptions(node.attributes)];
      const relationshipPattern: SparqlPattern = node.name === "property"
        ? { kind: "triple", subject, predicate, object: related, ...(options.length ? { options } : {}) }
        : { kind: "triple", subject: related, predicate, object: subject, ...(options.length ? { options } : {}) };
      const isExcluded = ["yes", "true", "1"].includes((node.attributes.exclude ?? "").trim().toLowerCase());
      const isOptional = ["yes", "true", "1"].includes((node.attributes.isOptional ?? "").trim().toLowerCase());
      const isVisible = !["no", "false", "0"].includes((node.attributes.isVisible ?? "true").trim().toLowerCase());
      // An unbound grouping dimension is NOT an ordinary required filter.
      // Its triple is added only by the grouped LIST compilation below.
      if (grouped && node.children.length === 0 && !isExcluded && !state.tensorEvidence) continue;
      // Every bound value is an independent existential match of the same
      // predicate. Two values on one relationship mean A AND B, not that one
      // ?value variable must simultaneously equal two different terms.
      // Preserve the first binding as the view-bearing/badge variable.
      const valueChildren = node.children.filter((child) => child.name === "value" && (child.attributes.op === "regex" ? child.attributes.enabled === "true" : child.attributes.enabled !== "false"));
      const valueGroups: typeof valueChildren[] = [];
      const unionValues = new Map<string, typeof valueChildren>();
      for (const v of valueChildren) {
        const uid = v.attributes.uid;
        if (!uid) { valueGroups.push([v]); continue; }
        let group = unionValues.get(uid);
        if (!group) { group = []; unionValues.set(uid, group); valueGroups.push(group); }
        group.push(v);
      }
      const primaryGroup = valueGroups[0] ?? [];
      const primaryChildren = node.children.filter(child => child.name !== "value");
      const appendGroup = (group: typeof valueChildren, target: SparqlTerm, destination: SparqlPattern[], innerState: typeof state, edge: SparqlPattern) => {
        if (group.length <= 1) { destination.push(edge); compileConstraints(group, target, destination, errors, innerState, false, [...ancestors,target]); }
        else if (group.length > 1) {
          const branches = group.map(v => { const branch: SparqlPattern[] = [edge]; compileConstraints([v], target, branch, errors, innerState, false, [...ancestors,target]); return branch; });
          destination.push({kind:"union",branches});
        }
      };
      const appendOtherValueMatches = (destination: SparqlPattern[], innerState: typeof state) => {
        for (const group of valueGroups.slice(1)) {
          const referenceRootId = state.references?.rootId;
          if (!referenceRootId) throw new Error("Missing FCT root reference context while compiling relationship value matches.");
          const otherRelated = variable(fctVar(referenceRootId, `branch_${innerState.next++}`).slice(1));
          appendGroup(group,otherRelated,destination,innerState,node.name === "property"
            ? { kind: "triple", subject, predicate, object: otherRelated, ...(options.length ? { options } : {}) }
            : { kind: "triple", subject: otherRelated, predicate, object: subject, ...(options.length ? { options } : {}) });
        }
      };
      // An excluded predicate without any bound values means that this
      // relationship must not exist (e.g., Not rdf:type). With bound values,
      // exclude only the specific property/value combination.
      if (isExcluded && !node.children.some((child) => child.name === "view")) {
        // Negate the relationship and its bound-value constraints together.
        // This means "no matching property/role with this value", rather than
        // merely negating the value comparison after a positive triple match.
        const excludedPatterns: SparqlPattern[] = [];
        const nestedState = { ...state };
        appendGroup(primaryGroup,related,excludedPatterns,nestedState,relationshipPattern);
        compileConstraints(primaryChildren, related, excludedPatterns, errors, nestedState, false, [...ancestors, related]);
        appendOtherValueMatches(excludedPatterns, nestedState);
        state.next = nestedState.next;
        patterns.push({ kind: "not-exists", patterns: excludedPatterns });
      } else {
        // Optional relationships keep their triple and all dependent constraints
        // together; leaving a value FILTER outside OPTIONAL would make the
        // relationship mandatory again.
        const relationshipPatterns: SparqlPattern[] = isOptional ? [] : patterns;
        appendGroup(primaryGroup,related,relationshipPatterns,state,relationshipPattern);
        const canonicalNodeId = node.attributes.id ?? "";
        if (canonicalNodeId && state.variableOverrides?.get(canonicalNodeId))
          relationshipPatterns.push({kind:"bind",expression:termExpr(related),as:variable(canonicalNodeId)});
        // A forward relation's RDF subject is the parent; a reverse
        // relation's RDF subject is the incoming resource (related).
        // Bind only after the relationship exists, never from a missing path.
        if (subjectReference) relationshipPatterns.push({kind:"bind",expression:termExpr(node.name === "property-of" ? related : subject),as:variable(subjectReference)});
        // Badge projections belong only to visible relationships directly
        // beside the active <view>; hidden relationships remain WHERE constraints.
        if (isViewScope && nodes.some((sibling) => sibling.name === "view") && state.badgeColumns && node.attributes.iri && isVisible) {
          state.badgeColumns.push({
            colName: `badge_${state.badgeColumns.length + 1}`,
            property: node.attributes.iri,
            direction: node.name === "property" ? "forward" : "reverse",
            variable: related,
          });
        }
        if (node.children.some((child) => child.name === "view")) {
          state.targetParent = subject;
          state.focusParent = { term: subject, predicate: node.attributes.iri, direction: node.name === "property" ? "forward" : "reverse" };
        }
        compileConstraints(primaryChildren, related, relationshipPatterns, errors, state,
          node.children.some((child) => child.name === "view"), [...ancestors, related]);
        appendOtherValueMatches(relationshipPatterns, state);
        if (isOptional) patterns.push({kind:"optional",patterns:relationshipPatterns});
      }
    } else if (node.name === "a" || node.name === "axis") {
      // Viewer-plane aliases and Tensor metadata have no selection semantics.
      continue;
    } else if (node.name === "subject" || node.name === "object") {
      // Property-usage bindings are projected by list-subjects/list-objects.
      // Do not confuse them with normal <property>/<property-of> relationships.
      continue;
    } else if (node.name === "status") {
      const uri = node.text.trim();
      if (uri && (node.attributes.type !== "uri" || !iri(uri, node.iriContext))) errors.push("A bound FCT <status> requires type=\"uri\" and an IRI.");
      else if (subject.kind !== "variable") errors.push("FCT <status> needs a bound resource variable.");
      else state.statusBindings.push({ variable: serializeTerm(subject, node.iriContext), uri, addr: node.attributes.addr?.trim() });
    } else if (node.name === "class") {
      const classIri = iri(node.attributes.iri ?? "", node.iriContext);
      if (!classIri && node.attributes.iri?.trim()) errors.push("The FCT <class> IRI is invalid.");
      else {
        const inference = node.attributes.inference?.trim();
        patterns.push({ kind: "triple", subject, predicate: iriTerm(RDF_TYPE), object: classIri ?? variable(`anyClass${state.next++}`), ...(createSparqlBuilder(state.serverProfile).buildTripleOptions({inference}).length ? { options: [...createSparqlBuilder(state.serverProfile).buildTripleOptions({inference})] } : {}) });
      }
      compileConstraints(node.children, subject, patterns, errors, state, true, ancestors);
    } else if (node.name === "value") {
      // Keep named saved regexes in FCT XML without filtering until checked.
      if (node.attributes.op === "regex" ? node.attributes.enabled !== "true" : node.attributes.enabled === "false") continue;
      if (state.references?.ancestors?.has(node.attributes.id ?? "")) continue;
      const from = node.attributes.from;
      const fromView = node.attributes.fromView;
      if (from !== undefined || fromView !== undefined) {
        if (from !== undefined) {
          const name = state.references?.subjects.get(from);
          const reference = from === state.references?.rootId ? variable(state.references.rootId) : name ? variable(name) : null;
          if (!reference) { errors.push(`Malformed FCT Query: unknown from reference "${from}".`); continue; }
          patterns.push({kind:"filter",expression:binary("&&",
            {kind:"function",name:"BOUND",args:[termExpr(reference)]},
            {kind:"function",name:"sameTerm",args:[termExpr(subject),termExpr(reference)]})});
        } else {
          if (!state.references) {errors.push("Missing fromView compiler context."); continue;}
          const member = variable(`maestroPopulation${state.next++}`);
          patterns.push({kind:"subquery",query:state.references.buildPopulation(fromView!, node.attributes.id ?? "", state.references.ancestors, member)});
          patterns.push({kind:"filter",expression:{kind:"function",name:"sameTerm",args:[termExpr(subject),termExpr(member)]}});
        }
        continue;
      }
      const op = (node.attributes.op ?? "=").trim().toLowerCase();
      const start = node.attributes.rangeStart?.trim();
      const end = node.attributes.rangeEnd?.trim();
      if (start !== undefined || end !== undefined) {
        const datatype = (node.attributes.datatype ?? "").trim();
        const allowed = new Set(["decimal", "integer", "int", "long", "short", "byte", "double", "float", "date", "dateTime", "time", "gYear", "gYearMonth", "nonNegativeInteger", "positiveInteger", "unsignedLong", "unsignedInt"]);
        if (!allowed.has(datatype)) { errors.push("FCT value ranges require an XSD numeric or date datatype."); continue; }
        const isNumeric = !["date", "dateTime", "time", "gYear", "gYearMonth"].includes(datatype);
        if (isNumeric && [start, end].some((value) => value !== undefined && (value === "" || !Number.isFinite(Number(value))))) {
          errors.push("Numeric FCT range bounds must be finite numbers."); continue;
        }
        if (start !== undefined && end !== undefined && (isNumeric ? Number(start) > Number(end) : start > end)) {
          errors.push("The FCT rangeStart must not exceed rangeEnd."); continue;
        }
        if (node.attributes.coerce && node.attributes.coerce !== "numeric") {
          errors.push("Unsupported FCT range coercion policy."); continue;
        }
        if (node.attributes.coerce === "numeric" && !isNumeric) {
          errors.push("Numeric coercion requires a numeric FCT datatype."); continue;
        }
        for (const [bound, symbol] of [[start, ">="], [end, "<="]] as const) {
          if (bound === undefined) continue;
          if (!bound) { errors.push("Range bounds cannot be blank."); continue; }
          const typedBound = valueTerm({ ...node, text: bound });
          if (!typedBound) { errors.push("Invalid range bound."); continue; }
          if (node.attributes.coerce === "numeric") {
            // Shared numeric policy; term/bound are already validated AST terms.
            patterns.push({kind:"filter", expression:termExpr({kind:"raw-term",value:guardedNumericRangeFilter(serializeTerm(subject, node.iriContext),symbol,serializeTerm(typedBound, node.iriContext))}), diagnosticCallerId:node.attributes.id});
          } else {
            patterns.push({ kind: "filter", expression: binary(symbol, termExpr(subject), termExpr(typedBound)), diagnosticCallerId:node.attributes.id });
          }
        }
        continue;
      }
      const term = valueTerm(node);
      if (!term) {
        errors.push("An FCT value cannot be represented safely as a SPARQL term.");
        continue;
      }
      const operators: Record<string, string> = { "": "=", "=": "=", eq: "=", equal: "=", "!=": "!=", ne: "!=", "<>": "!=", ">": ">", gt: ">", ">=": ">=", gte: ">=", "<": "<", lt: "<", "<=": "<=", lte: "<=" };
      if (operators[op]) patterns.push({ kind: "filter", expression: binary(operators[op], termExpr(subject), termExpr(term)), ...(operators[op] === "=" && term.kind === "iri" && subject.kind === "variable" ? {mandatoryIriEquality:true as const} : {}) });
      else if (op === "contains") {
        const searchText = normalizeFctValue(node.text);
        const plan = createSparqlBuilder(state.serverProfile).buildTextSearch(searchText, serializeTerm(subject, node.iriContext));
        const search = plan.kind === "virtuoso" ? searchTerms(plan.searchText) : null;
        if (search) patterns.push({ kind: "full-text", value: subject, search });
        else patterns.push({ kind: "filter", expression: { kind: "function", name: "CONTAINS", args: [
          { kind: "function", name: "LCASE", args: [{ kind: "function", name: "STR", args: [termExpr(subject)] }] },
          { kind: "function", name: "LCASE", args: [{ kind: "function", name: "STR", args: [termExpr(term)] }] },
        ] } });
      } else if (["starts-with", "starts_with", "ends-with", "ends_with"].includes(op)) {
        const fn = op.startsWith("starts") ? "STRSTARTS" : "STRENDS";
        patterns.push({ kind: "filter", expression: { kind: "function", name: fn, args: [
          { kind: "function", name: "LCASE", args: [{ kind: "function", name: "STR", args: [termExpr(subject)] }] },
          { kind: "function", name: "LCASE", args: [{ kind: "function", name: "STR", args: [termExpr(term)] }] },
        ] } });
      } else if (op === "regex") {
        patterns.push({ kind: "filter", expression: { kind: "function", name: "REGEX", args: [
          { kind: "function", name: "STR", args: [termExpr(subject)] },
          termExpr(literalTerm(node.text)),
        ] } });
      } else errors.push(`The FCT value operator '${op}' is not supported.`);
    } else {
      errors.push(`The FCT <${node.name}> node is not supported by the SPARQL translator yet.`);
    }
  }
}

function queryDirectives(root: XmlNode, includeSponger = false, serverProfile?: GraphServerCompilerProfile): SparqlDirective[] {
  const builder=createSparqlBuilder(serverProfile);
  return [...builder.buildPrologue(root.attributes,includeSponger)];
}

function buildAskQuery(directives: SparqlDirective[], where: SparqlPattern[], preserveScopeBindings = false, iriContext: FctIriContext = createFctIriContext(), serverProfile?: GraphServerCompilerProfile): string {
  return new SparqlQueryDocument({ kind: "ask", directives, projections: [], where, preserveScopeBindings }, iriContext, serverProfile).toString();
}

/** Server-side synset plans. No rules or RDF instance bindings are returned to
 * Maestro. Every nested projection carries the original FCT scope. The finite
 * rule language is one- and two-edge closed paths, in either direction. */
function compilePredicateSynset(input: {
  algorithm: PredicateSynsetAlgorithm; carrier: string; forward: boolean; parent: SparqlTerm; resultColumn: SparqlTerm;
  directives: SparqlDirective[]; scope: (patterns: SparqlPattern[]) => SparqlPattern[];
  maxCandidates: number; attributes: Record<string,string>; iriContext: FctIriContext; serverProfile?: GraphServerCompilerProfile;
}) {
  const {algorithm,carrier,forward,parent,resultColumn,directives,scope,maxCandidates,attributes,iriContext,serverProfile}=input;
  const numeric=(key:string,fallback:number,min:number,max:number,integer=false)=>{
    const n=Number(attributes[key]??fallback);
    if (!Number.isFinite(n)||n<min||n>max||integer&&!Number.isSafeInteger(n)) throw new Error(`Invalid properties-synset ${key}.`);
    return n;
  };
  const pairCandidate=attributes["compare-predicate"];
  if(pairCandidate!==undefined && !iri(pairCandidate,iriContext)) throw new Error("Invalid synset comparison predicate.");
  const pair=pairCandidate===undefined?undefined:iri(pairCandidate,iriContext)!;
  const confidenceN=numeric("confidence-n",15,1,1000,true);
  const minSupport=numeric("min-support",2,1,500000,true);
  const minHeadCoverage=numeric("min-head-coverage",0.005,0,1);
  const minConfidence=numeric("min-confidence",0.05,0,1);
  const ruleLength=numeric("max-rule-length",2,1,2,true);
  const c1=variable("synHead"), y=variable("synObject"), z=variable("synIntermediate");
  const ref=iriTerm(carrier), p1=variable("synBodyP1"), p2=variable("synBodyP2"), key=variable("synBodyKey");
  const v=variable, e=termExpr;
  const num=(n:number):SparqlExpression=>e({kind:"raw-term",value:String(n)});
  const fn=(name:string,...args:SparqlExpression[]):SparqlExpression=>({kind:"function",name,args});
  const triple=(subject:SparqlTerm,predicate:SparqlTerm,object:SparqlTerm):SparqlPattern=>({kind:"triple",subject,predicate,object});
  const edge=(p:SparqlTerm,o=y)=>forward?triple(parent,p,o):triple(o,p,parent);
  const filter=(expression:SparqlExpression):SparqlPattern=>({kind:"filter",expression});
  const not=(a:SparqlTerm,b:SparqlTerm)=>filter(binary("!=",e(a),e(b)));
  const bind=(expression:SparqlExpression,as:SparqlTerm):SparqlPattern=>({kind:"bind",expression,as});
  const project=(term:SparqlTerm):SparqlProjection=>({expression:e(term)});
  const as=(expression:SparqlExpression,name:string):SparqlProjection=>({expression,as:name==="c1"?resultColumn:v(name)});
  const count=(name:string,term?:SparqlTerm):SparqlProjection=>as({kind:"aggregate",name:"COUNT",distinct:!!term,expression:term?e(term):e({kind:"raw-term",value:"*"})},name);
  const sub=(projections:SparqlProjection[],where:SparqlPattern[],groupBy?:SparqlExpression[],distinct=false):SparqlPattern=>({kind:"subquery",query:{kind:"select",directives:[],projections,where,groupBy,distinct}});
  const distinct=(terms:SparqlTerm[],where:SparqlPattern[])=>sub(terms.map(project),where,undefined,true);
  const headPairs=(p:SparqlTerm,extra:SparqlPattern[]=[],restrict:SparqlPattern[]=[])=>distinct([...(p.kind==="variable"?[p]:[]),parent,y],[...restrict,...scope([edge(p),...extra])]);
  const headSizes=(p:SparqlTerm,pairs:string,subjects?:string,restrict:SparqlPattern[]=[])=>sub([
    ...(p.kind==="variable"?[project(p)]:[]),count(pairs),...(subjects?[count(subjects,parent)]:[])],
    [headPairs(p,[],restrict)],p.kind==="variable"?[e(p)]:undefined);
  // Candidate counts exclude the carrier. The pair budget includes complete
  // argument-pair sets of the carrier and every qualifying candidate, not
  // only their overlap. No LIMIT/sample is used for the budget evidence.
  const budgetFor=(candidates:SparqlPattern)=>buildSelectQuery({directives,
    projections:[project(v("candidates")),as(binary("+",e(v("candidatePairs")),e(v("referencePairs"))),"pairs")],
    where:[sub([count("candidatePairs"),count("candidates",c1)],[headPairs(c1,[],[candidates])]),headSizes(ref,"referencePairs")]}, iriContext, serverProfile);
  const resultProjection=[{expression:e(c1),as:resultColumn}];
  // Exact two-operand requests use ungrouped aggregates, so even empty
  // intersections return one explicit evidence row. Existing ranked requests
  // keep their optimized one-to-many joins.
  const pairBudget=pair?buildSelectQuery({directives,projections:[as(num(1),"candidates"),as(binary("+",e(v("candidatePairs")),e(v("referencePairs"))),"pairs")],where:[headSizes(pair,"candidatePairs"),headSizes(ref,"referencePairs")]}, iriContext, serverProfile):undefined;
  if (algorithm==="relation-agreement" && pair && pairCandidate) {
    const common=sub([count("common"),count("agreeingSubjects",parent)],[headPairs(pair,[edge(ref)])]);
    const shared=sub([count("sharedSubjects",parent)],[distinct([parent],scope([edge(ref),edge(pair,v("synOtherObject"))]))]);
    const query=buildSelectQuery({directives,projections:[as(e(pair),"c1"),...["reference","candidate","common","agreeingSubjects"].map(n=>project(v(n))),as(binary("-",binary("+",e(v("refSubjects")),e(v("candidateSubjects"))),e(v("sharedSubjects"))),"subjectsUnion")],where:[common,headSizes(ref,"reference","refSubjects"),headSizes(pair,"candidate","candidateSubjects"),shared]}, iriContext, serverProfile);
    return {query,budgetQuery:pairBudget!,algorithm,carrier,confidenceN,pairCandidate};
  }
  if (algorithm==="relation-agreement") {
    // Only predicates with a shared ordered argument pair can score > 0.
    const commonPairs=headPairs(c1,[edge(ref),not(c1,ref)]);
    const candidates=distinct([c1],[commonPairs]);
    const budgetQuery=budgetFor(candidates);
    const common=sub([project(c1),count("common"),count("agreeingSubjects",parent)],
      [commonPairs],[e(c1)]);
    const refSubjects=distinct([parent],scope([edge(ref)]));
    const candidateSubjects=distinct([c1,parent],[candidates,...scope([edge(c1)])]);
    const intersectSubjects=sub([project(c1),count("sharedSubjects",parent)],
      [refSubjects,candidateSubjects],[e(c1)]);
    const query=buildSelectQuery({directives,projections:[...resultProjection,...["reference","candidate","common","agreeingSubjects"].map(n=>project(v(n))),
      as(binary("-",binary("+",e(v("refSubjects")),e(v("candidateSubjects"))),e(v("sharedSubjects"))),"subjectsUnion")],
      where:[common,headSizes(ref,"reference","refSubjects"),headSizes(c1,"candidate","candidateSubjects",[candidates]),intersectSubjects],
      orderBy:[{direction:"ASC",expression:e(c1)}],limit:maxCandidates+1}, iriContext, serverProfile);
    return {query,budgetQuery,algorithm,carrier,confidenceN};
  }
  // Keys encode the oriented predicate sequence injectively, not labels or
  // arbitrary intermediate node IDs. Every body denotes the same ordered
  // head arguments. Exclude head recursion in both one- and two-hop paths.
  const bodyBranches=():SparqlPattern[][]=>{
    const makeEdge=(a:SparqlTerm,p:SparqlTerm,b:SparqlTerm,reverse:boolean)=>reverse?triple(b,p,a):triple(a,p,b);
    const component=(p:SparqlTerm)=>fn("ENCODE_FOR_URI",fn("STR",e(p)));
    const marker=(s:string)=>e(literalTerm(s));
    const branches:SparqlPattern[][]=[];
    for (const reverse of [false,true]) branches.push([makeEdge(parent,p1,y,reverse),
      bind(fn("CONCAT",marker(reverse?"r:":"f:"),component(p1)),key)]);
    if (ruleLength===2) for (const a of [false,true]) for (const b of [false,true]) branches.push([
      makeEdge(parent,p1,z,a),makeEdge(z,p2,y,b),
      bind(fn("CONCAT",marker(a?"r:":"f:"),component(p1),marker(b?"|r:":"|f:"),component(p2)),key)]);
    return branches;
  };
  const supports=(head:SparqlTerm,restrict:SparqlPattern[]=[])=>{
    const terms=[...(head.kind==="variable"?[head]:[]),key];
    return sub([...terms.map(project),count("support")],
      [distinct([...terms,parent,y],[...restrict,...scope([edge(head),{kind:"union",branches:bodyBranches()},not(p1,head),
        filter(binary("||",fn("!BOUND",e(p2)),binary("!=",e(p2),e(head))))])])],terms.map(e));
  };
  const bodies=(restrict:SparqlPattern[]=[])=>sub([project(key),count("bodySize")],[distinct([key,parent,y],[...restrict,...scope([{kind:"union",branches:bodyBranches()}])])],[e(key)]);
  const definitions=(head:SparqlTerm,headRestriction:SparqlPattern[]=[],keyRestriction:SparqlPattern[]=[])=>{
    const terms=[...(head.kind==="variable"?[head]:[]),key];
    return distinct(terms,[supports(head,[...headRestriction,...keyRestriction]),headSizes(head,"headSize",undefined,headRestriction),bodies(keyRestriction),
      filter(binary(">=",e(v("support")),num(minSupport))),
      filter(binary(">=",binary("/",e(v("support")),e(v("headSize"))),num(minHeadCoverage))),
      filter(binary(">=",binary("/",e(v("support")),e(v("bodySize"))),num(minConfidence)))]);
  };
  // A candidate must have at least one qualifying definition of the carrier.
  // This is a join on canonical rule keys, not on the head argument pairs.
  // Do not restrict the candidate's final definition set to those shared keys:
  // all its qualifying rules are required for the exact Jaccard denominator.
  const referenceRules=definitions(ref);
  if(pair && pairCandidate){
    const candidateRules=definitions(pair);
    const ruleBudgetQuery=buildSelectQuery({directives,projections:[as(binary("+",e(v("referenceRules")),e(v("candidateRules"))),"rules")],where:[sub([count("referenceRules")],[supports(ref)]),sub([count("candidateRules")],[supports(pair)])]}, iriContext, serverProfile);
    const query=buildSelectQuery({directives,projections:[as(e(pair),"c1"),...["referenceDefinitions","candidateDefinitions","commonDefinitions"].map(n=>project(v(n)))],where:[sub([count("referenceDefinitions")],[referenceRules]),sub([count("candidateDefinitions")],[candidateRules]),sub([count("commonDefinitions",key)],[referenceRules,candidateRules])]}, iriContext, serverProfile);
    return {query,budgetQuery:pairBudget!,ruleBudgetQuery,algorithm,carrier,confidenceN,pairCandidate};
  }
  const sharedRules=definitions(c1,[],[referenceRules]);
  const candidates=distinct([c1],[sharedRules,not(c1,ref)]);
  const budgetQuery=budgetFor(candidates);
  const ruleBudgetQuery=buildSelectQuery({directives,projections:[as(binary("+",e(v("referenceRules")),e(v("candidateRules"))),"rules")],where:[
    sub([count("referenceRules")],[supports(ref)]),sub([count("candidateRules")],[supports(c1,[candidates])])]}, iriContext, serverProfile);
  const referenceDefinitions=sub([count("referenceDefinitions")],[referenceRules]);
  const candidateDefinitions=sub([project(c1),count("candidateDefinitions")],[definitions(c1,[candidates])],[e(c1)]);
  const commonDefinitions=sub([project(c1),count("commonDefinitions")],[sharedRules,not(c1,ref)],[e(c1)]);
  const similarity=binary("/",fn("<http://www.w3.org/2001/XMLSchema#double>",e(v("commonDefinitions"))),binary("-",binary("+",e(v("referenceDefinitions")),e(v("candidateDefinitions"))),e(v("commonDefinitions"))));
  const query=buildSelectQuery({directives,projections:[...resultProjection,as(similarity,"similarity")],
    where:[commonDefinitions,referenceDefinitions,candidateDefinitions],
    orderBy:[{direction:"DESC",expression:e(v("similarity"))},{direction:"ASC",expression:e(c1)}],limit:maxCandidates+1}, iriContext, serverProfile);
  return {query,budgetQuery,ruleBudgetQuery,algorithm,carrier,confidenceN};
}

function buildSelectQuery(args: {
  preserveScopeBindings?: boolean;
  directives: SparqlDirective[];
  projections: SparqlProjection[];
  where: SparqlPattern[];
  distinct?: boolean;
  groupBy?: SparqlExpression[];
  orderBy?: SparqlOrder[];
  limit?: number;
  offset?: number;
}, iriContext: FctIriContext = createFctIriContext(), serverProfile?: GraphServerCompilerProfile): string {
  const document = new SparqlQueryDocument({ kind: "select", ...args }, iriContext, serverProfile);
  return document.toString();
}

const DEFAULT_INDEX_LABEL = "http://www.w3.org/2000/01/rdf-schema#label";
// The Sheet (or temporary URL override) is the sole language setting.
// A restored <view> never carries a language preference.
function indexLabelPredicates(view: XmlNode | null): string[] {
  const list = (view?.attributes.indexLabels || DEFAULT_INDEX_LABEL).split(/[\s,]+/).filter(Boolean);
  const values = [...new Set(list)];
  if (!values.length || values.length > 20 || values.some((value) => !iri(value)))
    throw new Error("Alphabet label selectors must contain 1–20 valid predicate IRIs.");
  return values;
}

export type FctFederationContext = {
  /** Actual selected source endpoint, not a registry host-only shortcut. */
  liveEndpoint: string;
  /** Endpoint on which the compiled query will run. */
  executionEndpoint: string;
  /** Default personal status graph@server for legacy unqualified <status>. */
  defaultStatusAddr: string;
  /** Named graph containing W3C SHACL shapes on the execution endpoint. */
  validateShapesGraph?: string;
  /** OTC transcoders may be seeded into a distinct personal named graph. */
  providerOtcGraph?: string;
};

export function buildFctSparql(xml: string, requestedView?: string, graphOnly = false, countOnly = false, discoverGraph: boolean | "first" = false, countFreeFacet = false, federation?: FctFederationContext, preferredLanguage = effectiveMaestroLanguage(), statusCandidateIris?: readonly string[], predicateAnalysisStage?: PredicateAnalysisStage, tensorEvidenceStage?: TensorEvidenceStage, preserveScopeBindings = false, populationFirstFacetBenchmark = false, observation?: { reference?: boolean; facetId:string; page:readonly SparqlBindingTerm[]; previewExpression?:string; previewBlock?:string; previewBlockNodeId?:string; previewInputExpression?:string; allowedBifFunctions?:readonly string[]}, _orderResults = false, serverProfile?: GraphServerCompilerProfile, classTreeOverride?: boolean): CompiledFctQuery {
  if (!xml.trim()) throw new Error("The FCT query XML is empty.");
  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    const details = validation && typeof validation === "object" && "err" in validation
      ? String((validation as { err?: { msg?: string; line?: number; col?: number } }).err?.msg ?? "Invalid XML")
      : "Invalid XML";
    throw new Error(`Invalid FCT query XML: ${details}`);
  }
  const parsed = parser.parse(xml) as Record<string, unknown>;
  if (!parsed.query || typeof parsed.query !== "object" || Array.isArray(parsed.query)) throw new Error("The XML must have a query root element.");
  const queryNamespaces = collectFctXmlNamespaces(parsed.query);
  const iriContext = createFctIriContext(queryNamespaces);
  const root = toNode("query", parsed.query, {}, iriContext, serverProfile);
  // Resolve the endpoint-specific builder profile for client-side FCT consumers
  // that do not pass it explicitly. This keeps previews and facet queries on
  // the same vendor dialect as the live Graph Server whenever the profile is cached.
  if (!serverProfile) {
    const address = root.attributes.addr ?? "";
    const separator = address.indexOf("@");
    const endpoint = (separator >= 0 ? address.slice(separator + 1) : address).trim();
    if (endpoint) serverProfile = getCachedGraphServerCompilerProfile(endpoint) ?? undefined;
  }
  if (observation?.previewBlock && observation.previewBlockNodeId) {
    const removePreviewNode = (nodes: XmlNode[]): XmlNode[] => nodes.flatMap(node => {
      if (node.attributes.id === observation.previewBlockNodeId) return [];
      node.children = removePreviewNode(node.children);
      return [node];
    });
    root.children = removePreviewNode(root.children);
  }
  const findView = (nodes: XmlNode[]): XmlNode | null => {
    for (const node of nodes) {
      if (node.name === "view") return node;
      const nested = findView(node.children);
      if (nested) return nested;
    }
    return null;
  };
  const viewNode = findView(root.children);
  if (viewNode && Object.hasOwn(viewNode.attributes, "sort")) {
    throw new Error("Malformed FCT Query: <view sort> is not supported; use sort-asc or sort-desc.");
  }
  const viewType = viewNode?.attributes.type ?? "";
  if (viewNode && (Object.hasOwn(viewNode.attributes, "kind") || Object.hasOwn(viewNode.attributes, "kindFilter")) &&
      viewType !== FCT_VIEW_TYPES.PROPERTIES && viewType !== FCT_VIEW_TYPES.PROPERTIES_IN)
    throw new Error("Malformed FCT Query: view kind and kindFilter are valid only for properties and properties-in views.");
  if (viewNode && (Object.hasOwn(viewNode.attributes, "kind-property") || Object.hasOwn(viewNode.attributes, "kindFilter-property")) &&
      viewType !== FCT_VIEW_TYPES.PROPERTIES)
    throw new Error("Malformed FCT Query: property kind filters are valid only for properties views.");
  if (viewNode && (Object.hasOwn(viewNode.attributes, "kind-role") || Object.hasOwn(viewNode.attributes, "kindFilter-role")) &&
      viewType !== FCT_VIEW_TYPES.PROPERTIES_IN)
    throw new Error("Malformed FCT Query: role kind filters are valid only for properties-in views.");
  // Find the exact scope carrying the authoritative <view>; list-values
  // columns live alongside that view, never in a JSON request.
  const findViewParent = (node: XmlNode): XmlNode | null => {
    if (node.children.includes(viewNode as XmlNode)) return node;
    for (const child of node.children) {
      const found = findViewParent(child);
      if (found) return found;
    }
    return null;
  };
  const viewParent = viewNode ? findViewParent(root) : null;
  const rawView = requestedView || viewNode?.attributes.type || FCT_VIEW_TYPES.TEXT;
  graphOnly = graphOnly || rawView === FCT_VIEW_TYPES.GRAPHS;
  // A count-distinct view is declarative FCT, never a post-compiled SPARQL rewrite.
  countOnly = countOnly || rawView === FCT_VIEW_TYPES.COUNT_DISTINCT;
  if (!isFctViewType(rawView)) {
    throw new Error(`The '${rawView}' view is not supported by the SPARQL translator.`);
  }
  const view: FctSparqlView = rawView;
  const kindAttributes = ["kind", "kindFilter", "kind-property", "kindFilter-property", "kind-role", "kindFilter-role"];
  if (viewNode && kindAttributes.some(name => Object.hasOwn(viewNode.attributes, name)) &&
      ![FCT_VIEW_TYPES.PROPERTIES, FCT_VIEW_TYPES.PROPERTIES_IN].includes(viewNode.attributes.type as typeof FCT_VIEW_TYPES.PROPERTIES)) {
    throw new Error("Malformed FCT Query: Kind attributes are supported only on Properties and Properties-in views.");
  }
  const predicateAnalysisView = view === FCT_VIEW_TYPES.PROPERTIES_RANK ||
    view === FCT_VIEW_TYPES.PROPERTIES_CLUSTER || view === FCT_VIEW_TYPES.CLUSTERS;
  const synset = view === FCT_VIEW_TYPES.PROPERTIES_SYNSET;
  const synsetAlgorithm = synset ? predicateSynsetAlgorithm(viewNode?.attributes.algorithm) : undefined;
  let synsetDetached = false;
  if (synset) {
    if (graphOnly || countOnly || discoverGraph || !viewNode || !viewParent ||
        !["property", "property-of"].includes(viewParent.name) || !iri(viewParent.attributes.iri ?? "", iriContext) || viewParent.attributes.derive)
      throw new Error("properties-synset requires a concrete property or property-of view carrier.");
    const views = (node: XmlNode): number => Number(node.name === "view") + node.children.reduce((n,c)=>n+views(c),0);
    if (views(root)!==1) throw new Error("properties-synset requires exactly one view.");
    if (viewNode.children.length || viewNode.attributes.kindFilter || viewNode.attributes.kind && viewNode.attributes.kind!=="all")
      throw new Error("properties-synset does not support view-local value projections or Kind filters; express constraints in the FCT tree.");
    // The carrier is a projection, not an implicit existential constraint.
    // If it carries explicit constraints, OR membership or references, retain
    // its original semantics and project its parent instead.
    const refs = inspectFctValueReferences(root as ReferenceNode);
    const id = viewParent.attributes.id ?? "";
    const rid = viewParent.attributes.rid;
    const usesRelation = (node:XmlNode):boolean => Boolean(rid && node.attributes.pid === rid) || node.children.some(usesRelation);
    const referenced = refs.references.some(edge => edge.targetId === id) || usesRelation(root);
    const canDetach = viewParent.children.every(c=>c===viewNode) && !viewParent.attributes.uid &&
      !viewParent.attributes.exclude && !viewParent.attributes.group && !viewParent.attributes.inference && !viewParent.attributes.same_as && !referenced;
    if (canDetach) {
      const relocate = (node:XmlNode):boolean => {
        const at=node.children.indexOf(viewParent);
        if (at>=0) {node.children.splice(at,1,viewNode);return true;}
        return node.children.some(relocate);
      };
      synsetDetached=relocate(root);
    }
  }
  const rankingAlgorithm = view === FCT_VIEW_TYPES.PROPERTIES_RANK
    ? predicateRankAlgorithm(viewNode?.attributes.algorithm) : undefined;
  if (predicateAnalysisStage && !predicateAnalysisView)
    throw new Error("Predicate analytical stages require one of the three predicate analytics views.");
  if (predicateAnalysisStage && predicateAnalysisStage.kind !== "incidence" && rankingAlgorithm !== "fur")
    throw new Error("Facet Utility statistics require the FUR ranking algorithm.");
  // Column selection reads view-plane <a> references alongside the view.
  // Only merge-values omits those focus-scope facets from population WHERE;
  // list-values retains every relationship as an ordinary FCT selector.
  const valueView = view === FCT_VIEW_TYPES.LIST_VALUES || view === FCT_VIEW_TYPES.MERGE_VALUES;
  const mergeProjectionNodes = new Set<XmlNode>();
  const listValueProjections: NonNullable<CompiledFctQuery["listValueProjections"]> = [];
  if (valueView && viewParent) {
    const index = indexFctPaths(root);
    const boundTerms = (target: XmlNode): SparqlBindingTerm[] => target.children.flatMap(child => {
      if (child.name !== "value" || child.attributes.op === "regex" || child.attributes.enabled === "false") return [];
      const bound = valueTerm(child, true);
      if (bound?.kind === "iri") return [{ type: "uri", value: bound.value }];
      if (bound?.kind === "literal") return [{ type: "literal", value: bound.value,
        ...(bound.language ? { "xml:lang": bound.language } : {}),
        ...(bound.datatype?.kind === "iri" ? { datatype: bound.datatype.value } : {}) }];
      return [];
    });
    const addColumn = (id: string, hops: FctPathHop[], target: XmlNode, ref?: string) => {
      if (["no","false","0"].includes((target.attributes.isVisible ?? "true").trim().toLowerCase())) return;
      if (!id || listValueProjections.some(column => column.id === id))
        throw new Error(`FCT projected column ID is missing or duplicated: ${id}`);
      if (hops.length < 1 || hops.length > 16 || hops.some(hop => !iri(hop.iri, iriContext)))
        throw new Error(`Malformed FCT projected relationship path for ${id}.`);
      const boundValues = boundTerms(target);
      listValueProjections.push({ id, property: hops[hops.length - 1].iri, direction: hops[0].direction,
        path: hops.map(hop => hop.iri), hops,
        ...(ref ? { ref } : boundValues.length ? { boundValues } : {}) });
      if (listValueProjections.length > 24) throw new Error("FCT value views support at most 24 columns.");
    };
    // Single-hop columns need no anchor. A descendant is addressed explicitly
    // through <a id=... href=...>, not inferred from predicate shape.
    for (const node of viewParent.children) {
      if (node.name !== "property" && node.name !== "property-of") continue;
      mergeProjectionNodes.add(node);
      const id = node.attributes.id;
      if (!id) throw new Error("FCT projected property/role requires an ID.");
      if (node.attributes.column !== "false" && !["no", "false", "0"].includes((node.attributes.isVisible ?? "true").trim().toLowerCase())) addColumn(id, [{id, iri: node.attributes.iri ?? "", direction: node.name === "property" ? "forward" : "reverse"}], node);
    }
    // Anchors can live beside <view> (legacy) or directly inside their
    // successor relationship (current UI). In either form getPath is resolved
    // from the *same* active view carrier, never from the anchor's parent.
    const projectAnchors = (parent: XmlNode): void => {
      for (const child of parent.children) {
        if (child.name === "a") {
          // Detached merge-values copies name the target with `ref`, evaluated in projectionScope.
          if (child.attributes.ref && parent === viewParent) {
            addColumn(child.attributes.id ?? "", [{ id: "", iri: child.attributes.iri ?? "",
              direction: child.attributes.direction === "reverse" ? "reverse" : "forward" }], child, child.attributes.ref);
            continue;
          }
          const href = child.attributes.href ?? "";
          const descendant = getPath(index, viewParent, href);
          const selfAnchor = parent.attributes.id === href;
          // An anchor held elsewhere belongs to that owner's context, not to this view.
          if (parent !== viewParent && !selfAnchor) continue;
          if (descendant) addColumn(child.attributes.id ?? "", descendant.path, descendant.target);
          else {
            const reference = getReferencePath(index, viewParent, href);
            if (!reference) throw new Error(`Invalid FCT projection anchor ${child.attributes.id ?? ""}: target is not a relationship node.`);
            addColumn(child.attributes.id ?? "", reference.path, reference.target, href);
          }
        } else if (child.name === "property" || child.name === "property-of") {
          projectAnchors(child);
        }
      }
    };
    projectAnchors(viewParent);
  }
  const propertyUsageView = view === FCT_VIEW_TYPES.LIST_SUBJECTS || view === FCT_VIEW_TYPES.LIST_OBJECTS;
  // A property-usage projection is meaningful only when rdf:Property is bound
  // in the exact scope carrying <view>. A class on an unrelated sibling path
  // must not grant access to list-subjects/list-objects.
  if (propertyUsageView) {
    const propertyClass = "http://www.w3.org/1999/02/22-rdf-syntax-ns#Property";
    const scope = viewParent ?? root;
    if (!scope.children.some((node) => node.name === "class" && node.attributes.iri === propertyClass))
      throw new Error(`FCT view '${view}' requires <class iri="${propertyClass}"> in its own focus context.`);
  }
  const parsePage = (raw: string | undefined, fallback: number, max: number) => {
    const value = Number(raw ?? fallback);
    return Number.isSafeInteger(value) && value >= 0 ? Math.min(value, max) : fallback;
  };
  const limit = parsePage(viewNode?.attributes.limit, 30, Number.MAX_SAFE_INTEGER) || 30;
  const offset = parsePage(viewNode?.attributes.offset, 0, Number.MAX_SAFE_INTEGER);
  // The view's candidate ceiling is independent of output paging and is
  // supplied by its provider through FCT XML, never by a server IndexedDB read.
  const requestedCandidateLimit = viewNode?.attributes["max-candidates"];
  const maxPredicateCandidates = predicateAnalysisView || synset
    ? Number(requestedCandidateLimit ?? DEFAULT_PREDICATE_ANALYSIS_CANDIDATES)
    : undefined;
  if ((predicateAnalysisView || synset) && (!Number.isSafeInteger(maxPredicateCandidates) ||
    maxPredicateCandidates! < 1 || maxPredicateCandidates! > MAX_PREDICATE_ANALYSIS_CANDIDATES))
    throw new Error(`Predicate analytics max-candidates must be an integer from 1 to ${MAX_PREDICATE_ANALYSIS_CANDIDATES}.`);
  const maxPredicateIncidenceRows = predicateAnalysisView || synset
    ? Number(viewNode?.attributes["max-incidence-rows"] ?? DEFAULT_PREDICATE_ANALYSIS_INCIDENCE_ROWS)
    : undefined;
  if ((predicateAnalysisView || synset) && (!Number.isSafeInteger(maxPredicateIncidenceRows) ||
    maxPredicateIncidenceRows! < 1 || maxPredicateIncidenceRows! > MAX_PREDICATE_ANALYSIS_INCIDENCE_ROWS))
    throw new Error(`Predicate analytics max-incidence-rows must be an integer from 1 to ${MAX_PREDICATE_ANALYSIS_INCIDENCE_ROWS}.`);
  const timeoutRaw = parseFctViewTimeout(viewNode?.attributes.timeout) ?? Number(root.attributes.timeout ?? 0);
  const timeoutMs = Number.isSafeInteger(timeoutRaw) && timeoutRaw >= 0 ? timeoutRaw : 0;
  if (synset && (timeoutRaw !== timeoutMs || timeoutMs > 2147483647)) throw new Error("Invalid property synset timeout.");
  const sortOrders = parseFctSortOrders(root, viewNode, serverProfile);
  const badgesAttr = (viewNode?.attributes.badges ?? root.attributes.badges ?? "").trim().toLowerCase();
  const badgesEnabled = ["yes", "true", "1", "on"].includes(badgesAttr);
  const textNode = root.children.find((node) => node.name === "text");
  const searchText = textNode?.text.trim() ?? "";
  const {byId: referenceNodes, references: referenceEdges, referencedSubjects} =
    inspectFctValueReferences(root as ReferenceNode);
  const rootId = root.attributes.id ?? "";
  if (!/^[a-z][a-z0-9]*$/.test(rootId))
    throw new Error("Malformed FCT Query: the root Query Tree ID is missing or invalid.");
  const bindingAliases: Record<string, string> = {};
  const privateVariable = (purpose: string, protocolName?: string): SparqlTerm => {
    const name = fctVar(rootId, purpose).slice(1);
    if (protocolName) bindingAliases[name] = protocolName;
    return variable(name);
  };
  // Public FCT columns keep their historic names in XML, never as raw
  // in-scope SPARQL aliases that could overlap with a canonical ?nodeId.
  const outputVariable = (column: string): SparqlTerm => {
    const name = fctOutputVar(rootId, column);
    bindingAliases[name.slice(1)] = column;
    return variable(name.slice(1));
  };
  const buildPopulation: FctValueReferenceResolver["buildPopulation"] = (targetId, valueId, ancestors, member) => {
    if ((ancestors?.size ?? 0) > 20 || ancestors?.has(valueId))
      throw new Error(`Malformed FCT Query: cyclic fromView reference at ${valueId}.`);
    const targetNode = referenceNodes.get(targetId);
    if (!targetNode) throw new Error(`Malformed FCT Query: unknown fromView target ${targetId}.`);
    const omitted = new Set([...(ancestors ?? []), valueId]);
    // Relocate only the synthetic view; the real Browse query is immutable.
    const cloned = structuredClone(root);
    const movedView = structuredClone(viewNode ?? {name:"view",attributes:{type:"list"},text:"",children:[],namespaceBindings:root.namespaceBindings,iriContext:root.iriContext});
    movedView.attributes = {...movedView.attributes,type:"list",offset:"0"};
    const reposition = (node: XmlNode): void => {
      node.children = node.children.filter(child => child.name !== "view");
      for (const child of node.children) reposition(child);
      if (node.attributes.id === targetId) node.children.push(structuredClone(movedView));
    };
    reposition(cloned);
    const innerErrors:string[] = [];
    const innerWhere:SparqlPattern[] = [];
    const innerState = {next:2,target:null as SparqlTerm|null,targetParent:null as SparqlTerm|null,serverProfile,
      statusBindings:[] as Array<{variable:string;uri:string;addr?:string}>,
      grouping:[] as Array<{subject:SparqlTerm;predicate:SparqlTerm;direction:"forward"|"reverse";nodeId:string;optional?:boolean}>,
      relationBindings:new Map<string,SparqlTerm>(),
      references:{rootId,subjects:referencedSubjects,buildPopulation,ancestors:omitted},tensorEvidence:Boolean(tensorEvidenceStage)};
    compileConstraints(cloned.children,variable(rootId),innerWhere,innerErrors,innerState);
    if (innerErrors.length) throw new Error(innerErrors.join(" "));
    const subText = cloned.children.find(child => child.name === "text");
    const search = subText?.text.trim() ?? "";
    if (search) innerWhere.unshift(...(fullTextPatterns(search,subText?.attributes.property,subText?.attributes.exact === "true",subText?.attributes.type ?? "", rootId, iriContext, createSparqlBuilder(serverProfile)) ?? []));
    if (!innerWhere.some(pattern=>["triple","full-text","graph","quad-map","union"].includes(pattern.kind)))
      innerWhere.unshift({kind:"triple",subject:variable(rootId),predicate:variable("maestroAnyPredicate"),object:variable("maestroAnyValue")});
    return {kind:"select",directives:[],distinct:true,
      projections:[{expression:termExpr(innerState.target ?? variable(rootId)),as:member}],where:innerWhere};
  };
  const referenceResolver: FctValueReferenceResolver = {rootId,subjects:referencedSubjects,buildPopulation};
  const constraints: SparqlPattern[] = [];
  const errors: string[] = [];
  const state: {
    next: number;
    target: SparqlTerm | null;
    targetParent: SparqlTerm | null;
    focusParent?: { term: SparqlTerm; predicate: string; direction: "forward" | "reverse" };
    focusAncestors?: SparqlTerm[];
    statusBindings: Array<{ variable: string; uri: string; addr?: string }>;
    badgeColumns?: Array<{ colName: string; property: string; direction: "forward" | "reverse"; variable: SparqlTerm }>;
    grouping: Array<{ subject: SparqlTerm; predicate: SparqlTerm; direction: "forward" | "reverse"; nodeId: string; optional?: boolean }>;
    relationBindings: Map<string, SparqlTerm>;
    serverProfile?: GraphServerCompilerProfile;
    mergeProjectionNodes?: ReadonlySet<XmlNode>;
    references?: FctValueReferenceResolver;
    tensorEvidence?: boolean;
  } = {
    next: 2,
    target: null,
    targetParent: null,
    statusBindings: [],
    grouping: [],
    relationBindings: new Map(),
    serverProfile,
    references: referenceResolver, tensorEvidence: Boolean(tensorEvidenceStage),
    mergeProjectionNodes: view === FCT_VIEW_TYPES.MERGE_VALUES ? mergeProjectionNodes : undefined,
    badgeColumns: badgesEnabled ? [] : undefined,
  };
  // A generated FCT resource-set query may carry several root URI values.
  // They are alternatives (OR); relationship-local multiple values remain AND.
  const rootUriMembers = root.children.filter(node => node.name === "value" && node.attributes.datatype === "uri");
  const rootValues = root.children.filter(node => node.name === "value");
  const xmlValuePage = valueView && rootValues.length > 0 &&
    rootValues.every(node => node.attributes.from === undefined && node.attributes.fromView === undefined) &&
    root.children.every(node => node.name === "value" || node.name === "view" || mergeProjectionNodes.has(node) || node.name === "a");
  const multipleRootMembers = !xmlValuePage && rootUriMembers.length > 1;
  if (multipleRootMembers && (rootUriMembers.length > 120 || rootValues.length !== rootUriMembers.length))
    throw new Error("FCT resource sets require 2–120 root URI values only.");
  const rootMemberTerms = multipleRootMembers ? rootUriMembers.map(node => valueTerm(node)) : [];
  if (rootMemberTerms.some(term => !term || term.kind !== "iri")) throw new Error("FCT resource set contains an invalid URI.");
  if (xmlValuePage) {
    if (rootValues.length > 100) throw new Error("FCT XML resource pages are limited to 100 RDF terms.");
    const terms = rootValues.map(node => valueTerm(node, true));
    const rejected = rootValues.flatMap((node, index) => terms[index] ? [] : [{
      index, id: node.attributes.id ?? "", datatype: node.attributes.datatype ?? "",
      lang: node.attributes["xml:lang"] ?? node.attributes.lang ?? "", value: node.text.slice(0, 512),
    }]);
    if (rejected.length) throw new Error(`Invalid RDF term in list-values resource page: ${JSON.stringify(rejected)}`);
    constraints.push({ kind: "values", variable: variable(rootId), values: terms as SparqlTerm[] });
  } else if (multipleRootMembers) constraints.push({kind:"union",branches:rootMemberTerms.map(term=>[{kind:"bind",expression:termExpr(term!),as:variable(rootId)}])});
  compileConstraints((multipleRootMembers || xmlValuePage) ? root.children.filter(node=>node.name!=="value") : root.children,
    variable(rootId), constraints, errors, state);
  if (errors.length) throw new Error(errors.join(" "));
  const target = state.target ?? variable(rootId);
  // Normal FCT results contain only normal value projections. Blank-node
  // Records are handled on demand using the existing RDF term type.
  const rootLiteralNode = root.children.find((node) => node.name === "value" &&
    node.attributes.datatype !== "uri" && !isBlankNodeTerm(node.attributes.datatype));
  const describeBounds = view === FCT_VIEW_TYPES.DESCRIBE ? bnodeDescribeBounds(viewNode?.attributes ?? {}) : null;
  const describeExpanded = describeBounds !== null;
  const describeLiteral = view === FCT_VIEW_TYPES.DESCRIBE && Boolean(rootLiteralNode) &&
    !root.children.some((node) => node.name === "property" || node.name === "property-of");
  const textNodeProperty = textNode?.attributes.property;
  const textPatterns = searchText ? fullTextPatterns(searchText, textNodeProperty, textNode?.attributes.exact === "true", textNode?.attributes.type ?? "", rootId, iriContext, createSparqlBuilder(serverProfile)) : null;
  if (searchText && !textPatterns) throw new Error("The text search contains no searchable terms.");
  const where: SparqlPattern[] = [...(textPatterns ?? []), ...constraints];
  // Root LIST/LIST_COUNT views focus resources. When a root text property is
  // present, apply preferred-language eligibility to that property's value,
  // never to the resource focus. This intentionally selects one allowlisted
  // root property for the whole query.
  let rootPropertyLanguageNode: XmlNode | null = null;
  let languageFilterTrace: string | undefined;
  // A fixed subject expressed by a top-level <value> still needs a triple
  // pattern to bind it, particularly for list/text/DESCRIBE views.
  //const hasBindingPattern = where.some((pattern) => pattern.kind === "triple" || pattern.kind === "full-text" || pattern.kind === "graph" || pattern.kind === "quad-map");
  //if (!hasBindingPattern) where.unshift({ kind: "triple", subject: variable(rootId), predicate: privateVariable("exist_predicate0", "p0"), object: privateVariable("exist_object0", "o0") });
  
  
  
  const hasBindingPattern = where.some(
  (pattern) =>
    pattern.kind === "triple" ||
    pattern.kind === "full-text" ||
    pattern.kind === "graph" ||
    pattern.kind === "quad-map"
);

const viewSuppliesTriple =
  view === FCT_VIEW_TYPES.PROPERTIES ||
  view === FCT_VIEW_TYPES.PROPERTIES_IN ||
  view === FCT_VIEW_TYPES.CLASSES ||
  predicateAnalysisView || synset;

if (!hasBindingPattern && !viewSuppliesTriple && !xmlValuePage) {
  // A root-bound URI may have *only incoming* links. A triple pattern in
  // either direction makes a root list valid without inventing a relationship
  // in the authoritative FCT XML. This is Maestro's extension to native FCT.
  const isRootUri = root.children.some((child) =>
    child.name === "value" && child.attributes.datatype === "uri");
  const isRootLiteral = root.children.some((child) =>
    child.name === "value" && child.attributes.datatype !== "uri" && child.attributes.datatype !== "bnode");
  where.unshift(isRootUri
    ? { kind: "union", branches: [
        [{ kind: "triple", subject: variable(rootId), predicate: privateVariable("exist_predicate0", "p0"), object: privateVariable("exist_object0", "o0") }],
        [{ kind: "triple", subject: privateVariable("exist_incoming0", "incoming0"), predicate: privateVariable("exist_predicate1", "p1"), object: variable(rootId) }],
      ] }
    : isRootLiteral
      ? { kind: "triple", subject: privateVariable("exist_incoming0", "incoming0"), predicate: privateVariable("exist_predicate0", "p0"), object: variable(rootId) }
      : { kind: "triple", subject: variable(rootId), predicate: privateVariable("exist_predicate0", "p0"), object: privateVariable("exist_object0", "o0") });
}


  
  
  // Resolve exactly one language source at compile time:
  // active text match > first isLabel property > existing rdfs:label > synthetic root rdfs:label.
  // Untagged literals inherit the selected Sheet language for eligibility.
  const selectedSheetLanguage = validMaestroLanguage(preferredLanguage);
  if (!selectedSheetLanguage) throw new Error("Invalid preferred language code.");
  const languageBuilder = createSparqlBuilder(serverProfile);
  const languageFilterPlan = languageBuilder.buildLanguageFilter(selectedSheetLanguage, {
    includeIri: false,
    includeBlankNode: false,
    includeLanguageNeutralLiteral: true,
  });
  const emitLanguageFilter = (value: SparqlTerm, callerId: string): SparqlPattern => {
    const term = termExpr(value);
    const isLiteral: SparqlExpression = { kind: "function", name: "isLiteral", args: [term] };
    const lang = { kind: "function", name: "LANG", args: [term] } satisfies SparqlExpression;
    const languageRange: SparqlExpression = {
      kind: "function",
      name: "LANGMATCHES",
      args: [lang, termExpr(literalTerm(languageFilterPlan.language))],
    };
    const neutralLanguage: SparqlExpression = binary("=", lang, termExpr(literalTerm("")));
    // Virtuoso's catalogue-selected COALESCE form and the portable IF form
    // implement the same rule: an untagged literal is language-neutral and
    // therefore eligible; a tagged literal must match the selected range.
    const languageAccepted: SparqlExpression = languageFilterPlan.kind === "coalesce"
      ? {
          kind: "function",
          name: "COALESCE",
          args: [binary("||", neutralLanguage, languageRange), termExpr({ kind: "raw-term", value: "false" })],
        }
      : {
          kind: "function",
          name: "IF",
          args: [neutralLanguage, termExpr({ kind: "raw-term", value: "true" }), languageRange],
        };
    return {
      kind: "filter",
      expression: binary("&&", isLiteral, languageAccepted),
      diagnosticCallerId: callerId,
    };
  };
  const truthyFctFlag = (value: string | undefined) =>
    ["true", "yes", "1"].includes((value ?? "").trim().toLowerCase());
  const attachLanguageAnchor = (
    patterns: SparqlPattern[],
    predicateIri: string,
    valueName: string,
    callerId: string,
  ): boolean => {
    for (const pattern of patterns) {
      if (
        pattern.kind === "triple" &&
        pattern.predicate.kind === "iri" &&
        pattern.predicate.value === predicateIri &&
        pattern.object.kind === "variable" &&
        pattern.object.name === valueName
      ) {
        // The selected source is resolved once at compile time. There are no
        // runtime probes, fallback branches, or UNIONs between source choices.
        patterns.push(emitLanguageFilter(pattern.object, callerId));
        return true;
      }
      if (
        (pattern.kind === "optional" || pattern.kind === "group" || pattern.kind === "graph" ||
          pattern.kind === "service" || pattern.kind === "quad-map") &&
        attachLanguageAnchor(pattern.patterns, predicateIri, valueName, callerId)
      ) return true;
      if (pattern.kind === "union") {
        for (const branch of pattern.branches) {
          if (attachLanguageAnchor(branch, predicateIri, valueName, callerId)) return true;
        }
      }
      if (pattern.kind === "subquery" &&
        attachLanguageAnchor(pattern.query.where, predicateIri, valueName, callerId)) return true;
    }
    return false;
  };
  if (selectedSheetLanguage === "all") {
    // "All" is a true compiler no-op: no anchor variable, label pattern, or FILTER.
    languageFilterTrace = JSON.stringify({
      diagnosticSchema: "maestro-language-anchor-v1",
      language: "all",
      anchor: null,
      filterEmitted: false,
    });
  } else {
    const hasTextAnchor = Boolean(textNode && searchText.trim());
    if (hasTextAnchor) {
      // fullTextPatterns binds this exact value as the text-match object.
      const value = privateVariable("text_value");
      where.push(emitLanguageFilter(value, "query-language-anchor-text"));
      languageFilterTrace = JSON.stringify({
        diagnosticSchema: "maestro-language-anchor-v1",
        language: selectedSheetLanguage,
        anchor: "text-match",
        variable: serializeTerm(value, iriContext),
        filterEmitted: true,
      });
    } else {
      const findFirstIsLabel = (nodes: XmlNode[]): XmlNode | null => {
        for (const node of nodes) {
          const predicate = iri(node.attributes.iri ?? "", node.iriContext);
          if (
            node.name === "property" &&
            truthyFctFlag(node.attributes.isLabel) &&
            /^[a-z][a-z0-9]*$/.test(node.attributes.id ?? "") &&
            predicate?.kind === "iri"
          ) return node;
          const nested = findFirstIsLabel(node.children);
          if (nested) return nested;
        }
        return null;
      };
      const findRdfsLabel = (nodes: XmlNode[]): XmlNode | null => {
        const labelIri = "http://www.w3.org/2000/01/rdf-schema#label";
        for (const node of nodes) {
          const predicate = iri(node.attributes.iri ?? "", node.iriContext);
          if (
            node.name === "property" &&
            /^[a-z][a-z0-9]*$/.test(node.attributes.id ?? "") &&
            predicate?.kind === "iri" &&
            predicate.value === labelIri
          ) return node;
          const nested = findRdfsLabel(node.children);
          if (nested) return nested;
        }
        return null;
      };
      const customLabelNode = findFirstIsLabel(root.children);
      const rdfsLabelNode = customLabelNode ? null : findRdfsLabel(root.children);
      const selectedLabelNode = customLabelNode ?? rdfsLabelNode;
      const selectedPredicate = selectedLabelNode
        ? iri(selectedLabelNode.attributes.iri ?? "", selectedLabelNode.iriContext)
        : null;
      const selectedPredicateIri = selectedPredicate?.kind === "iri" ? selectedPredicate.value : null;
      const selectedNodeId = selectedLabelNode?.attributes.id ?? null;
      const callerId = customLabelNode
        ? "query-language-anchor-is-label"
        : "query-language-anchor-label";
      const attached = selectedPredicateIri && selectedNodeId
        ? attachLanguageAnchor(where, selectedPredicateIri, selectedNodeId, callerId)
        : false;
      if (selectedPredicateIri && selectedNodeId && attached) {
        languageFilterTrace = JSON.stringify({
          diagnosticSchema: "maestro-language-anchor-v1",
          language: selectedSheetLanguage,
          anchor: customLabelNode ? "isLabel-property" : "existing-rdfs-label",
          nodeId: selectedNodeId,
          predicate: selectedPredicateIri,
          variable: serializeTerm(variable(selectedNodeId), iriContext),
          filterEmitted: true,
        });
      } else {
        // With neither a usable isLabel relationship nor an existing rdfs:label
        // relationship, use one synthetic root rdfs:label relationship.
        const predicateIri = "http://www.w3.org/2000/01/rdf-schema#label";
        const value = privateVariable("language_anchor");
        where.push({
          kind: "optional",
          patterns: [
            { kind: "triple", subject: variable(rootId), predicate: iriTerm(predicateIri), object: value },
            emitLanguageFilter(value, "query-language-anchor-synthetic-label"),
          ],
        });
        languageFilterTrace = JSON.stringify({
          diagnosticSchema: "maestro-language-anchor-v1",
          language: selectedSheetLanguage,
          anchor: "synthetic-root-rdfs-label",
          predicate: predicateIri,
          variable: serializeTerm(value, iriContext),
          filterEmitted: true,
        });
      }
    }
  }
  const address = root.attributes.addr ?? "";
  const delimiter = address.indexOf("@");
  if (delimiter < 0 || !address.slice(delimiter + 1).trim()) {
    throw new Error('The query addr attribute must use "graph@graphserver" syntax (graph may be empty).');
  }
  const graph = address.slice(0, delimiter).trim();
  const graphTerm = graph && graph !== ALL_GRAPHS ? iri(graph) : null;
  if (graph && graph !== ALL_GRAPHS && !graphTerm) throw new Error("The graph portion of query addr is not a valid IRI.");
  const scopedWhere = graphTerm ? [{ kind: "graph", graph: graphTerm, patterns: where } satisfies SparqlPattern] : where;
  if (observation) {
    // This read-only Analysis projection is constrained to exactly the current
    // authoritative Results page. No post-filtering or population scan.
    if (!observation.page.length || observation.page.length > 100) throw new Error("Analysis observation page requires 1–100 actual Results terms.");
    const find = (parent:XmlNode):{node:XmlNode;parent:XmlNode}|null=>{
      for(const child of parent.children){
        if(child.attributes.id===observation.facetId)return {node:child,parent};
        const nested=find(child);if(nested)return nested;
      }
      return null;
    };
    const selected=find(root);
    if (!selected || !["property","property-of"].includes(selected.node.name) || selected.node.attributes.exclude)
      throw new Error("Selected Analysis axis is not a value-bearing property or role in the FCT Query Tree.");
    const related=selected.node.attributes.rid ? state.relationBindings.get(selected.node.attributes.rid)
      : observation.reference ? variable(observation.facetId) : null;
    if (!related || related.kind!=="variable")throw new Error("Selected Analysis axis is unavailable in the active view scope.");
    const owner=variable(selected.parent===root ? rootId : selected.parent.attributes.id || rootId);
    const actualSubject=selected.node.name==="property-of" && !selected.node.attributes.derive ? related : owner;
    const actualObject=selected.node.name==="property-of" && !selected.node.attributes.derive ? owner : related;
    const terms=observation.page.map(row=>{
      if(row.type==="uri" && iri(row.value))return iriTerm(row.value);
      if(row.type==="literal")return literalTerm(row.value,row["xml:lang"],row.datatype?iri(row.datatype)??undefined:undefined);
      throw new Error("Analysis observations cannot VALUES-bind this RDF resource term.");
    });
    const original=selected.node.attributes.expression || "";
    const references=["inline","function"].includes(selected.node.attributes.derive ?? "")
      ? validateInlineFctExpression(original,new Set([rootId,...Array.from(state.relationBindings.values()).filter(t=>t.kind==="variable").map(t=>(t as {name:string}).name)]),allowedBifFunctionsFromChain(selected.node.attributes.functionChain,name=>createSparqlBuilder(serverProfile).allowsExtensionFunction(name))) : [];
    const previewAllowedBifFunctions = new Set([
      ...allowedBifFunctionsFromChain(selected.node.attributes.functionChain,name=>createSparqlBuilder(serverProfile).allowsExtensionFunction(name)),
      ...(observation.allowedBifFunctions ?? []).map(name => `bif:${name.toLowerCase()}`).filter(name=>createSparqlBuilder(serverProfile).allowsExtensionFunction(name)),
    ]);
    const permitted=new Set<string>([rootId,...Array.from(state.relationBindings.values()).filter(t=>t.kind==="variable").map(t=>(t as {name:string}).name)]);
    const observationWhere=[{kind:"values",variable:target,values:terms} satisfies SparqlPattern,...scopedWhere];
    const directives=queryDirectives(root, view === FCT_VIEW_TYPES.DESCRIBE || root.attributes["sponger-on"] === "all", serverProfile);
    if(observation.previewBlock && observation.previewInputExpression){
      const previewInput=variable("previewInput");
      const previewOutput=variable("previewOutput");
      const validated=validateDerivedSparqlBlock(observation.previewBlock,permitted);
      const previewWhere:SparqlPattern[]=[...observationWhere,
        {kind:"bind",expression:termExpr({kind:"raw-term",value:"("+observation.previewInputExpression+")"}),as:previewInput},
        {kind:"raw-pattern",value:validated.block.replace(/\?output\b/g,"?previewOutput")},
        {kind:"filter",expression:binary("&&",{kind:"function",name:"BOUND",args:[termExpr(previewInput)]},{kind:"function",name:"BOUND",args:[termExpr(previewOutput)]})},
      ];
      const query=buildSelectQuery({directives,distinct:false,projections:[{expression:termExpr(previewInput),as:previewInput},{expression:termExpr(previewOutput),as:previewOutput}],where:previewWhere,limit:1,preserveScopeBindings:true},iriContext,serverProfile);
      return {query,view,limit:1,offset:0,timeoutMs,target:serializeTerm(target,iriContext),graphOnly:false,countOnly:false,statusBindings:state.statusBindings};
    }
    if(observation.previewExpression && observation.previewInputExpression){
      // Preview needs one jointly bound input/output pair, not a distinct
      // population of every observation column. Keep the authoritative FCT
      // scope and page VALUES unchanged, but bind only the two expressions
      // that Preview consumes and stop at the first qualifying solution.
      const permitted=new Set([rootId,...Array.from(state.relationBindings.values()).filter(t=>t.kind==="variable").map(t=>(t as {name:string}).name)]);
      const operands=validateInlineFctExpression(observation.previewExpression,permitted,previewAllowedBifFunctions);
      validateInlineFctExpression(observation.previewInputExpression,permitted,previewAllowedBifFunctions);
      const previewInput=variable("previewInput");
      const previewOutput=variable("previewOutput");
      const previewWhere:SparqlPattern[]=[
        ...observationWhere,
        {kind:"bind",expression:termExpr({kind:"raw-term",value:`(${observation.previewInputExpression})`}),as:previewInput},
        {kind:"bind",expression:termExpr({kind:"raw-term",value:`(${observation.previewExpression})`}),as:previewOutput},
        {kind:"filter",expression:binary("&&",
          {kind:"function",name:"BOUND",args:[termExpr(previewInput)]},
          {kind:"function",name:"BOUND",args:[termExpr(previewOutput)]})},
      ];
      const projections:SparqlProjection[]=[
        ...operands.map(id=>({expression:termExpr(variable(id)),as:variable(`previewOperand_${id}`)})),
        {expression:termExpr(previewInput),as:previewInput},
        {expression:termExpr(previewOutput),as:previewOutput},
      ];
      const query=buildSelectQuery({directives,distinct:false,projections,where:previewWhere,limit:1,preserveScopeBindings:true},iriContext,serverProfile);
      return {query,view,limit:1,offset:0,timeoutMs,target:serializeTerm(target,iriContext),graphOnly:false,countOnly:false,statusBindings:state.statusBindings};
    }
    const projections:SparqlProjection[]=[
      {expression:termExpr(target),as:variable("obsItem")},
      {expression:termExpr(actualSubject),as:variable("obsSubject")},
      {expression:termExpr(actualObject),as:variable("obsObject")},
      {expression:termExpr(related),as:variable("obsValue")},
      ...(references.length===1 ? [{expression:termExpr(variable(references[0])),as:variable("obsInput")}] : []),
    ];
    const query=buildSelectQuery({directives,distinct:true,projections,where:observationWhere,limit:2501,preserveScopeBindings:true},iriContext,serverProfile);
    return {query,
      view,limit:2501,offset:0,timeoutMs,target:serializeTerm(target, iriContext),graphOnly:false,countOnly:false,statusBindings:state.statusBindings};
  }
  // Facet patterns must be evaluated in the same named graph as their focus
  // constraints. Otherwise a root URI filter can be evaluated inside GRAPH
  // before the subject is bound by the rdf:type/property triple outside it.
  const scopeWith = (facetPatterns: SparqlPattern[]): SparqlPattern[] => graphTerm
    ? [{ kind: "graph", graph: graphTerm, patterns: [...where, ...facetPatterns] }]
    : [...where, ...facetPatterns];
  // Federation is resolved from FCT XML BEFORE serialization. Serialized SPARQL
  // is never scanned or altered. Status addresses select the RDF graph and its
  // graph server independently from the live query's root addr.
  const canonical = (address: string) => {
    const url = new URL(address);
    url.hash = "";
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return url.toString();
  };
  const parseStatusAddress = (address: string) => {
    const separator = address.indexOf("@");
    if (separator <= 0 || !address.slice(separator + 1)) throw new Error('FCT <status addr> must be "graph@graphserver".');
    const graph = address.slice(0, separator), endpoint = address.slice(separator + 1);
    if (!iri(graph, iriContext) || !/^https?:\/\//.test(endpoint)) throw new Error("Invalid FCT status federation address.");
    new URL(endpoint);
    return { graph, endpoint };
  };
  // The Status facet is strictly an RDF assertion projection. Effective
  // initial states and curator-derived authority are evaluated separately by
  // the RDF/XState policy runtime; they do not manufacture mui:status triples.
  const statusScope = (patterns: SparqlPattern[], forStatusList = false): SparqlPattern[] => {
    if (!federation) return patterns;
    const remote = canonical(federation.liveEndpoint) === canonical(federation.executionEndpoint)
      ? patterns
      : [{ kind: "service" as const, endpoint: iriTerm(federation.liveEndpoint), patterns }];
    const bindings = forStatusList
      ? [{ variable: serializeTerm(target, iriContext), uri: "", addr: federation.defaultStatusAddr }]
      : state.statusBindings;
    const groups = new Map<string, { variable: SparqlTerm; address: {graph: string; endpoint: string}; uris: string[] }>();
    for (const binding of bindings) {
      const address = parseStatusAddress(binding.addr || federation.defaultStatusAddr);
      const key = JSON.stringify([binding.variable, address.graph, canonical(address.endpoint)]);
      const current = groups.get(key) ?? { variable: variable(binding.variable.slice(1)), address, uris: [] };
      if (!current.uris.includes(binding.uri)) current.uris.push(binding.uri);
      groups.set(key, current);
    }
    const statusPatterns: SparqlPattern[] = [];
    let ordinal = 0;
    for (const { variable: focus, address, uris } of groups.values()) {
      const predicate = iriTerm("gttp://ggg.maestro.ecosys/ns/ui#status");
      const mui = "gttp://ggg.maestro.ecosys/ns/ui#";
      const branches: SparqlPattern[][] = uris.map(uri => [
        {kind:"graph",graph:iriTerm(address.graph),patterns:[{
          kind:"triple",subject:focus,predicate,
          object:uri ? iriTerm(uri === `${mui}New` ? `${mui}Unseen` : uri) : variable(`status${ordinal++}`),
        }]},
      ]);
      const inside = branches.length === 1 ? branches[0] : [{kind:"union" as const,branches}];
      statusPatterns.push(...(canonical(address.endpoint) === canonical(federation.executionEndpoint)
        ? inside : [{kind:"service",endpoint:iriTerm(address.endpoint),patterns:inside} as SparqlPattern]));
    }
    return [...remote, ...statusPatterns];
  };
  const buildStatusSelect = (args: Parameters<typeof buildSelectQuery>[0], statusList = false): string =>
    buildSelectQuery({ ...args, where: statusScope(args.where, statusList), preserveScopeBindings:preserveScopeBindings || state.statusBindings.length>0 }, iriContext, serverProfile);
  const buildStatusAsk = (directives: SparqlDirective[], patterns: SparqlPattern[]): string =>
    buildAskQuery(directives, statusScope(patterns), preserveScopeBindings || state.statusBindings.length>0, iriContext, serverProfile);
  const directives = queryDirectives(root, view === FCT_VIEW_TYPES.DESCRIBE || root.attributes["sponger-on"] === "all", serverProfile);
  if (tensorEvidenceStage) {
    if (view !== FCT_VIEW_TYPES.LIST || graphOnly || countOnly || discoverGraph || federation || state.statusBindings.length)
      throw new Error("Tensor evidence requires an ordinary population without federation.");
    const {branches} = tensorEvidenceStage;
    const maxRows=validateTensorEvidenceLimit(tensorEvidenceStage.maxRows);
    const rootVar = variable(rootId);
    const columns: TensorEvidenceProjection["columns"][number][] = [];
    const bindings = new Map<string,{term:SparqlTerm;column:string;edge?:SparqlPattern}>();
    const register = (items: readonly TensorEvidenceBranch[], parent:SparqlTerm, optionalParent:boolean):void => {
      for(const branch of items){
        const predicate=iri(branch.iri);
        if(!predicate||!branch.id||bindings.has(branch.id))throw new Error("Invalid or duplicate Tensor evidence branch.");
        const column=`tensorV${columns.length+1}`;
        const bound=branch.hardRid?state.relationBindings.get(branch.hardRid):undefined;
        if(branch.hardRid&&(!bound||optionalParent))throw new Error(`Unresolved hard Tensor relationship ${branch.id}.`);
        const related=bound??variable(`tensorEdge${columns.length+1}`);
        const options:SparqlDirective[]=createSparqlBuilder(serverProfile).buildTripleOptions({
          inference: branch.inference ?? "", "same_as": branch.sameAs ?? "",
        }).map(({name,value}) => ({name: name as SparqlDirective["name"], value}));
        const edge:SparqlPattern|undefined=bound?undefined:branch.direction==="forward"
          ? {kind:"triple",subject:parent,predicate,object:related,...(options.length?{options}:{})}
          : {kind:"triple",subject:related,predicate,object:parent,...(options.length?{options}:{})};
        bindings.set(branch.id,{term:related,column,edge});columns.push({branchId:branch.id,column});
        register(branch.children,related,optionalParent||!bound);
      }
    };
    register(branches,rootVar,false);
    const paths=sankeyEvidencePaths(branches);
    const resourceFilter:SparqlPattern={kind:"filter",expression:binary("||",
      {kind:"function",name:"isIRI",args:[termExpr(rootVar)]},{kind:"function",name:"isBlank",args:[termExpr(rootVar)]})};
    const rootProjection:SparqlProjection={expression:termExpr(rootVar),as:variable("tensorRoot")};
    const projectPath=(path:readonly TensorEvidenceBranch[]):SparqlPattern[]=>{
      // Exact candidate constraints bind the full correlated relationship tree.
      // A mixed terminal binding may project additional same-predicate operands.
      let patterns:SparqlPattern[]=[];
      for(let i=path.length-1;i>=0;i--){const edge=bindings.get(path[i].id)!.edge;if(edge)patterns=[edge,...patterns];}
      return patterns;
    };
    const pathQuery=(path:readonly TensorEvidenceBranch[]):SparqlSelectQuery=>({kind:"select",directives:[],distinct:true,
      projections:[rootProjection,...path.map(branch=>{const binding=bindings.get(branch.id)!;return {expression:termExpr(binding.term),as:variable(binding.column)};})],
      where:scopeWith([resourceFilter,...projectPath(path)])});
    // Factor the Sankey relationship tree into independent maximal paths.
    // Each SELECT sees ALL obligatory FCT constraints, but projects only its
    // own ancestry. UNION never multiplies independent sibling values.
    // All paths share ONE upstream result scope, including blank-node labels.
    // DISTINCT across paths removes equal prefixes. Bound the shared evidence
    // relation once; both the count witness and returned bindings see the same
    // first N+1 rows. The extra row proves that the Sheet budget was exceeded.
    const allProjections:SparqlProjection[]=[{expression:termExpr(variable("tensorRoot"))},...columns.map(c=>({expression:termExpr(variable(c.column))}))];
    const completeEvidence:SparqlSelectQuery=paths.length===1?pathQuery(paths[0]):{kind:"select",directives:[],distinct:true,
      projections:allProjections,where:[{kind:"union",branches:paths.map(path=>[{kind:"subquery",query:pathQuery(path)}])}]};
    const boundedEvidence:SparqlSelectQuery={...completeEvidence,limit:maxRows+1};
    // The count is capped too: N+1 means "over budget", not an exact total.
    const count:SparqlSelectQuery={kind:"select",directives:[],projections:[{
      expression:{kind:"aggregate",name:"COUNT",distinct:false,expression:termExpr({kind:"raw-term",value:"*"})},as:variable("tensorCount")
    }],where:[{kind:"subquery",query:boundedEvidence}]};
    const outer:SparqlSelectQuery={kind:"select",directives,projections:[{expression:termExpr(variable("tensorCount"))},
      {expression:termExpr(variable("tensorRoot"))},...columns.map(c=>({expression:termExpr(variable(c.column))}))],where:[
      {kind:"subquery",query:count}, {kind:"optional",patterns:[{kind:"subquery",query:boundedEvidence}]}
    ]};
    return {query:new SparqlQueryDocument(outer, iriContext, serverProfile).toString(),view,limit:0,offset:0,timeoutMs,target:serializeTerm(rootVar, iriContext),graphOnly:false,countOnly:false,
      statusBindings:[],tensorEvidence:{columns,paths:paths.map(path=>path.map(b=>b.id)),rootColumn:"tensorRoot",countColumn:"tensorCount",maxRows}};
  }
  const countProjection = (term: SparqlTerm): SparqlProjection => ({ expression: { kind: "aggregate", name: "COUNT", distinct: true, expression: termExpr(term) }, as: outputVariable("n") });
  const buildIndexedTextWhere = (): SparqlPattern[] => {
      // The view-level alphabet index constrains label values, not URI initials.
      // Every label property selected beside the root search input is eligible.
      // Comma-separated alphabet terms: A,B,!C means A OR B OR NOT EXISTS(C).
      // A single letter retains the legacy semantics of the Browse alphabet.
      const rawIndex = (viewNode?.attributes.index ?? "").trim();
      const selections = rawIndex ? [...new Set(rawIndex.split(",").map((value) => value.trim()).filter(Boolean))] : [];
      if (selections.length > 26 || selections.some((value) => !/^!?[A-Z]$/.test(value)))
        throw new Error("Alphabet index values must be letters A–Z, optionally preceded by !, separated by commas.");
      let indexedWhere: SparqlPattern[] = [...scopedWhere];
      if (selections.length) {
        const predicates = indexLabelPredicates(viewNode);
        const name = variable("maestroIndexLabel");
        const predicate = variable("maestroIndexPredicate");
        const beginsWith = (value: SparqlTerm, letter: string): SparqlExpression => ({
          kind: "function", name: "STRSTARTS", args: [
            { kind: "function", name: "UCASE", args: [{ kind: "function", name: "STR", args: [termExpr(value)] }] },
            termExpr(literalTerm(letter)),
          ],
        });
        const existsLabel = (letter: string): SparqlPattern[] => [
          { kind: "triple", subject: target, predicate, object: name },
          { kind: "filter", expression: { kind: "in", value: termExpr(predicate), options: predicates.map(iriTerm) } },
          { kind: "filter", expression: beginsWith(name, letter) },
          
        ];
        const branches: SparqlPattern[][] = [];
        for (const selected of selections) {
          const excluded = selected.startsWith("!");
          const letter = excluded ? selected.slice(1) : selected;
          if (viewParent?.name !== "property") {
            branches.push(excluded
              ? [{ kind: "not-exists", patterns: existsLabel(letter) }]
              : existsLabel(letter));
          } else if (excluded) {
            // Literal focus values need no label relation. URI values are
            // excluded only when one of their configured label predicates matches.
            branches.push([{ kind: "filter", expression: binary("&&",
              { kind: "function", name: "isLiteral", args: [termExpr(target)] },
              binary("=", beginsWith(target, letter), termExpr({ kind: "raw-term", value: "false" })),
            ) }]);
            branches.push([
              { kind: "filter", expression: { kind: "function", name: "isIRI", args: [termExpr(target)] } },
              { kind: "not-exists", patterns: existsLabel(letter) },
            ]);
          } else {
            branches.push([
              { kind: "filter", expression: binary("&&", { kind: "function", name: "isLiteral", args: [termExpr(target)] }, beginsWith(target, letter)) },
            ]);
            branches.push([
              { kind: "filter", expression: { kind: "function", name: "isIRI", args: [termExpr(target)] } },
              ...existsLabel(letter),
            ]);
          }
        }
        const alphabetPatterns: SparqlPattern[] = branches.length === 1 ? branches[0] : [{ kind: "union", branches }];
        indexedWhere = graphTerm
          ? [{ kind: "graph", graph: graphTerm, patterns: [...where, ...alphabetPatterns] }]
          : [...where, ...alphabetPatterns];
      }
    return indexedWhere;
  };
  let synsetPlan: ReturnType<typeof compilePredicateSynset> | undefined;
  let query: string;
  let datatypeEvidenceQuery: string | undefined;
  let datatypeEvidenceViewId: string | undefined;
  let datatypeEvidenceNodeId: string | undefined;
  let datatypeEvidencePredicate: string | undefined;
  let datatypeLiteralProbeQuery: string | undefined;
  // A Personal facet's values are enumerated through a view on a relationship.
  // The datatype aggregate examines the ENTIRE scoped value population before
  // the ordinary LIST/LIST_COUNT output window, without copying LIMIT/OFFSET.
  if (!countOnly && !graphOnly && (view === FCT_VIEW_TYPES.LIST_COUNT || view === FCT_VIEW_TYPES.LIST) &&
      (viewParent?.name === "property" || viewParent?.name === "property-of")) {
    const isLiteralValue: SparqlExpression = { kind: "function", name: "isLiteral", args: [termExpr(target)] };
    const termKind: SparqlExpression = { kind: "function", name: "IF", args: [
      isLiteralValue, termExpr(literalTerm("literal")), termExpr(literalTerm("iri")),
    ] };
    const iriTermMarker = iriTerm("urn:maestro:rdf-term-kind:iri");
    // Every aggregate is over the complete, unpaginated occurrence population.
    const evidenceTarget = serializeTerm(target, iriContext);
    const sumEvidence = (expression: string, name: string): SparqlProjection => ({
      expression: { kind: "aggregate", name: "SUM", distinct: false,
        expression: termExpr({ kind: "raw-term", value: "IF(" + expression + ", 1, 0)" }) },
      as: outputVariable(name),
    });
    const nativeFiniteExpression = "isNumeric(" + evidenceTarget + ") && bif:isfinitenumeric(" + evidenceTarget + ") = 1";
    const lexicalExpression = numericLexicalEligible(evidenceTarget) + " && bif:isfinitenumeric(" +
      safeLexicalNumericCast(evidenceTarget) + ") = 1";
    const imageExpression =
      "REGEX(REPLACE(STR(" + evidenceTarget + "), \"[?#].*$\", \"\"), \"[.](apng|avif|bmp|gif|jpe?g|png|svg|tiff?|webp)$\", \"i\") || " +
      "REGEX(STR(" + evidenceTarget + "), \"^data:image/[a-z0-9.+-]+(;[^,]*)?,\", \"i\") || " +
      "(isLiteral(" + evidenceTarget + ") && REGEX(STR(DATATYPE(" + evidenceTarget + ")), \"^image/\", \"i\"))";
    // Virtuoso may omit the datatype for language-tagged literals in its
    // datatype aggregate. Normalize those terms explicitly from LANG() so
    // language-tagged values are recorded as rdf:langString evidence.
    const literalDatatype: SparqlExpression = { kind: "function", name: "IF", args: [
      binary("!=", { kind: "function", name: "LANG", args: [termExpr(target)] }, termExpr(literalTerm(""))),
      termExpr(iriTerm("http://www.w3.org/1999/02/22-rdf-syntax-ns#langString")),
      { kind: "function", name: "DATATYPE", args: [termExpr(target)] },
    ] };
    const inferred: SparqlExpression = { kind: "function", name: "IF", args: [
      isLiteralValue, literalDatatype, termExpr(iriTermMarker),
    ] };
    const original: SparqlExpression = { kind: "function", name: "IF", args: [
      isLiteralValue, literalDatatype, termExpr(iriTermMarker),
    ] };
    const ownRangeValueIds = new Set(viewParent.children
      .filter(child => child.name === "value" && (child.attributes.rangeStart !== undefined || child.attributes.rangeEnd !== undefined))
      .map(child => child.attributes.id ?? "")
      .filter(Boolean));
    const evidenceScope = [...withoutNodeRangeFilters(where, ownRangeValueIds),
      ...viewValueFilter(viewNode?.attributes, target, iriContext)];
    const scopedValues = graphTerm ? [{ kind: "graph", graph: graphTerm, patterns: evidenceScope } satisfies SparqlPattern]
      : evidenceScope;
    datatypeLiteralProbeQuery = buildStatusAsk(directives, [...scopedValues,
      { kind: "filter", expression: { kind: "function", name: "isLiteral", args: [termExpr(target)] } },
    ]);
    const predicateTerm = iri(viewParent.attributes.iri ?? "", iriContext);
    if (!predicateTerm) throw new Error("Facet datatype evidence requires an absolute predicate IRI.");
    datatypeEvidenceViewId = viewNode?.attributes.id;
    datatypeEvidenceNodeId = viewParent?.attributes.id;
    datatypeEvidencePredicate = predicateTerm.kind === "iri" ? predicateTerm.value : undefined;
    datatypeEvidenceQuery = buildStatusSelect({ directives,
      projections: [
        { expression: termExpr(predicateTerm), as: outputVariable("predicate") },
        { expression: inferred, as: outputVariable("datatype") },
        { expression: original, as: outputVariable("originalDatatype") },
        { expression: termKind, as: outputVariable("termKind") },
        { expression: { kind: "aggregate", name: "COUNT", distinct: false, expression: termExpr({ kind: "raw-term", value: "*" }) }, as: outputVariable("ct") },
        sumEvidence(nativeFiniteExpression, "nativeFiniteCount"),
        sumEvidence(lexicalExpression, "numericLexicalCount"),
        sumEvidence(imageExpression, "imageCount"),

      ], where: graphTerm ? [{kind:"graph",graph:graphTerm,patterns:evidenceScope}] : evidenceScope,
      groupBy: [termExpr(predicateTerm), inferred, original, termKind] });
  }
  let graphDiscoveryHasSourcePattern: boolean | undefined;
  if (discoverGraph) {
    // Rank the *actual focus results* of the live view, then project the named
    // graph that supplies each result. Never rank graph IRIs or preselect an
    // unscoped focus resource whose matching triples are elsewhere.
    const discoveryWhere = view === FCT_VIEW_TYPES.TEXT ? buildIndexedTextWhere() : [...where];
    if (view === FCT_VIEW_TYPES.PROPERTIES) {
      discoveryWhere.push({ kind: "triple", subject: target, predicate: privateVariable("facet_predicate", "p"), object: privateVariable("facet_object", "o") });
      discoveryWhere.push({ kind: "filter", expression: binary("!=", termExpr(privateVariable("facet_predicate", "p")), termExpr(iriTerm(RDF_TYPE))) });
    } else if (view === FCT_VIEW_TYPES.PROPERTIES_IN) {
      discoveryWhere.push({ kind: "triple", subject: privateVariable("related", "related"), predicate: privateVariable("facet_predicate", "p"), object: target });
    } else if (view === FCT_VIEW_TYPES.CLASSES) {
      discoveryWhere.push({ kind: "triple", subject: target, predicate: iriTerm(RDF_TYPE), object: privateVariable("facet_class", "c") });
    }
    // Empty root queries (and FILTER-only scopes) have no data-bearing pattern
    // from which to select a matching named graph. GRAPH ?g {} may enumerate
    // the server's entire graph catalog and time out while the server is green.
    // The route skips this probe and lets the live default-dataset query run.
    const hasSourcePattern = (patterns: SparqlPattern[]): boolean => patterns.some(pattern => {
      if (pattern.kind === "triple" || pattern.kind === "path" || pattern.kind === "full-text") return true;
      if (pattern.kind === "union") return pattern.branches.some(hasSourcePattern);
      if (pattern.kind === "subquery") return hasSourcePattern(pattern.query.where);
      if (pattern.kind === "group" || pattern.kind === "graph" || pattern.kind === "service" ||
          pattern.kind === "optional" || pattern.kind === "quad-map") return hasSourcePattern(pattern.patterns);
      return false; // FILTER, BIND and NOT EXISTS alone cannot select a named graph.
    });
    graphDiscoveryHasSourcePattern = hasSourcePattern(discoveryWhere);
    // Rank graph discovery only when the selected Sheet profile positively
    // verifies IRI_RANK. Otherwise MAX(STR(...)) is portable SPARQL 1.1.
    if (discoverGraph === "first") {
      query = buildStatusSelect({
        directives,
        projections: [{ expression: termExpr(privateVariable("graph", "g")), as: outputVariable("c1") }],
        where: [{ kind: "graph", graph: privateVariable("graph", "g"), patterns: discoveryWhere }],
        limit: 1,
        offset: 0,
      });
    } else {
    query = buildStatusSelect({
      directives,
      projections: [
        { expression: termExpr(privateVariable("graph", "g")), as: outputVariable("c1") },
        { expression: { kind: "aggregate", name: "MAX", distinct: false,
            expression: termExpr({kind:"raw-term",value:createSparqlBuilder(serverProfile).buildOrderByClause([{expression:target.kind==="variable"?`?${target.name}`:"?rank",direction:"DESC",resourceRank:true}])[0]?.expression??"STR(?rank)"}) },
          as: variable("bestRank") },
      ],
      where: [{ kind: "graph", graph: privateVariable("graph", "g"), patterns: discoveryWhere }],
      groupBy: [termExpr(privateVariable("graph", "g"))],
      orderBy: createSparqlBuilder(serverProfile).buildOrderByClause([
        {expression:"?bestRank",direction:"DESC"},
        {expression:"?g",direction:"ASC"},
      ]).map(order=>({expression:termExpr({kind:"raw-term",value:order.expression}),direction:order.direction})),
      limit: 1,
      offset: 0,
    });
    }
  } else if (view === FCT_VIEW_TYPES.VALIDATE && !graphOnly && !countOnly) {
    // A standards-oriented SHACL *target-discovery* view, not SHACL validation.
    // The four W3C SHACL Core targets are joined against the exact selected
    // FCT focus, properties, and (inferred) classes. Missing properties must
    // NOT suppress the node's property shapes (e.g. sh:minCount).
    // This is built entirely in the compiler AST; generated SPARQL is opaque.
    const SH = "http://www.w3.org/ns/shacl#";
    const facetFocus = state.focusParent?.direction === "reverse"
      ? target
      : state.focusParent?.term ?? target;
    const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
    const shapeGraph = federation?.validateShapesGraph ?? "urn:maestro:validate:context-required";
    if (!iri(shapeGraph)) throw new Error("The SHACL graph for validate must be an IRI.");
    const graphShape = iriTerm(shapeGraph);
    const shape = variable("maestroShape");
    const cls = variable("maestroTargetClass");
    const observed = variable("maestroObservedClass");
    const predicate = variable("maestroPredicate");
    const value = variable("maestroValue");
    const subject = variable("maestroSubject");
    const propShape = variable("maestroPropertyShape");
    const rawPath = variable("maestroRawPath");
    const path = variable("maestroResolvedPath");
    const direction = variable("maestroDirection");
    const alternative = variable("maestroAlternativePath");
    const rdfSubject = (p: SparqlPattern[]): SparqlPattern[] => graphTerm
      ? [{ kind: "graph", graph: graphTerm, patterns: [...where, ...p] }]
      : [...where, ...p];
    // Scope stays on the live graph server. Every branch is compiled from
    // original FCT constraints and contributes bindings to the local SHACL
    // GRAPH join on the authenticated personal graph server.
    const data = (patterns: SparqlPattern[]): SparqlPattern[] =>
      statusScope(rdfSubject(patterns));
    const targetPattern = (predicateIri: string, object: SparqlTerm): SparqlPattern => ({
      kind: "graph", graph: graphShape, patterns: [
        { kind: "triple", subject: shape, predicate: iriTerm(`${SH}${predicateIri}`), object },
      ],
    });
    const branchList: SparqlPattern[][] = [
      [...data([]), targetPattern("targetNode", facetFocus)],
      // The W3C RDFS universal class applies even when the source endpoint
      // does not expose a materialized rdf:type rdfs:Resource assertion.
      // This is essential for generic StateMachineProvider policies and
      // is independent of whether Virtuoso has a configured inference set.
      [...data([]), targetPattern("targetClass", iriTerm("http://www.w3.org/2000/01/rdf-schema#Resource"))],
      [...data([
        { kind: "triple", subject: facetFocus, predicate: iriTerm(RDF_TYPE), object: observed },
        { kind: "path", subject: observed, predicate: iriTerm(RDFS_SUBCLASS_OF), modifier: "*", object: cls },
      ]), targetPattern("targetClass", cls)],
      [...data([{ kind: "triple", subject: facetFocus, predicate, object: value }]),
        targetPattern("targetSubjectsOf", predicate)],
      [...data([{ kind: "triple", subject, predicate, object: facetFocus }]),
        targetPattern("targetObjectsOf", predicate)],
    ];
    // SHACL property paths are RDF terms, not necessarily predicate IRIs.
    // Expand simple, inverse and alternative paths for the Personal facet UI,
    // retaining the node shape even when no path can be represented as a
    // single FCT property or property-of filter.
    const pathChoices: SparqlPattern = { kind: "union", branches: [
      [
        { kind: "filter", expression: { kind: "function", name: "isIRI", args: [termExpr(rawPath)] } },
        { kind: "bind", expression: termExpr(rawPath), as: path },
        { kind: "bind", expression: termExpr(literalTerm("forward")), as: direction },
      ],
      [
        { kind: "triple", subject: rawPath, predicate: iriTerm(`${SH}inversePath`), object: path },
        { kind: "filter", expression: { kind: "function", name: "isIRI", args: [termExpr(path)] } },
        { kind: "bind", expression: termExpr(literalTerm("reverse")), as: direction },
      ],
      [
        { kind: "triple", subject: rawPath, predicate: iriTerm(`${SH}alternativePath`), object: alternative },
        { kind: "path", subject: alternative, predicate: iriTerm(`${RDF}rest`), modifier: "*", object: variable("maestroListNode") },
        { kind: "triple", subject: variable("maestroListNode"), predicate: iriTerm(`${RDF}first`), object: path },
        { kind: "filter", expression: { kind: "function", name: "isIRI", args: [termExpr(path)] } },
        { kind: "bind", expression: termExpr(literalTerm("forward")), as: direction },
      ],
    ] };
    query = buildSelectQuery({
      directives, distinct: true,
      projections: [
        { expression: termExpr(shape), as: outputVariable("c1") },
        { expression: termExpr(propShape), as: outputVariable("c2") },
        { expression: termExpr(path), as: outputVariable("c3") },
        { expression: termExpr(direction), as: outputVariable("c4") },
        { expression: termExpr(facetFocus), as: outputVariable("c5") },
      ],
      where: [
        { kind: "union", branches: branchList },
        { kind: "optional", patterns: [{ kind: "graph", graph: graphShape, patterns: [
          { kind: "triple", subject: shape, predicate: iriTerm(`${SH}property`), object: propShape },
          { kind: "triple", subject: propShape, predicate: iriTerm(`${SH}path`), object: rawPath },
          { kind: "optional", patterns: [pathChoices] },
        ] }] },
      ],
      limit: Math.min(limit, 1000), offset,
    }, iriContext, serverProfile);
  } else if (view === FCT_VIEW_TYPES.VALIDATE_DATA && !graphOnly && !countOnly) {
    // Typed RDF evidence for SHACL Core. Keep the exact compiled FCT scope and
    // select the actual focus resource for the facet direction. The evidence
    // query is deliberately unpaginated and bounded; callers must reject a
    // result which reaches the cap rather than treating it as complete.
    if (offset !== 0) throw new Error("SHACL facet evidence does not support offsets.");
    const facetFocus = state.focusParent?.direction === "reverse"
      ? target
      : state.focusParent?.term ?? target;
    const focus = outputVariable("c1");
    const subject = outputVariable("c2");
    const predicate = outputVariable("c3");
    const object = outputVariable("c4");
    const dataSubject = privateVariable("shacl_data_subject", "s");
    const dataPredicate = privateVariable("shacl_data_predicate", "p");
    const dataObject = privateVariable("shacl_data_object", "o");
    const neighborPredicate = privateVariable("shacl_neighbor_predicate", "np");
    const neighborNode = privateVariable("shacl_neighbor_node", "n");
    const neighborType = privateVariable("shacl_neighbor_type", "nt");
    const rdfType = iriTerm("http://www.w3.org/1999/02/22-rdf-syntax-ns#type");
    const outgoing: SparqlPattern[] = [
      { kind: "bind", expression: termExpr(facetFocus), as: dataSubject },
      { kind: "triple", subject: dataSubject, predicate: dataPredicate, object: dataObject },
    ];
    const incoming: SparqlPattern[] = [
      { kind: "triple", subject: dataSubject, predicate: dataPredicate, object: facetFocus },
      { kind: "bind", expression: termExpr(facetFocus), as: dataObject },
    ];
    const neighborTypes: SparqlPattern[] = [
      {
        kind: "union",
        branches: [
          [{ kind: "triple", subject: facetFocus, predicate: neighborPredicate, object: neighborNode }],
          [{ kind: "triple", subject: neighborNode, predicate: neighborPredicate, object: facetFocus }],
        ],
      },
      { kind: "triple", subject: neighborNode, predicate: rdfType, object: neighborType },
      { kind: "bind", expression: termExpr(neighborNode), as: dataSubject },
      { kind: "bind", expression: termExpr(rdfType), as: dataPredicate },
      { kind: "bind", expression: termExpr(neighborType), as: dataObject },
    ];
    const evidencePatterns: SparqlPattern[] = [{
      kind: "optional",
      patterns: [{ kind: "union", branches: [outgoing, incoming, neighborTypes] }],
    }];
    query = buildStatusSelect({
      directives, distinct: true,
      projections: [
        { expression: termExpr(facetFocus), as: focus },
        { expression: termExpr(dataSubject), as: subject },
        { expression: termExpr(dataPredicate), as: predicate },
        { expression: termExpr(dataObject), as: object },
      ],
      where: graphTerm
        ? [
            { kind: "graph", graph: graphTerm, patterns: [...where] },
            { kind: "graph", graph: graphTerm, patterns: evidencePatterns },
          ]
        : [...where, ...evidencePatterns],
      limit: 10001, offset: 0,
    });
  } else if (view === FCT_VIEW_TYPES.ASK && !graphOnly && !countOnly) {
    // The ASK query uses the cloned FCT scope unchanged. Clients can add
    // a label relationship as an ordinary <property> condition in that clone.
    query = buildStatusAsk(directives, scopedWhere);
  } else if (graphOnly && viewNode?.attributes.record === "yes") {
    // Record graph marshalling is an ordinary FCT Graphs projection. The
    // original FCT selection binds ?c1 before resolving the physical graphs
    // containing incoming and outgoing Record triples. A blank-node label is
    // never carried across requests. The inner candidate ceiling is separate
    // from the number of distinct graph results.
    const candidatesRaw = Number(viewNode.attributes.candidates ?? 100);
    if (!Number.isSafeInteger(candidatesRaw) || candidatesRaw < 1 || candidatesRaw > 10000 || offset > 1000000 || limit > 500)
      throw new Error("Record graph projection requires candidates=1–10000, offset=0–1000000 and limit<=500.");
    const focus = variable("recordFocus");
    const graphName = variable("recordGraph");
    const candidateOffset = Number(viewNode.attributes.candidateOffset ?? 0);
    if (!Number.isSafeInteger(candidateOffset) || candidateOffset < 0 || candidateOffset > 1000000)
      throw new Error("Record graph projection candidateOffset must be 0–1000000.");
    // The URI Record marshaller supplies a bare root URI value. Binding that
    // IRI directly is both cheaper and more exact than first enumerating its
    // outgoing/incoming triples and then doing that work again in GRAPH ?g.
    const rootValue = root.children.find(node => node.name === "value" && node.attributes.datatype === "uri");
    const directUri = viewParent === root && root.children.every(node => node.name === "view" || node === rootValue)
      && rootValue ? iri(rootValue.text.trim(), iriContext) : null;
    const focusQuery: SparqlSelectQuery = {
      kind: "select", directives: [], distinct: true,
      projections: [{ expression: termExpr(directUri ?? target), as: focus }],
      where: directUri ? [] : [...scopedWhere, ...(viewNode.attributes.bnode === "yes"
        ? [{ kind: "filter" as const, expression: { kind: "function" as const, name: "isBlank", args: [termExpr(target)] } }]
        : [])],
      limit: candidatesRaw, offset: candidateOffset,
    };
    // Never global-scan RDF graph names when the *compiled focus query*
    // contains an explicit GRAPH binding. It is an execution constraint,
    // not a guess from the selected appbar graph or the previous Record.
    const directMembership = directUri && candidateOffset === 0 && !graphTerm ? directUri : null;
    const membershipFocus = directMembership ?? focus;
    const membership: SparqlPattern[] = graphTerm
      ? [{ kind: "bind", expression: termExpr(graphTerm), as: graphName }]
      : [{ kind: "graph", graph: graphName, patterns: [{
          kind: "union", branches: [
            [{ kind: "triple", subject: membershipFocus, predicate: variable("recordPredicate"), object: variable("recordObject") }],
            [{ kind: "triple", subject: variable("recordSubject"), predicate: variable("recordPredicate"), object: membershipFocus }],
          ],
        }] }];
    query = buildStatusSelect({
      directives, distinct: true,
      projections: [{ expression: termExpr(graphName), as: outputVariable("c1") }],
      where: directMembership ? membership : [{ kind: "subquery", query: focusQuery }, ...membership],
      limit, offset,
    });
  } else if (graphOnly) {
    // Graphs projects the live focus population into named-graph membership.
    // Display-language eligibility belongs to value projections, not graph
    // membership; applying it here can change the population and invoke
    // endpoint-specific label handling. Keep the same unfiltered population
    // used by automatic graph discovery.
    const resultPatterns = buildIndexedTextWhere();
    const graphWhere: SparqlPattern[] = [{
      kind: "graph", graph: privateVariable("graph", "g"), patterns: resultPatterns,
    }];
    if (graphTerm) graphWhere.push({ kind: "filter", expression: binary("=", termExpr(privateVariable("graph", "g")), termExpr(graphTerm)) });
    if (countOnly) {
      query = buildStatusSelect({ directives, projections: [countProjection(privateVariable("graph", "g"))], where: graphWhere });
    } else {
      // Graphs is discovery, not ranking: one URI per matching named graph.
      // Distinct is bounded by the Sheet's Graphs LIMIT; no blocking aggregate.
      // IRI_RANK is reserved for discoverGraph (the auto-fill LIMIT 1 branch).
      query = buildStatusSelect({
        directives,
        distinct: true,
        projections: [{ expression: termExpr(privateVariable("graph", "g")), as: outputVariable("c1") }],
        where: graphWhere,
        limit,
        offset,
      });
    }

	} else if (countOnly) {
    let counted: SparqlTerm;
    let countWhere = view === FCT_VIEW_TYPES.COUNT_DISTINCT && viewNode?.attributes.index
      ? buildIndexedTextWhere() : scopedWhere;
    if (view === FCT_VIEW_TYPES.PROPERTIES) {
      counted = privateVariable("facet_predicate", "p");
      countWhere = scopeWith([{ kind: "triple", subject: target, predicate: privateVariable("facet_predicate", "p"), object: privateVariable("facet_object", "o") },
        { kind: "filter", expression: binary("!=", termExpr(privateVariable("facet_predicate", "p")), termExpr(iriTerm(RDF_TYPE))) },
        ...viewValueFilter(viewNode?.attributes, privateVariable("facet_object", "o"), iriContext)]);
    } else if (view === FCT_VIEW_TYPES.CLASSES) {
      counted = privateVariable("facet_class", "c");
      countWhere = scopeWith([{ kind: "triple", subject: target, predicate: iriTerm(RDF_TYPE), object: privateVariable("facet_class", "c") }]);
    } else if (view === FCT_VIEW_TYPES.PROPERTIES_IN) {
      counted = privateVariable("facet_predicate", "p");
      countWhere = scopeWith([{ kind: "triple", subject: privateVariable("related", "related"), predicate: privateVariable("facet_predicate", "p"), object: target },
        ...viewValueFilter(viewNode?.attributes, privateVariable("related", "related"), iriContext)]);
    } else {
      counted = target;
      countWhere = view === FCT_VIEW_TYPES.COUNT_DISTINCT && viewNode?.attributes.index
        ? buildIndexedTextWhere()
        : graphTerm
          ? [{ kind: "graph", graph: graphTerm, patterns: [...where, ] }]
          : [...where, ];
    }
    query = buildStatusSelect({ directives, projections: [countProjection(counted)], where: countWhere });
  } else if (synset) {
    const parent = synsetDetached ? target : state.focusParent?.term;
    if (!parent || !viewParent || !synsetAlgorithm) throw new Error("Cannot resolve the synset carrier's parent population.");
    const carrier = viewParent.attributes.iri;
    const forward = viewParent.name === "property";
    if (state.statusBindings.length && federation && canonical(federation.liveEndpoint)!==canonical(federation.executionEndpoint))
      throw new Error("Property synset requires mining on the selected graph server; cross-server Status constraints are not supported.");
    synsetPlan = compilePredicateSynset({algorithm:synsetAlgorithm,carrier,forward,parent,resultColumn:outputVariable("c1"),directives,
      scope: patterns=>statusScope(scopeWith(patterns)), maxCandidates:maxPredicateCandidates!, attributes:viewNode!.attributes,iriContext,serverProfile});
    if ("pairCandidate" in synsetPlan && synsetPlan.pairCandidate && (offset !== 0 || limit < 1)) throw new Error("Pairwise predicate comparison requires offset zero and positive limit.");
    query = synsetPlan.query;
  } else if (predicateAnalysisView) {
    // Keep the original incidence projection for structural ranking and AHC.
    // FUR needs the full focus population and exact value-count frequencies.
    const stage = predicateAnalysisStage ?? {kind: rankingAlgorithm === "fur" ? "value-counts" as const : "incidence" as const, offset: 0, limit: 500};
    const property = variable("maestroPredicate");
    const object = variable("maestroPropertyObject");
    const facetWhere = scopeWith([
      {kind:"triple",subject:target,predicate:property,object},
      {kind:"filter",expression:binary("!=",termExpr(property),termExpr(iriTerm(RDF_TYPE)))},
      ...viewValueFilter(viewNode?.attributes,object,iriContext),
    ]);
    if (stage.kind === "population") {
      query = buildStatusSelect({ directives, projections: [countProjection(target)], where: scopedWhere });
    } else {
      const { offset: incidenceOffset, limit: incidenceLimit } = stage;
      if (!Number.isSafeInteger(incidenceOffset) || incidenceOffset < 0 ||
          !Number.isSafeInteger(incidenceLimit) || incidenceLimit < 1 || incidenceLimit > 1000 ||
          !Number.isSafeInteger(incidenceOffset + incidenceLimit))
        throw new Error("Invalid predicate incidence page bounds.");
      if (stage.kind === "coverage") {
        query = buildStatusSelect({ directives,
          projections: [{expression:termExpr(property)}, countProjection(target)],
          where: facetWhere, groupBy:[termExpr(property)],
          orderBy:[{expression:termExpr(property),direction:"ASC"}],
          limit:incidenceLimit, offset:incidenceOffset,
        });
      } else if (stage.kind === "value-counts") {
        // Inner grouping preserves RDF value identity at the endpoint. The outer
        // histogram returns only (predicate, facet count, number of values).
        // No lexical values or response-local blank-node labels cross pages.
        const n = outputVariable("n");
        const groupedValues: SparqlSelectQuery = {kind:"select",directives:[],
          projections:[{expression:termExpr(property)},countProjection(target)],
          where:statusScope(facetWhere),groupBy:[termExpr(property),termExpr(object)]};
        query = buildSelectQuery({directives,
          projections:[{expression:termExpr(property)}, {expression:termExpr(n)},
            {expression:{kind:"aggregate",name:"COUNT",distinct:false,expression:termExpr({kind:"raw-term",value:"*"})},as:outputVariable("frequency")}],
          where:[{kind:"subquery",query:groupedValues}],groupBy:[termExpr(property),termExpr(n)],
          orderBy:[{expression:termExpr(property),direction:"ASC"},{expression:termExpr(n),direction:"ASC"}],
          limit:incidenceLimit,offset:incidenceOffset,
        }, iriContext, serverProfile);
      } else {
        query = buildStatusSelect({ directives, distinct: true,
          projections: [{expression:termExpr(target)}, {expression:termExpr(property)}],
          where:facetWhere,
          orderBy:[{expression:termExpr(target),direction:"ASC"},{expression:termExpr(property),direction:"ASC"}],
          limit:incidenceLimit, offset:incidenceOffset,
        });
      }
    }
  } else if (view === FCT_VIEW_TYPES.PROPERTIES || view === FCT_VIEW_TYPES.CLASSES || view === FCT_VIEW_TYPES.PROPERTIES_IN) {
    const facet = view === FCT_VIEW_TYPES.CLASSES ? privateVariable("facet_class", "c") : privateVariable("facet_predicate", "p");
    const sampleClasses = view === FCT_VIEW_TYPES.CLASSES && ["yes", "true", "1"].includes((viewNode?.attributes.sample ?? "").trim().toLowerCase());
    const subject = view === FCT_VIEW_TYPES.PROPERTIES_IN ? privateVariable("related", "related") : target;
    const predicate = view === FCT_VIEW_TYPES.CLASSES ? iriTerm(RDF_TYPE) : view === FCT_VIEW_TYPES.PROPERTIES_IN ? facet : facet;
    const object = view === FCT_VIEW_TYPES.PROPERTIES_IN ? target : view === FCT_VIEW_TYPES.CLASSES ? facet : privateVariable("facet_object", "o");
    // <view type="classes" tree="yes">: list every class of the result set AND all of its superclasses up
    // to the root (rdf:type/rdfs:subClassOf*), one row per (class, immediate parent). A class with several
    // parents therefore appears once per parent; a root has no parent column value. The count is still the
    // number of distinct result resources that are instances of the class (directly or via a subclass).
    const classTree = view === FCT_VIEW_TYPES.CLASSES && (classTreeOverride ??
      ["yes", "true", "1", "on"].includes((viewNode?.attributes.tree ?? "").trim().toLowerCase()));
    const parent = privateVariable("class_parent", "parent");
    const treePath: SparqlTerm = { kind: "raw-term", value: `<${RDF_TYPE}>/<${RDFS_SUBCLASS_OF}>*` };
    if(populationFirstFacetBenchmark && (view===FCT_VIEW_TYPES.CLASSES || graphOnly || countOnly || federation || state.statusBindings.length || state.grouping.length || target.kind!=="variable"))
      throw new Error("Population-first benchmark requires ordinary Properties/Roles with a variable focus and no federation, status or grouping.");
    const scopeFacetPatterns=(patterns:SparqlPattern[]):SparqlPattern[]=>populationFirstFacetBenchmark
      ? [{kind:"subquery",query:{kind:"select",directives:[],distinct:true,projections:[{expression:termExpr(target)}],where:scopedWhere}},
         ...(graphTerm?[{kind:"graph" as const,graph:graphTerm,patterns}]:patterns)]
      : scopeWith(patterns);
    const facetWhere: SparqlPattern[] = classTree
      ? [
          ...scopeWith([
            { kind: "triple", subject, predicate: treePath, object },
            { kind: "filter", expression: { kind: "function", name: "isIRI", args: [termExpr(facet)] } },
          ]),
          { kind: "optional", patterns: [
            { kind: "triple", subject: facet, predicate: iriTerm(RDFS_SUBCLASS_OF), object: parent },
            { kind: "filter", expression: { kind: "function", name: "isIRI", args: [termExpr(parent)] } },
            { kind: "filter", expression: binary("!=", termExpr(parent), termExpr(facet)) },
          ] },
        ]
      : [
          ...scopeFacetPatterns([
            { kind: "triple", subject, predicate, object } satisfies SparqlPattern,
            // rdf:type belongs to Categories. It is not an available forward property.
            ...(view === FCT_VIEW_TYPES.PROPERTIES ? [
              { kind: "filter", expression: binary("!=", termExpr(facet), termExpr(iriTerm(RDF_TYPE))) } satisfies SparqlPattern,
              ...viewValueFilter(viewNode?.attributes, privateVariable("facet_object", "o"), iriContext),
            ] : []),
            ...(view === FCT_VIEW_TYPES.PROPERTIES_IN ? viewValueFilter(viewNode?.attributes, privateVariable("related", "related"), iriContext) : []),
          ]),
        ];
    const projections: SparqlProjection[] = [
      { expression: termExpr(facet), as: outputVariable("c1") },
      countProjection(view === FCT_VIEW_TYPES.PROPERTIES_IN ? privateVariable("related", "related") : target),
    ];
    if (classTree) {
      projections.push({ expression: termExpr(parent) });
    } else if (view === FCT_VIEW_TYPES.PROPERTIES) {
      projections.push({
        expression: { kind: "aggregate", name: "SAMPLE", distinct: false, expression: termExpr(privateVariable("facet_object", "o")) },
        as: outputVariable("sampleVal"),
      });
    } else if (view === FCT_VIEW_TYPES.PROPERTIES_IN) {
      projections.push({
        expression: { kind: "aggregate", name: "SAMPLE", distinct: false, expression: termExpr(privateVariable("related", "related")) },
        as: outputVariable("sampleVal"),
      });
    }
    if (countFreeFacet) {
      // Recovery after a rejected aggregate. Preserve the scoped WHERE patterns,
      // but neither compute counts nor sort by them. The list is not a count.
      query = buildStatusSelect({
        directives, distinct: true,
        projections: [{ expression: termExpr(facet), as: outputVariable("c1") }],
        where: facetWhere,
        limit, offset,
      });
    } else if (sampleClasses) {
      // Recovery path for Anytime queries interrupted before their aggregate
      // emits any class rows. Bound the raw class/resource pairs without
      // GROUP BY or ORDER BY; the client computes sampled frequencies.
      query = buildStatusSelect({
        directives, distinct: true,
        projections: [
          { expression: termExpr(facet), as: outputVariable("c1") },
          { expression: termExpr(target), as: outputVariable("sampleResource") },
        ],
        where: facetWhere,
        limit, offset: 0,
      });
    } else query = buildStatusSelect({
      directives,
      projections,
      where: facetWhere,
      groupBy: classTree ? [termExpr(facet), termExpr(parent)] : [termExpr(facet)],
      // Deprecated exception: Categories hierarchy keeps its established
      // parent/child order until its producer supplies an explicit replacement.
      ...(classTree
        ? { orderBy: [{ expression: termExpr(parent), direction: "ASC" as const }, { expression: termExpr(facet), direction: "ASC" as const }] }
        : sortOrders.length ? { orderBy: sortOrders } : {}),
      limit,
      offset,
    });
  } else if (view === FCT_VIEW_TYPES.LIST_COUNT) {
    // LIST_COUNT aggregation stays independent; the producer supplies any count sort expression.
    const languageFilter = viewParent === root
      ?[]
      :[];
    const valueLanguageWhere = graphTerm ? [{ kind: "graph", graph: graphTerm, patterns: [
       ...where, ...languageFilter,
     ] } satisfies SparqlPattern] : [
       ...where, ...languageFilter,
     ];
    query = buildStatusSelect({ directives, projections: [
      { expression: termExpr(target), as: outputVariable("c1") },
      { expression: { kind: "aggregate", name: "COUNT", distinct: false, expression: { kind: "term", term: { kind: "raw-term", value: "*" } } }, as: outputVariable("n") },
    ], where: scopedWhere, groupBy: [termExpr(target)], orderBy: sortOrders.length ? sortOrders : undefined, limit, offset });
  } else if (view === FCT_VIEW_TYPES.ALPHABET) {
    // Group once per initial, counting distinct resources in the *same* FCT
    // focus and label-language scope as a scalar indexed count. Grouping the
    // raw first character (the former implementation) split "Z" and "z",
    // giving incorrect totals when the UI normalized them to one button.
    // BIND the normalized initial before grouping to avoid grouping directly
    // by UCASE(SUBSTR(...)), which triggers Virtuoso SR319 on some endpoints.
    const name = privateVariable("alphabet_label", "maestroLabel");
    const letter = privateVariable("alphabet_letter", "maestroLetter");
    const firstUpper: SparqlExpression = { kind: "function", name: "SUBSTR", args: [
      { kind: "function", name: "UCASE", args: [
        { kind: "function", name: "STR", args: [termExpr(name)] },
      ] },
      termExpr({ kind: "raw-term", value: "1" }),
      termExpr({ kind: "raw-term", value: "1" }),
    ] };
    const labelPatterns: SparqlPattern[] = [
      { kind: "triple", subject: target, predicate: iriTerm(DEFAULT_INDEX_LABEL), object: name },
      { kind: "bind", expression: firstUpper, as: letter },
      { kind: "filter", expression: { kind: "function", name: "REGEX", args: [
        termExpr(letter), termExpr(literalTerm("^[A-Z]$")),
      ] } },
    ];
    const alphabetWhere: SparqlPattern[] = graphTerm
      ? [{ kind: "graph", graph: graphTerm, patterns: [...where, ...labelPatterns] }]
      : [...where, ...labelPatterns];
    query = buildStatusSelect({ directives, projections: [
      { expression: termExpr(letter), as: outputVariable("c1") },
      { expression: { kind: "aggregate", name: "COUNT", distinct: true, expression: termExpr(target) }, as: outputVariable("n") },
    ], where: alphabetWhere, groupBy: [termExpr(letter)], limit: 26, offset: 0 });
  } else if (view === FCT_VIEW_TYPES.GEO) {
    const lat = privateVariable("geo_lat", "lat"); const long = privateVariable("geo_long", "long");
    const geoWhere: SparqlPattern[] = [...scopedWhere,
      { kind: "triple", subject: target, predicate: iriTerm("http://www.w3.org/2003/01/geo/wgs84_pos#lat"), object: lat },
      { kind: "triple", subject: target, predicate: iriTerm("http://www.w3.org/2003/01/geo/wgs84_pos#long"), object: long },
    ];
    query = buildStatusSelect({ directives, distinct: true, projections: [
      { expression: termExpr(lat), as: outputVariable("c1") },
      { expression: termExpr(long), as: outputVariable("c2") },
      { expression: termExpr(target), as: outputVariable("c3") },
    ], where: geoWhere, orderBy: sortOrders.length ? sortOrders : undefined, limit, offset });
  } else if (view === FCT_VIEW_TYPES.DESCRIBE) {
    if (describeExpanded && describeBounds) {
      if (describeLiteral || target.kind !== "variable" ||
          !root.children.some((child) => child.name === "value" && child.attributes.datatype === "uri"))
        throw new Error('Expanded FCT describe requires an explicit root <value datatype="uri">.');
      if (offset !== 0) throw new Error("Expanded FCT describe does not support offsets; it must return a complete RDF subgraph.");
      // Bind the authoritative FCT focus once. Any bnode identity is retained
      // only inside this SPARQL request; never feed _: response labels back to
      // the endpoint. Do not walk from a bnode through arbitrary named IRIs.
      const seed = target;
      const subject = privateVariable("triple_subject", "s");
      const predicate = privateVariable("facet_predicate", "p");
      const object = privateVariable("facet_object", "o");
      const seedQuery: SparqlSelectQuery = { kind: "select", directives: [], distinct: true,
        projections: [{ expression: termExpr(target) }], where: scopedWhere, limit: 1 };
      const branches: SparqlPattern[][] = [[{ kind: "bind", expression: termExpr(seed), as: subject }]];
      for (let level = 1; level <= describeBounds.depth; level++) {
        const chain: SparqlPattern[] = [];
        let current: SparqlTerm = seed;
        for (let step = 0; step < level; step++) {
          const next = variable(`fctBn_${level}_${step}`);
          chain.push({ kind: "triple", subject: current, predicate: variable(`fctEdge_${level}_${step}`), object: next });
          chain.push({ kind: "filter", expression: { kind: "function", name: "isBlank", args: [termExpr(next)] } });
          current = next;
        }
        branches.push([...chain, { kind: "bind", expression: termExpr(current), as: subject }]);
        // Arbitrarily long RDF collections are traversed in the same SELECT,
        // not by reusing returned blank-node identifiers in a later request.
        // The requested triple cap and endpoint timeout fail closed.
        branches.push([...chain,
          { kind: "path", subject: current, predicate: iriTerm(RDF_REST_IRI), modifier: "*", object: subject },
          { kind: "filter", expression: { kind: "function", name: "isBlank", args: [termExpr(subject)] } },
        ]);
      }
      const forward: SparqlPattern[] = [
        { kind: "union", branches },
        { kind: "triple", subject, predicate, object },
      ];
      const outgoingAndIncoming: SparqlPattern[] = describeBounds.incoming
        ? [{ kind: "union", branches: [forward, [
          { kind: "triple", subject, predicate, object: seed },
          { kind: "bind", expression: termExpr(seed), as: object },
        ]] }]
        : forward;
      const expansionWhere: SparqlPattern[] = [
        { kind: "subquery", query: seedQuery },
        ...(graphTerm ? [{ kind: "graph" as const, graph: graphTerm, patterns: outgoingAndIncoming }] : outgoingAndIncoming),
      ];
      query = buildStatusSelect({ directives, distinct: true,
        projections: [
          { expression: termExpr(subject) },
          { expression: termExpr(predicate) },
          { expression: termExpr(object) },
        ], where: expansionWhere, limit: describeBounds.maxTriples + 1 });
    } else if (describeLiteral && rootLiteralNode) {
      // RDF literals cannot be triple subjects. A literal Record consists of
      // incoming Roles; return their triples using the FCT describe envelope.
      const literal = valueTerm(rootLiteralNode);
      if (!literal || literal.kind !== "literal") throw new Error("Invalid literal Record value.");
      const rolePatterns: SparqlPattern[] = [{ kind: "triple", subject: privateVariable("incoming_subject", "subject"), predicate: privateVariable("incoming_predicate", "predicate"), object: literal }];
      query = buildStatusSelect({ directives, projections: [
        { expression: termExpr(privateVariable("incoming_subject", "subject")), as: privateVariable("triple_subject", "s") },
        { expression: termExpr(privateVariable("incoming_predicate", "predicate")), as: privateVariable("facet_predicate", "p") },
        { expression: termExpr(literal), as: privateVariable("facet_object", "o") },
      ], where: graphTerm ? [{ kind: "graph", graph: graphTerm, patterns: rolePatterns }] : rolePatterns, limit, offset });
    } else {
      const document = new SparqlQueryDocument({ kind: "describe", describe: target, directives, projections: [], where: scopedWhere, limit, offset }, iriContext, serverProfile);
      query = document.toString();
    }
  } else if (view === FCT_VIEW_TYPES.TEXT) {
    const indexedWhere = buildIndexedTextWhere();
    const projections: SparqlProjection[] = [{ expression: termExpr(target), as: outputVariable("c1") }];
    if (searchText && textPatterns) {
      const builder=createSparqlBuilder(serverProfile);
      const textPlan=builder.buildTextSearch(searchText,"?text_value");
      const excerptPlan=builder.buildTextExcerpt("?text_value",textPlan.tokens);
      const excerptExpression: SparqlExpression = excerptPlan.kind==="virtuoso-search-excerpt"
        ? {kind:"function",name:excerptPlan.functionName,args:[
            {kind:"function",name:excerptPlan.vectorFunctionName,args:textPlan.tokens.map(token=>termExpr(literalTerm(token.toUpperCase())))},
            termExpr(privateVariable("text_value")),
          ]}
        : {kind:"function",name:"STR",args:[termExpr(privateVariable("text_value"))]};
      projections.push({expression:textNode?.attributes.exact==="true"
        ? {kind:"function",name:"STR",args:[termExpr(privateVariable("text_value"))]}
        : excerptExpression,as:outputVariable("c2")});
      // The root-owned matched predicate is already bound by the indexed text pattern; carry its URI
      // through the existing FCT TEXT row without an extra query.
      projections.push({ expression: termExpr(privateVariable("text_predicate")), as: variable("matchPredicate") });
    }
    if (badgesEnabled && state.badgeColumns?.length) {
      for (const badgeCol of state.badgeColumns) {
        // A focus can have several URI parents. SAMPLE chooses one anchor
        // without multiplying the paginated focus/excerpt rows.
        projections.push({ expression: { kind: "aggregate", name: "SAMPLE", distinct: false, expression: termExpr(badgeCol.variable) }, as: variable(badgeCol.colName) });
      }
    }
    const orderByList: SparqlOrder[] | undefined = sortOrders.length ? sortOrders : undefined;
    query = buildStatusSelect({ directives, distinct: true, projections, where: indexedWhere, orderBy: orderByList,
      ...((badgesEnabled && state.badgeColumns?.length) ? { groupBy: [termExpr(target),
        ...(searchText && textPatterns ? [termExpr(privateVariable("text_value")),termExpr(privateVariable("text_predicate"))] : [])] } : {}),
      limit, offset });
  } else if (view === FCT_VIEW_TYPES.LIST_STATUS) {
    // Status is a resource-only projection; language eligibility is irrelevant.
    const focusWhere = graphTerm
      ? [{kind:"graph" as const,graph:graphTerm,patterns:[...where]}]
      : [...where];
    if (federation) {
      // The derived Status view groups the VERIFIED bookmarked selection. Its
      // source status assertion is represented by the configured status graph.
      // No SELECT/WHERE fragments are extracted from generated SPARQL.
      const statusVariable = privateVariable("status_value", "status0");
      const source = canonical(federation.liveEndpoint) === canonical(federation.executionEndpoint)
        ? focusWhere : [{kind:"service" as const,endpoint:iriTerm(federation.liveEndpoint),patterns:focusWhere}];
      const address = parseStatusAddress(federation.defaultStatusAddr);
      const mui = "gttp://ggg.maestro.ecosys/ns/ui#";
      const statusGraphUri = address.graph;
      const statusPredicate = iriTerm(`${mui}status`);
      // No virtual Pending/Unseen/Approved branches: the widget reports only
      // assertions actually present in the user's status graph.
      const statusPatterns: SparqlPattern[] = [
        {kind:"graph",graph:iriTerm(statusGraphUri),patterns:[
          {kind:"triple",subject:target,predicate:statusPredicate,object:statusVariable},
        ]},
      ];
      query = buildSelectQuery({directives, projections:[
        {expression:termExpr(statusVariable),as:outputVariable("status")},
        {expression:{kind:"aggregate",name:"COUNT",distinct:true,expression:termExpr(target)},as:outputVariable("count")},
      ],where:[...source,...statusPatterns,{kind:"filter",expression:{kind:"function",name:"isIRI",args:[termExpr(target)]}}],
      groupBy:[termExpr(statusVariable)]}, iriContext, serverProfile);
    } else {
      // The SPA can intersect personal Status subjects with the complete
      // remote FCT population without Virtuoso SERVICE metadata registration.
      // Keep the VALUES constraint inside the FCT AST so no SPARQL
      // string rewriting or lossy approximation of its scope is required.
      const candidateFilter: SparqlPattern[] = statusCandidateIris === undefined ? [] : [{
        kind: "values", variable: target,
        values: statusCandidateIris.map(uri => {
          if (!iri(uri)) throw new Error("Invalid IRI in the Status candidate batch.");
          return iriTerm(uri);
        }),
      }];
      query = buildSelectQuery({directives,distinct:true,
        projections:[{expression:termExpr(target),as:outputVariable("c1")}],where:[...candidateFilter, ...focusWhere]}, iriContext, serverProfile);
    }
  } else if (propertyUsageView) {
    // The current focus ?target is a *predicate resource*, proven by
    // rdf:type rdf:Property in the same focus context. Search where that
    // resource occurs as a predicate, not where it occurs as an object.
    const usageSubject = variable("maestroUsageSubject");
    const usageObject = variable("maestroUsageObject");
    const projected = view === FCT_VIEW_TYPES.LIST_SUBJECTS ? usageSubject : usageObject;
    const traversal: SparqlPattern[] = [{ kind: "triple", subject: usageSubject, predicate: target, object: usageObject }];
    // Native Subjects/Objects widget bindings use <subject>/<object><value>
    // in the view's class scope. The <view> element stays empty. A selection
    // constrains the corresponding endpoint of the variable-predicate triple.
    // As with other facet widgets, multiple checked terms are alternatives.
    for (const direction of ["subject", "object"] as const) {
      const bindings = (viewParent ?? root).children.filter((node) => node.name === direction)
        .flatMap((node) => node.children.filter((child) => child.name === "value"));
      const terms = bindings.map(node => valueTerm(node)).filter((term): term is SparqlTerm => term !== null);
      if (terms.length) traversal.push({ kind: "filter", expression: {
        kind: "in", value: termExpr(direction === "subject" ? usageSubject : usageObject), options: terms,
      } });
    }
    const usageWhere = scopeWith([...traversal, ]);
    query = buildStatusSelect({ directives, distinct: true,
      projections: [{ expression: termExpr(projected), as: outputVariable("c1") }],
      where: usageWhere, orderBy: sortOrders.length ? sortOrders : undefined, limit, offset });
  } else if (view === FCT_VIEW_TYPES.LIST && state.grouping.length > 0) {
    // FCT <view type="list"> remains on the focus. Its immediate-scope
    // <property group="true"> or <property-of group="true"> supplies the
    // grouping predicate and direction. SPARQL is only emitted, never parsed.
    // Bind each grouping relationship to its canonical FCT node-ID variable.
    // UNION alternatives are coalesced only for the shared grouping key; producers
    // can therefore sort by the node IDs they already know, never private aliases.
    const groupedVariables = state.grouping.map(({ nodeId }, index) =>
      nodeId && /^[a-z][a-z0-9]*$/.test(nodeId) ? variable(nodeId) : privateVariable(`group_value_${index}`, `groupValue${index}`));
    const edges: SparqlPattern[][] = state.grouping.map(({ subject, predicate, direction, optional }, index) => {
      const groupedTerm = groupedVariables[index];
      const edge: SparqlPattern = { kind: "triple", subject: direction === "reverse" ? groupedTerm : subject,
        predicate, object: direction === "reverse" ? subject : groupedTerm };
      return optional ? [{kind:"optional",patterns:[edge]}] : [edge];
    });
    const groupEdge: SparqlPattern = edges.length === 1
      ? { kind: "group", patterns: edges[0] }
      : { kind: "union", branches: edges };
    const groupWhere: SparqlPattern[] = graphTerm
      ? [{ kind: "graph", graph: graphTerm, patterns: [...where, groupEdge] }]
      : [...where, groupEdge];
    const groupValueExpression: SparqlExpression = groupedVariables.length === 1
      ? termExpr(groupedVariables[0])
      : { kind: "function", name: "COALESCE", args: groupedVariables.map(termExpr) };
    const bucket = (viewNode?.attributes.bucket ?? "").trim();
    const lexical = (viewNode?.attributes.lexical ?? "").trim() === "yes";
    if (bucket && bucket !== "weekday-hour") throw new Error(`Unsupported grouping bucket: ${bucket}`);
    if (bucket && lexical) throw new Error("A list view cannot combine lexical and calendar bucketing.");
    if (bucket === "weekday-hour" && edges.length !== 1)
      throw new Error("A weekday-hour grouping requires one date/time property.");
    let groupCount: SparqlExpression = { kind: "aggregate", name: "COUNT", distinct: true, expression: termExpr(target) };
    let producerTimeSeriesGroup: SparqlExpression[] = [];
    if (bucket === "weekday-hour") {
      const parseProducerExpressions = (source: string): SparqlExpression[] => {
        if (!viewNode || !source.trim()) return [];
        return parseFctSortOrders(root, { ...viewNode, attributes: { ...viewNode.attributes,
          "sort-asc": source, "sort-desc": "" } }, serverProfile).map(order => order.expression);
      };
      producerTimeSeriesGroup = parseProducerExpressions(viewNode?.attributes["group-by"] ?? "");
      const producerCounts = parseProducerExpressions(viewNode?.attributes["group-count"] ?? "");
      if (producerTimeSeriesGroup.length !== 2 || producerCounts.length !== 1)
        throw new Error("Grouped time-series views require two producer group-by expressions and one group-count expression.");
      groupCount = producerCounts[0];
      const datatype: SparqlExpression = { kind: "function", name: "DATATYPE", args: [groupValueExpression] };
      groupWhere.push({ kind: "filter", expression: binary("||",
        binary("=", datatype, termExpr(iriTerm("http://www.w3.org/2001/XMLSchema#dateTime"))),
        binary("=", datatype, termExpr(iriTerm("http://www.w3.org/2001/XMLSchema#date"))),
      ) });
    }
    if (lexical) groupWhere.push({ kind: "bind",
      expression: { kind: "function", name: "STR", args: [groupValueExpression] }, as: privateVariable("group_label", "groupLabel") });
    const groupKey: SparqlExpression = lexical ? termExpr(privateVariable("group_label", "groupLabel")) : groupValueExpression;
    const projections: SparqlProjection[] = bucket === "weekday-hour" ? [
      { expression: producerTimeSeriesGroup[0], as: outputVariable("c1") },
      { expression: producerTimeSeriesGroup[1], as: outputVariable("c2") },
      { expression: groupCount, as: outputVariable("ct") },
    ] : [
      { expression: groupKey, as: outputVariable("c1") },
      { expression: groupCount, as: outputVariable("ct") },
    ];
    // Grouping and count semantics are produced above; ordering belongs to the FCT producer.
    const orderBy: SparqlOrder[] | undefined = sortOrders.length ? sortOrders : undefined;
    query = buildStatusSelect({ directives, projections, where: groupWhere,
      groupBy: bucket === "weekday-hour" ? producerTimeSeriesGroup : [groupKey],
      orderBy, limit, offset });
  } else if (view === FCT_VIEW_TYPES.LIST || valueView) {
    // Virtuoso FCT list view selects the RDF term. Its SQL/XML response
    // wrapper resolves the human-readable label; do not call the SQL-only
    // fct_label procedure from inside SPARQL.
    const valueProjection: SparqlProjection = { expression: termExpr(target), as: outputVariable("c1") };
    if (view === FCT_VIEW_TYPES.LIST) {
      // Every ordinary LIST returns a compiler-owned membership count. The
      // counted resource is the subject scope immediately outside the
      // relationship carrying <view>; for a root-carried view it is the root
      // focus. Deduplicate (facet value, carrier resource) pairs before the
      // outer COUNT so repeated joins never inflate membership.
      const countCarrier = state.focusParent?.term ?? target;
      const count = outputVariable("ct");
      const population: SparqlSelectQuery = {
        kind: "select", directives: [], distinct: true,
        projections: [valueProjection, { expression: termExpr(countCarrier) }],
        where: statusScope(scopedWhere),
      };
      const countSource = countCarrier.kind === "variable"
        ? "COUNT(DISTINCT ?" + countCarrier.name + ")"
        : "";
      const normalizeExpression = (source: string) => source.replace(/\s+/g, "").toLowerCase();
      const orderBy = sortOrders.map(order => {
        const raw = order.expression.kind === "term" && order.expression.term.kind === "raw-term"
          ? order.expression.term.value.trim() : "";
        return {
          expression: countSource && normalizeExpression(raw) === normalizeExpression(countSource)
            ? termExpr(count) : order.expression,
          direction: order.direction,
        };
      });
      query = buildSelectQuery({
        directives,
        projections: [
          { expression: termExpr(outputVariable("c1")) },
          { expression: { kind: "aggregate", name: "COUNT", distinct: false,
            expression: termExpr({ kind: "raw-term", value: "*" }) }, as: count },
        ],
        where: [{ kind: "subquery", query: population }],
        groupBy: [termExpr(outputVariable("c1"))],
        orderBy: orderBy.length ? orderBy : undefined,
        limit, offset,
      }, iriContext, serverProfile);
    } else {
      // LIST_VALUES uses its own value projection and deliberately has no
      // membership-count column.
      query = buildStatusSelect({
        directives, distinct: true, projections: [valueProjection],
        where: scopedWhere,
        orderBy: sortOrders.length ? sortOrders : undefined,
        limit, offset,
      });
    }
  } else {
    query = buildStatusSelect({ directives, distinct: true, projections: [{ expression: termExpr(target), as: outputVariable("c1") }], where: scopedWhere, orderBy: sortOrders.length ? sortOrders : undefined, limit, offset });
  }
  return {
    query,
    rootNodeId: rootId,
    view,
    bindingAliases,
    limit,
    offset,
    timeoutMs,
    ...((predicateAnalysisView || synset) ? { maxPredicateCandidates, maxPredicateIncidenceRows } : {}),
    ...(synsetPlan ? { predicateSynset: { algorithm:synsetPlan.algorithm, carrier:synsetPlan.carrier, confidenceN:synsetPlan.confidenceN, budgetQuery:synsetPlan.budgetQuery, ruleBudgetQuery:synsetPlan.ruleBudgetQuery, ...(synsetPlan.pairCandidate !== undefined ? { pairCandidate: synsetPlan.pairCandidate } : {}) } } : {}),
    ...(rankingAlgorithm ? { predicateRankAlgorithm: rankingAlgorithm } : {}),
    target: serializeTerm(target, iriContext),
    ...(viewParent && (viewParent.name === "property" || viewParent.name === "property-of") && !viewParent.attributes.derive && iri(viewParent.attributes.iri ?? "") ? {
      focusRelationship: { predicate: viewParent.attributes.iri, direction: viewParent.name === "property" ? "forward" as const : "reverse" as const },
    } : {}),
    graphOnly,
    countOnly,
    ...(discoverGraph ? { graphDiscoveryHasSourcePattern } : {}),
    statusBindings: state.statusBindings,
    datatypeEvidenceQuery,
    datatypeEvidenceViewId,
    datatypeEvidenceNodeId,
    datatypeEvidencePredicate,
    datatypeLiteralProbeQuery,
    describeLiteral,
    describeExpanded,
    ...(describeBounds ? { describeMaxTriples: describeBounds.maxTriples } : {}),
    badgeColumns: state.badgeColumns?.map(({ colName, property, direction }) => ({ colName, property, direction })),
    ...(valueView ? { listValueProjections, projectionScope: root.attributes.projectionScope } : {}),
    ...(languageFilterTrace ? { languageFilterTrace } : {}),
    ...(xmlValuePage ? { resourcePage: rootValues.map(node => {
      const term = valueTerm(node, true)!;
      return term.kind === "iri" ? { type: "uri", value: term.value } : term.kind === "literal" ? { type: "literal", value: term.value,
        ...(term.language ? { "xml:lang": term.language } : {}),
        ...(term.datatype?.kind === "iri" ? { datatype: term.datatype.value } : {}) } : (() => { throw new Error("Invalid root RDF value term."); })();
    }) } : {}),
  };
}

export type SparqlBindingTerm = { type: string; value: string; datatype?: string; "xml:lang"?: string };
export type SparqlJsonResults = { head?: { vars?: string[] }; results?: { bindings?: Record<string, SparqlBindingTerm>[] } };
/** Consumers that extract and extend the WHERE body must retain every
 * original variable, including the text-match predicate and provider axes. */
/** @deprecated Use buildFctSparql or a query-family builder. */
export const compileFctXmlToSparql = buildFctSparql;

export function buildFctScopeSparql(xml:string,serverProfile?:GraphServerCompilerProfile):CompiledFctQuery {
  return buildFctSparql(xml,undefined,false,false,false,false,undefined,undefined,undefined,undefined,undefined,true,false,undefined,false,serverProfile);
}

/** @deprecated Use buildFctScopeSparql. */
export const compileFctScopeToSparql = buildFctScopeSparql;

/** Diagnostic-only alternative; never selected automatically by a live FCT request. */
export function compilePopulationFirstFacetBenchmark(xml:string):CompiledFctQuery {
  return buildFctSparql(xml,undefined,false,false,false,false,undefined,undefined,undefined,undefined,undefined,false,true);
}

/** Read-only Analysis adapter: sample actual property/role bindings against the
 * current FCT Results page, not a new unfettered population. */
export function compileFctAnalysisObservations(xml:string, facetId:string, page:readonly SparqlBindingTerm[],previewExpression?:string,previewInputExpression?:string,allowedBifFunctions:readonly string[]=[],previewBlock?:string,previewBlockNodeId?:string):string {
  return compileFctXmlToSparql(xml,"list",false,false,false,false,undefined,effectiveMaestroLanguage(),undefined,undefined,undefined,true,false,
    {facetId,page,previewExpression,previewBlock,previewBlockNodeId,previewInputExpression,allowedBifFunctions}).query;
}

/** Reuse the ordinary derived BIND compiler for page-scoped merge-values.
 * The detached source is XML, not a caller-provided SPARQL fragment. Refuse
 * cross-address, nonderived, nested projection, and status-bearing sources
 * rather than silently broadening their authority. */
/** Read a referenced node's existing binding, with every query constraint, for
 * the current page of focus resources. */
export function compileFctReferenceColumnObservation(xml:string, targetId:string, page:readonly SparqlBindingTerm[], address:string, preferredLanguage=effectiveMaestroLanguage()):string {
  if (!xml || xml.length>250_000 || XMLValidator.validate(xml)!==true) throw new Error("Missing or invalid reference projection scope.");
  const parsed=parser.parse(xml) as Record<string,unknown>;
  if(!parsed.query || typeof parsed.query!=="object" || Array.isArray(parsed.query))throw new Error("Reference projection requires one FCT query root.");
  const root=toNode("query",parsed.query);
  if(root.attributes.addr!==address || root.attributes.projectionScope)throw new Error("Reference projection source address or nesting is invalid.");
  const compiled=compileFctXmlToSparql(xml,"list",false,false,false,false,undefined,preferredLanguage,undefined,undefined,undefined,true,false,{reference:true,facetId:targetId,page});
  if(compiled.statusBindings.length)throw new Error("Reference column observation requires status-aware scope resolution.");
  return compiled.query;
}

export function compileFctDerivedColumnObservation(xml:string, property:string, page:readonly SparqlBindingTerm[], address:string, preferredLanguage=effectiveMaestroLanguage()):string {
  if (!xml || xml.length>250_000 || XMLValidator.validate(xml)!==true) throw new Error("Missing or invalid derived projection scope.");
  const parsed=parser.parse(xml) as Record<string,unknown>;
  if(!parsed.query || typeof parsed.query!=="object" || Array.isArray(parsed.query))throw new Error("Derived projection requires one FCT query root.");
  const root=toNode("query",parsed.query);
  if(root.attributes.addr!==address || root.attributes.projectionScope)throw new Error("Derived projection source address or nesting is invalid.");
  const derivedPrefix="urn:maestro:derived:";
  if(!property.startsWith(derivedPrefix))throw new Error("Invalid virtual derived predicate.");
  // Virtual IRIs identify a computation; their suffix is provider-owned
  // metadata, not the canonical FCT node ID. Resolve the exact IRI in the
  // original query, then hand that node's ID to the ordinary FCT compiler.
  const matches:XmlNode[]=[];
  const find=(nodes:XmlNode[]):void=>{for(const node of nodes){if(node.attributes.iri===property)matches.push(node);find(node.children);}};
  find(root.children);
  if(matches.length!==1)throw new Error(matches.length ? "Derived column IRI is ambiguous in its source query." : "Derived column does not identify a source computation.");
  const node=matches[0],id=node.attributes.id??"",derive=node.attributes.derive??"";
  if(!["property","property-of"].includes(node.name) || !/^[a-z][a-z0-9]*$/.test(id) ||
    !["inline","function","regex","split","sparql-block"].includes(derive))
    throw new Error("Derived column does not identify a supported source computation.");
  const compiled=compileFctXmlToSparql(xml,"list",false,false,false,false,undefined,preferredLanguage,undefined,undefined,undefined,true,false,{facetId:id,page});
  if(compiled.statusBindings.length)throw new Error("Derived column observation requires status-aware scope resolution.");
  return compiled.query;
}

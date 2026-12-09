export type FctSortKind = "text" | "numeric" | "time" | "date";
export type RdfSortTerm = { termType?: string; type?: string; datatype?: string; lang?: string; value?: string };

import { isCoercibleNumericLexical } from "./virtuoso-numeric-coercion";

const NUMERIC_DATATYPES = new Set([
  "decimal", "double", "float", "integer", "nonPositiveInteger", "negativeInteger",
  "long", "int", "short", "byte", "nonNegativeInteger", "unsignedLong",
  "unsignedInt", "unsignedShort", "unsignedByte", "positiveInteger",
]);

function localDatatypeName(datatype: string | undefined): string {
  if (!datatype) return "";
  const value = datatype.trim();
  const separator = Math.max(value.lastIndexOf("#"), value.lastIndexOf("/"), value.lastIndexOf(":"));
  return separator >= 0 ? value.slice(separator + 1) : value;
}

/** Infer the applicable sort family only when the displayed RDF cells agree on their term kind. */
export function inferRdfSortKind(terms: readonly RdfSortTerm[]): FctSortKind {
  if (terms.some(term => ["uri", "url", "bnode", "blank-node"].includes((term.termType ?? term.type ?? "").toLowerCase()))) return "text";
  if (!terms.length) return "text";
  const kinds = new Set<FctSortKind>();
  for (const term of terms) {
    const datatype = localDatatypeName(term.datatype);
    if (NUMERIC_DATATYPES.has(datatype)) kinds.add("numeric");
    else if (datatype === "time") kinds.add("time");
    else if (datatype === "date" || datatype === "dateTime" || datatype === "dateTimeStamp" ||
      datatype === "gYear" || datatype === "gYearMonth" || datatype === "gMonth" || datatype === "gMonthDay" || datatype === "gDay") kinds.add("date");
    else if (isCoercibleNumericLexical(term.value ?? "")) kinds.add("numeric");
    else kinds.add("text");
  }
  return kinds.size === 1 ? [...kinds][0] : "text";
}

/** Text sorting uses lexical STR; typed numeric/date/time values retain native SPARQL ordering. */
export function fctSortExpression(nodeId: string, kind: FctSortKind): string {
  if (!/^[a-z][a-z0-9]*$/.test(nodeId)) throw new Error("Invalid FCT sort node ID.");
  return kind === "text" ? `STR(?${nodeId})` : kind === "numeric" ? `IF(isNumeric(?${nodeId}), ?${nodeId}, <http://www.w3.org/2001/XMLSchema#double>(STR(?${nodeId})))` : `?${nodeId}`;
}

/** Recognize only the expressions Maestro itself writes for header sorting. */
export function parseFctSortExpression(expression: string): { nodeId: string } | null {
  const value = expression.trim();
  const numericCast = /^IF\(isNumeric\(\?([a-z][a-z0-9]*)\), \?\1, <http:\/\/www\.w3\.org\/2001\/XMLSchema#double>\(STR\(\?\1\)\)\)$/.exec(value);
  const match = /^(?:STR\(\?([a-z][a-z0-9]*)\)|\?([a-z][a-z0-9]*))$/.exec(value);
  return numericCast ? { nodeId: numericCast[1] } : match ? { nodeId: match[1] ?? match[2] } : null;
}


export type FctSortSpec = { nodeId: string; kind: FctSortKind; desc: boolean };

/** Parse Maestro's one-or-many producer sort keys, retaining direction and priority. */
export function parseFctSortExpressions(ascending: string | undefined, descending: string | undefined): FctSortSpec[] {
  const asc = (ascending ?? "").trim(), desc = (descending ?? "").trim();
  if (asc && desc) return [];
  const source = asc || desc;
  if (!source) return [];
  const parts: string[] = [];
  let depth = 0, quote = "", escaped = false, start = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === "(") depth++;
    else if (ch === ")") { if (--depth < 0) return []; }
    else if (ch === "," && depth === 0) { parts.push(source.slice(start, i).trim()); start = i + 1; }
  }
  if (quote || depth !== 0) return [];
  parts.push(source.slice(start).trim());
  const result: FctSortSpec[] = [];
  for (const part of parts) {
    const wrapped = /^(ASC|DESC)\s*\(([\s\S]+)\)$/i.exec(part);
    const expression = wrapped ? wrapped[2].trim() : part;
    const numericCast = /^IF\(isNumeric\(\?([a-z][a-z0-9]*)\), \?\1, <http:\/\/www\.w3\.org\/2001\/XMLSchema#double>\(STR\(\?\1\)\)\)$/.exec(expression);
    const match = /^(?:STR\(\?([a-z][a-z0-9]*)\)|\?([a-z][a-z0-9]*))$/.exec(expression);
    if (!numericCast && !match) return [];
    result.push({ nodeId: numericCast?.[1] ?? match?.[1] ?? match?.[2] ?? "", kind: match?.[1] ? "text" : "numeric", desc: wrapped ? wrapped[1].toUpperCase() === "DESC" : Boolean(desc) });
  }
  return result;
}

/** Keep the FCT protocol's legacy single-key attributes for one key; mixed or
 * secondary keys use explicit ASC()/DESC() expressions in sort-asc. */
export function serializeFctSortExpressions(specs: readonly FctSortSpec[]): { ascending: string | null; descending: string | null } {
  if (!specs.length) return { ascending: null, descending: null };
  const expressions = specs.map(spec => {
    const expression = fctSortExpression(spec.nodeId, spec.kind);
    return specs.length === 1 ? expression : `${spec.desc ? "DESC" : "ASC"}(${expression})`;
  });
  if (specs.length === 1) return specs[0].desc
    ? { ascending: null, descending: expressions[0] }
    : { ascending: expressions[0], descending: null };
  return { ascending: expressions.join(", "), descending: null };
}

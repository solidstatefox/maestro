export type FctSortKind = "text" | "numeric" | "time" | "date";
export type RdfSortTerm = { termType?: string; type?: string; datatype?: string; lang?: string };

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
    else kinds.add("text");
  }
  return kinds.size === 1 ? [...kinds][0] : "text";
}

/** Text sorting uses lexical STR; typed numeric/date/time values retain native SPARQL ordering. */
export function fctSortExpression(nodeId: string, kind: FctSortKind): string {
  if (!/^[a-z][a-z0-9]*$/.test(nodeId)) throw new Error("Invalid FCT sort node ID.");
  return kind === "text" ? `STR(?${nodeId})` : `?${nodeId}`;
}

/** Recognize only the expressions Maestro itself writes for header sorting. */
export function parseFctSortExpression(expression: string): { nodeId: string } | null {
  const value = expression.trim();
  const match = /^(?:STR\(\?([a-z][a-z0-9]*)\)|\?([a-z][a-z0-9]*))$/.exec(value);
  return match ? { nodeId: match[1] ?? match[2] } : null;
}

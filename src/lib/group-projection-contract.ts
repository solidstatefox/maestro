"use client";
import type { FctResult } from "@/canvas/utils/fct-response";

/** Group headings are enumerated through the same derived FCT value query as
 * the matching Personal facet, not a separate grouped SELECT. The established
 * FCT facet wire format is [typed value, distinct focus-resource count].
 * SPARQL projection aliases are arbitrary and MUST NOT be reverse-engineered
 * from the executed query's text. Native grouped SELECT compilation remains
 * supported for other consumers, independently of this facet decoder. */
export function decodeFctFacetGroupRows(
  rows: readonly FctResult[],
  _labelForUri: (uri: string) => string,
  populationCount: number | null,
): FctResult[] {
  return rows.filter(row => (row.columns?.length ?? 0) >= 2).map(row => {
    const value = row.columns![0];
    const count = row.columns![1];
    const members = Number(count?.value);
    if (!value?.value || !Number.isSafeInteger(members) || members < 0) {
      throw new Error("The group facet returned a value without a valid distinct-resource count.");
    }
    if (populationCount !== null && members > populationCount) {
      throw new Error(`The group facet returned ${members} members, exceeding the ${populationCount} resources in this population.`);
    }
    return {
      ...row, uri: value.value, termType: value.termType ?? "literal",
      datatype: value.datatype, lang: value.lang,
      ...((value.label || (value.termType !== "uri" ? value.value : "")) ? { title: value.label || value.value } : {}),
      columns: [value, count],
    };
  });
}


/** Decode the same [RDF group term, COUNT(DISTINCT focus)] projection when the
 * aggregate is executed through the direct SPARQL proxy. Keep RDF identity
 * (including blank-node, datatype and language distinctions) identical to the
 * established FCT facet decoder. */
export function decodeSparqlAggregateGroupRows(
  payload: unknown,
  labelForUri: (uri: string) => string,
  populationCount: number | null,
): FctResult[] {
  if (!payload || typeof payload !== "object") throw new Error("The group aggregate returned an invalid SPARQL response.");
  const response = payload as {
    head?: { vars?: unknown };
    results?: { bindings?: unknown };
  };
  if (!Array.isArray(response.head?.vars) ||
      !response.head.vars.includes("c1") || !response.head.vars.includes("ct") ||
      !Array.isArray(response.results?.bindings)) {
    throw new Error("The group aggregate did not return its required c1/ct projections.");
  }
  const rows = response.results.bindings.map((candidate): FctResult => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate))
      throw new Error("The group aggregate returned an invalid row.");
    const binding = candidate as Record<string, unknown>;
    const term = binding.c1 as { type?: unknown; value?: unknown; datatype?: unknown; "xml:lang"?: unknown } | undefined;
    const count = binding.ct as { type?: unknown; value?: unknown } | undefined;
    if (!term || !["uri", "literal", "bnode"].includes(String(term.type)) ||
        typeof term.value !== "string" || !term.value ||
        !count || typeof count.value !== "string" || !/^\\d+$/.test(count.value)) {
      throw new Error("The group aggregate returned an invalid RDF term or count.");
    }
    const members = Number(count.value);
    if (!Number.isSafeInteger(members) || members < 0 ||
        (populationCount !== null && members > populationCount)) {
      throw new Error("The group aggregate returned an invalid distinct-resource count.");
    }
    const termType = term.type as "uri" | "literal" | "bnode";
    const datatype = typeof term.datatype === "string" ? term.datatype : undefined;
    const lang = typeof term["xml:lang"] === "string" ? term["xml:lang"] : undefined;
    const valueColumn = {
      value: term.value, termType, ...(datatype ? { datatype } : {}),
      ...(lang ? { lang } : {}),
      attributes: { datatype: termType === "uri" ? "uri" : datatype ?? "", ...(lang ? { lang } : {}) },
      raw: {},
    };
    const countColumn = {
      value: count.value, datatype: "http://www.w3.org/2001/XMLSchema#integer",
      attributes: { var: "ct" }, raw: {},
    };
    return {
      uri: term.value, termType, ...(datatype ? { datatype } : {}),
      ...(lang ? { lang } : {}),
      ...(termType === "uri" ? {} : { title: term.value }),
      matches: [], columns: [valueColumn, countColumn],
    } as FctResult;
  });
  return rows;
}

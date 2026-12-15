/** Retry only when Virtuoso explicitly rejects ranking or grouped facet counts.
 * Messages can contain echoed SPARQL, so a bare IRI_RANK or GROUP BY is
 * NOT evidence that ordering or aggregation caused the error. */
export function virtuosoRankFailure(message: string): boolean {
  return (/\bSQ074\b/i.test(message) && /Raw SQL access to internal RDF functions/i.test(message) && /SPARQL_SELECT_RAW/i.test(message)) || /(?:\b(?:SR185|SR353)\b[^\n]{0,200}IRI_RANK|sorted results (?:limit|exceed)|sort(?:ing)? limit|(?:unknown|undefined|unsupported|unrecognized|not supported|not defined)[^\n]{0,100}IRI_RANK|IRI_RANK[^\n]{0,100}(?:unknown|undefined|unsupported|not supported|not defined))/i.test(message);
}

export function virtuosoAggregateFailure(message: string): boolean {
  return /(?:\bSR319\b|\b(?:SR185|SR353)\b|estimated execution (?:time|cost)|aggregation (?:too expensive|timeout|time limit|not supported)|group(?:ing)? (?:too expensive|timeout|time limit)|query (?:too expensive|cost limit exceeded))/i.test(message);
}

/** Remove only Maestro's optional Virtuoso IRI_RANK order key. If it is the
 * sole key, remove ORDER BY as well; unrelated producer sort keys survive. */
export function stripUnsupportedVirtuosoRankOrder(query: string): string | null {
  const clause = /\\bORDER\\s+BY\\s+([\\s\\S]*?)(?=\\bLIMIT\\b|\\bOFFSET\\b|$)/i;
  const match = clause.exec(query);
  if (!match || !/<LONG::IRI_RANK>/i.test(match[1])) return null;
  const remaining = match[1].replace(
    /(?:ASC|DESC)\\s*\\(\\s*<LONG::IRI_RANK>\\s*\\(\\s*\\?[A-Za-z][A-Za-z0-9_]*\\s*\\)\\s*\\)\\s*/gi,
    "",
  ).trim();
  const next = remaining
    ? query.slice(0, match.index) + "ORDER BY " + remaining + query.slice(match.index + match[0].length)
    : query.slice(0, match.index) + query.slice(match.index + match[0].length);
  return next === query ? null : next;
}

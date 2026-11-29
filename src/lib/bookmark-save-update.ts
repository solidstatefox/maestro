/** One SPARQL Update publishes metadata and the full RDF query projection.
 * Separate UNION branches avoid a metadata × old-projection Cartesian product. */
export function bookmarkSaveUpdate(graph: string, bookmark: string, recalls: string, child: string, attribute: string,
  replacedPredicates: readonly string[], metadata: readonly string[], projection: readonly string[]): string {
  return `DELETE { GRAPH ${graph} {
    ${bookmark} ?oldPredicate ?oldValue .
    ${bookmark} ${recalls} ?oldQueryResource .
    ?oldNode ?oldLinkedPredicate ?oldLinkedObject .
  } }
  INSERT { GRAPH ${graph} { ${[...new Set([...metadata,...projection])].join(" .\n")} . } }
  WHERE {
    { BIND(1 AS ?newBookmark) }
    UNION { GRAPH ${graph} { ${bookmark} ?oldPredicate ?oldValue . FILTER(?oldPredicate IN (${replacedPredicates.join(", ")})) } }
    UNION { GRAPH ${graph} { ${bookmark} ${recalls} ?oldQueryResource .
      OPTIONAL { ?oldQueryResource (${child}|${attribute})* ?oldNode . ?oldNode ?oldLinkedPredicate ?oldLinkedObject . }
    } }
  }`;
}

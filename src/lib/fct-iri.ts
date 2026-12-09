/**
 * Resolve QName/CURIE lexical values in FCT attributes using the namespace
 * bindings in scope at the element that carries the value.
 *
 * XML parsers do not expand QName-looking attribute values automatically.
 * FCT defines these values as IRIs/CURIEs, so resolve only an explicitly
 * bound prefix and otherwise preserve the original lexical value. In
 * particular, do not apply the XML default namespace to an unprefixed value.
 */
export function resolveFctIri(value: string, context: Element): string {
  // Absolute hierarchical IRIs are never QName/CURIE values, even if a
  // document happens to declare a prefix named "http" or "https".
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value)) return value;
  const match = /^([A-Za-z][A-Za-z0-9._-]*):(.+)$/.exec(value);
  if (!match) return value;

  const namespace = context.lookupNamespaceURI(match[1]);
  return namespace === null ? value : namespace + match[2];
}

/** Compare two FCT IRI values in the namespace context of their owning node. */
export function sameFctIri(left: string, right: string, context: Element): boolean {
  return resolveFctIri(left, context) === resolveFctIri(right, context);
}

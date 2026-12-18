/**
 * Compare XML elements by expanded name (namespace URI + local name).
 *
 * Prefixes are intentionally ignored: <fct:view> and <view> identify the
 * same element when both resolve to the same namespace. Attributes and
 * descendants are not considered; this is name equality, not deep equality.
 *
 * Structural equality remains the responsibility of the DOM's isEqualNode().
 */
export function compare(
  a: Node | null | undefined,
  b: Node | null | undefined,
): boolean {
  if (!a || !b || a.nodeType !== 1 || b.nodeType !== 1) return false;

  const elementA = a as Element;
  const elementB = b as Element;

  return elementA.namespaceURI === elementB.namespaceURI &&
    elementA.localName === elementB.localName;
}

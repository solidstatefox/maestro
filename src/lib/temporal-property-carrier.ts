/** Choose the date-property carrier that owns a Results view, or is its sibling.
 * Keeping this pure makes the structural contract shared by both Calendar
 * query builders and independently regression-testable. */
export function findTemporalPropertyCarrier<T>(
  viewParent: T | null,
  viewSiblings: readonly T[],
  matchesProperty: (node: T) => boolean,
): T | null {
  return viewParent && matchesProperty(viewParent)
    ? viewParent
    : viewSiblings.find(matchesProperty) ?? null;
}

/** Virtuoso uses this internal IRI as an unbound/default-nullable placeholder.
 * It is not a Record selection. Do not remove rows from the Results population. */
export const VIRTUOSO_NULL_RECORD = "http://www.openlinksw.com/virtrdf-data-formats#default-nullable";
export const isRecordFocus = (value: string | null | undefined, termType?: string): value is string => Boolean(value && (termType === "literal" || value !== VIRTUOSO_NULL_RECORD));

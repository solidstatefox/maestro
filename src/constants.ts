/** Application-wide visual constants. Chart/data strokes are independent. */
export const ICON_STROKE_WIDTH = 1.0;

/** Maximum UTF-8 bytes of an explicit RDF data UPDATE or authorized bulk Bookmark update. */
export const SPARQL_UPDATE_MAX_BYTES = 2_000_000;

/** Maestro FCT query-document format, independent of XML 1.0 and Virtuoso's namespace.
 * Version 0.8 encodes all allocation counters in base36, including ctr. */
export const VERSION_0_8 = "0.8" as const;

/** Application-wide visual constants. Chart/data strokes are independent. */
export const ICON_STROKE_WIDTH = 1.0;

/** Shared font stack for RDF literal values in the default Record formatter. */
export const MONOSPACE_FONT_FAMILY = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";

/** Maximum UTF-8 bytes of an explicit RDF data UPDATE or authorized bulk Bookmark update. */
export const SPARQL_UPDATE_MAX_BYTES = 2_000_000;

/** Canonical named-graph keys and resolver, re-exported for application-wide use. */
export { GRAPH, resolveGraph, graphRegistry } from "./lib/constants/graphs";
export type { GraphKey } from "./lib/constants/graphs";

/** Maestro FCT query-document format, independent of XML 1.0 and Virtuoso's namespace. */
export const VERSION_0_8 = "0.8" as const;
/** Version 0.9 adds portable auxiliary-definition dependencies. */
export const VERSION_0_9 = "0.9" as const;
/** New documents use the current format; restored documents retain their declared version. */
export const CURRENT_FCT_QUERY_VERSION = VERSION_0_9;

/** Lucide icon names used for RDF datatype column headers. */
export const MAESTRO_DATATYPE_ICONS = {
  text: "letters",
  numeric: "numbers",
  datetime: "calendar-clock",
  date: "calendar",
  time: "clock",
  uri: "link",
  image: "image",
  bnode: "hat-glasses",
} as const;

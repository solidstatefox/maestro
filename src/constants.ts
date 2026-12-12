/** Application-wide constants and the canonical named-graph registry. */
import registry from "../graph/graph-registry.json";

/** Application-wide visual constants. Chart/data strokes are independent. */
export const ICON_STROKE_WIDTH = 1.0;

/** Shared font stack for RDF literal values in the default Record formatter. */
export const MONOSPACE_FONT_FAMILY = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";

/** Maximum UTF-8 bytes of an explicit RDF data UPDATE or authorized bulk Bookmark update. */
export const SPARQL_UPDATE_MAX_BYTES = 2_000_000;

/** Stable graph keys. Graph IRIs are declared only in graph/graph-registry.json. */
export const GRAPH = {
  STATE_MACHINES: "state-machines", STATUS: "status", SHACL_POLICIES: "shacl-policies",
  APPBAR: "appbar", BOOKMARKS: "bookmarks", HISTORY: "history",
  ONTOLOGY_CACHE: "ontology-cache", GRAPHS: "graphs", BUILDER: "builder",
  VOID: "void", OBSERVATIONS: "observations", SERVER_STATUS: "server-status",
  GRAPH_SERVERS: "graph-servers", POLICY_APPROVALS: "policy-approvals",
  ONTOLOGY: "ontology", OTC_TRANSCODERS: "otc-transcoders", KINDS: "kinds",
  TENSOR: "tensor", INDEX: "index",
} as const;
export type GraphKey = typeof GRAPH[keyof typeof GRAPH];
const graphEntries = Object.entries(registry) as Array<[GraphKey, string]>;
const graphTemplates: ReadonlyMap<GraphKey, string> = new Map(graphEntries);
export function resolveGraph(key: GraphKey, base: string): string {
  const template = graphTemplates.get(key);
  if (!template || !/^\{base\}(?:\/|#)/.test(template)) throw new Error(`Missing or invalid graph registry entry: ${key}`);
  if (!/^[a-z][a-z\d+.-]*:[^\s<>"{}|^\`\\]+$/i.test(base)) throw new Error("Invalid personal graph base URI.");
  return template.replace("{base}", base.replace(/\/+$/, ""));
}
export function graphRegistry(): ReadonlyMap<GraphKey, string> { return graphTemplates; }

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

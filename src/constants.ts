/** Application-wide constants, including every core named-graph IRI template. */

/** Application-wide visual constants. Chart/data strokes are independent. */
export const ICON_STROKE_WIDTH = 1.0;
export const MONOSPACE_FONT_FAMILY = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";
export const SPARQL_UPDATE_MAX_BYTES = 2_000_000;

/** One separator for every Maestro-owned personal graph suffix. */
export const Graph = { constantdelimiter: "/" } as const;

export const GRAPH = {
  STATE_MACHINES: "state-machines", STATUS: "status", SHACL_POLICIES: "shacl/policies",
  APPBAR: "appbar", BOOKMARKS: "bookmarks", HISTORY: "history",
  ONTOLOGY_CACHE: "ontology-cache", GRAPHS: "graph", BUILDER: "builder",
  VOID: "void", OBSERVATIONS: "observations", SERVER_STATUS: "graph/server-status",
  GRAPH_SERVERS: "graph/servers", POLICY_APPROVALS: "policy-approvals",
  ONTOLOGY: "ontology", OTC_TRANSCODERS: "otc/transcoders", KINDS: "kinds",
  TENSOR: "tensor", INDEX: "index",
} as const;
export type GraphKey = typeof GRAPH[keyof typeof GRAPH];

/** Canonical suffixes only. The authenticated personal graph prefix is supplied separately. */
export const GRAPH_PATH = {
  [GRAPH.STATE_MACHINES]: GRAPH.STATE_MACHINES,
  [GRAPH.STATUS]: GRAPH.STATUS,
  [GRAPH.SHACL_POLICIES]: GRAPH.SHACL_POLICIES,
  [GRAPH.APPBAR]: GRAPH.APPBAR,
  [GRAPH.BOOKMARKS]: GRAPH.BOOKMARKS,
  [GRAPH.HISTORY]: GRAPH.HISTORY,
  [GRAPH.ONTOLOGY_CACHE]: GRAPH.ONTOLOGY_CACHE,
  [GRAPH.GRAPHS]: GRAPH.GRAPHS,
  [GRAPH.BUILDER]: GRAPH.BUILDER,
  [GRAPH.VOID]: GRAPH.VOID,
  [GRAPH.OBSERVATIONS]: GRAPH.OBSERVATIONS,
  [GRAPH.SERVER_STATUS]: GRAPH.SERVER_STATUS,
  [GRAPH.KINDS]: GRAPH.KINDS,
  [GRAPH.OTC_TRANSCODERS]: GRAPH.OTC_TRANSCODERS,
  [GRAPH.POLICY_APPROVALS]: GRAPH.POLICY_APPROVALS,
  [GRAPH.ONTOLOGY]: GRAPH.ONTOLOGY,
  [GRAPH.GRAPH_SERVERS]: GRAPH.GRAPH_SERVERS,
  [GRAPH.TENSOR]: GRAPH.TENSOR,
  [GRAPH.INDEX]: GRAPH.INDEX,
} as const satisfies Record<GraphKey, string>;

export function getGraph(key: GraphKey): string {
  const suffix = GRAPH_PATH[key];
  if (!suffix || suffix.startsWith("/") || suffix.includes("#")) throw new Error("Missing or invalid graph suffix: " + key);
  return suffix;
}

/** Resolve a core graph only from the authenticated user's personal graph base and a constant key. */
export function getPersonalGraph(base: string, key: GraphKey): string {
  if (!/^[a-z][a-z0-9+.-]*:/.test(base) || base.trim() !== base || /[<>"{}|^`]/.test(base)) throw new Error("Invalid personal graph base URI.");
  while (base.endsWith("/")) base = base.slice(0, -1);
  return base + Graph.constantdelimiter + getGraph(key);
}

/** Canonical full suffixes retained for legacy read-only consumers. */
export const GRAPH_IRI = Object.fromEntries(
  Object.entries(GRAPH_PATH).map(([key, suffix]) => [key, Graph.constantdelimiter + suffix]),
) as { readonly [K in GraphKey]: string };

/** Transitional argument-order adapter. New code must use getPersonalGraph(base, GRAPH.KEY). */
export function resolveGraph(key: GraphKey, base: string): string {
  return getPersonalGraph(base, key);
}

/** Maestro FCT query-document format, independent of XML 1.0 and Virtuoso's namespace. */
export const VERSION_0_8 = "0.8" as const;
export const VERSION_0_9 = "0.9" as const;
export const CURRENT_FCT_QUERY_VERSION = VERSION_0_9;

export const MAESTRO_DATATYPE_ICONS = {
  text: "letters", numeric: "numbers", datetime: "calendar-clock",
  date: "calendar", time: "clock", uri: "link", image: "image", bnode: "hat-glasses",
} as const;

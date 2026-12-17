/** Application-wide constants, including every core named-graph IRI template. */

/** Application-wide visual constants. Chart/data strokes are independent. */
export const ICON_STROKE_WIDTH = 1.0;
export const MONOSPACE_FONT_FAMILY = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";
export const SPARQL_UPDATE_MAX_BYTES = 2_000_000;

/** One separator for every Maestro-owned personal graph suffix. */
export const Graph = { constantdelimiter: "/" } as const;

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

/** Canonical suffixes. A single delimiter is applied by getPersonalGraph(). */
export const GRAPH_PATH = {
  [GRAPH.STATE_MACHINES]: "state-machines",
  [GRAPH.STATUS]: "status",
  [GRAPH.SHACL_POLICIES]: "shacl/policies",
  [GRAPH.APPBAR]: "appbar",
  [GRAPH.BOOKMARKS]: "bookmarks",
  [GRAPH.HISTORY]: "history",
  [GRAPH.ONTOLOGY_CACHE]: "ontology-cache",
  [GRAPH.GRAPHS]: "graph",
  [GRAPH.BUILDER]: "builder",
  [GRAPH.VOID]: "void",
  [GRAPH.OBSERVATIONS]: "observations",
  [GRAPH.SERVER_STATUS]: "graph/server-status",
  [GRAPH.KINDS]: "kinds",
  [GRAPH.OTC_TRANSCODERS]: "otc/transcoders",
  [GRAPH.POLICY_APPROVALS]: "policy-approvals",
  [GRAPH.ONTOLOGY]: "ontology",
  [GRAPH.GRAPH_SERVERS]: "graph/servers",
  [GRAPH.TENSOR]: "tensor",
  [GRAPH.INDEX]: "index",
} as const satisfies Record<GraphKey, string>;

export function getGraph(key: GraphKey): string {
  const suffix = GRAPH_PATH[key];
  if (!suffix || suffix.startsWith("/") || suffix.includes("#")) throw new Error("Missing or invalid graph suffix: " + key);
  return suffix;
}

/** Compose a Maestro-owned named graph from the authenticated personal graph base and a constant key. */
export function getPersonalGraph(base: string, key: GraphKey): string {
  if (!/^[a-z][a-z0-9+.-]*:/.test(base) || base.trim() !== base || /[<>"{}|^`]/.test(base)) {
    throw new Error("Invalid personal graph base URI.");
  }
  while (base.endsWith("/")) base = base.slice(0, -1);
  return base + Graph.constantdelimiter + getGraph(key);
}
export const getStateMachinesGraph = (base: string) => getPersonalGraph(base, GRAPH.STATE_MACHINES);
export const getStatusGraph = (base: string) => getPersonalGraph(base, GRAPH.STATUS);
export const getShaclPoliciesGraph = (base: string) => getPersonalGraph(base, GRAPH.SHACL_POLICIES);
export const getAppbarGraph = (base: string) => getPersonalGraph(base, GRAPH.APPBAR);
export const getBookmarksGraph = (base: string) => getPersonalGraph(base, GRAPH.BOOKMARKS);
export const getHistoryGraph = (base: string) => getPersonalGraph(base, GRAPH.HISTORY);
export const getOntologyCacheGraph = (base: string) => getPersonalGraph(base, GRAPH.ONTOLOGY_CACHE);
export const getGraphsGraph = (base: string) => getPersonalGraph(base, GRAPH.GRAPHS);
export const getBuilderGraph = (base: string) => getPersonalGraph(base, GRAPH.BUILDER);
export const getVoidGraph = (base: string) => getPersonalGraph(base, GRAPH.VOID);
export const getObservationsGraph = (base: string) => getPersonalGraph(base, GRAPH.OBSERVATIONS);
export const getServerStatusGraph = (base: string) => getPersonalGraph(base, GRAPH.SERVER_STATUS);
export const getGraphServersGraph = (base: string) => getPersonalGraph(base, GRAPH.GRAPH_SERVERS);
export const getPolicyApprovalsGraph = (base: string) => getPersonalGraph(base, GRAPH.POLICY_APPROVALS);
export const getOntologyGraph = (base: string) => getPersonalGraph(base, GRAPH.ONTOLOGY);
export const getOtcTranscodersGraph = (base: string) => getPersonalGraph(base, GRAPH.OTC_TRANSCODERS);
export const getKindsGraph = (base: string) => getPersonalGraph(base, GRAPH.KINDS);
export const getTensorGraph = (base: string) => getPersonalGraph(base, GRAPH.TENSOR);
export const getIndexGraph = (base: string) => getPersonalGraph(base, GRAPH.INDEX);
/** Maestro FCT query-document format, independent of XML 1.0 and Virtuoso's namespace. */
export const VERSION_0_8 = "0.8" as const;
export const VERSION_0_9 = "0.9" as const;
export const CURRENT_FCT_QUERY_VERSION = VERSION_0_9;

export const MAESTRO_DATATYPE_ICONS = {
  text: "letters", numeric: "numbers", datetime: "calendar-clock",
  date: "calendar", time: "clock", uri: "link", image: "image", bnode: "hat-glasses",
} as const;

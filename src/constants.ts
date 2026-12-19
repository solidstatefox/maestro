/** Application-wide constants, including every core named-graph IRI template. */

/** Application-wide visual constants. Chart/data strokes are independent. */
export const ICON_STROKE_WIDTH = 1.0;
export const MONOSPACE_FONT_FAMILY = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";
export const SPARQL_UPDATE_MAX_BYTES = 2_000_000;
/** Writable instance-local scratch directory for generated graph archives and SHA-256 manifests. */
export const GRAPH_SEED_RUNTIME_DIRECTORY = "/tmp/maestro/graph";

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

/** Canonical graph IRI templates: core graph identity is TypeScript-owned. */
export const GRAPH_IRI = {
  [GRAPH.STATE_MACHINES]: "{base}/state-machines",
  [GRAPH.STATUS]: "{base}/status",
  [GRAPH.SHACL_POLICIES]: "{base}/shacl/policies",
  [GRAPH.APPBAR]: "{base}/appbar",
  [GRAPH.BOOKMARKS]: "{base}#bookmarks",
  [GRAPH.HISTORY]: "{base}#history",
  [GRAPH.ONTOLOGY_CACHE]: "{base}/ontology-cache",
  [GRAPH.GRAPHS]: "{base}/graph",
  [GRAPH.BUILDER]: "{base}/builder",
  [GRAPH.VOID]: "{base}/void",
  [GRAPH.OBSERVATIONS]: "{base}/observations",
  [GRAPH.SERVER_STATUS]: "{base}/graph/server-status",
  [GRAPH.KINDS]: "{base}/kinds",
  [GRAPH.OTC_TRANSCODERS]: "{base}/otc/transcoders",
  [GRAPH.POLICY_APPROVALS]: "{base}#policy-approvals",
  [GRAPH.ONTOLOGY]: "{base}/ontology",
  [GRAPH.GRAPH_SERVERS]: "{base}/graph/servers",
  [GRAPH.TENSOR]: "{base}/tensor",
  [GRAPH.INDEX]: "{base}/index",
} as const satisfies Record<GraphKey, string>;

export function resolveGraph(key: GraphKey, base: string): string {
  const template = GRAPH_IRI[key];
  if (!template || !/^\{base\}(?:\/|#)/.test(template)) throw new Error(`Missing or invalid graph IRI template: ${key}`);
  if (!/^[a-z][a-z\d+.-]*:[^\s<>"{}|^\`\\]+$/i.test(base)) throw new Error("Invalid personal graph base URI.");
  return template.replace("{base}", base.replace(/\/+$/, ""));
}

/** Seven independently provisioned RDF Sink destinations and their deterministic archive names. */
export const GRAPH_SEED_SINKS = [
  { graph: GRAPH.BUILDER, folder: "maestro-builder-rdf-sink", archive: "builder.tar.gz" },
  { graph: GRAPH.GRAPHS, folder: "maestro-graphs-rdf-sink", archive: "graphs.tar.gz" },
  { graph: GRAPH.ONTOLOGY_CACHE, folder: "maestro-ontology-cache-rdf-sink", archive: "ontology-cache.tar.gz" },
  { graph: GRAPH.OTC_TRANSCODERS, folder: "maestro-otc-transcoders-rdf-sink", archive: "otc-transcoders.tar.gz" },
  { graph: GRAPH.SHACL_POLICIES, folder: "maestro-shacl-policies-rdf-sink", archive: "shacl-policies.tar.gz" },
  { graph: GRAPH.STATE_MACHINES, folder: "maestro-state-machines-rdf-sink", archive: "state-machines.tar.gz" },
  { graph: GRAPH.TENSOR, folder: "maestro-tensor-rdf-sink", archive: "tensor.tar.gz" },
] as const;
export type GraphSeedGraphKey = typeof GRAPH_SEED_SINKS[number]["graph"];

export const ODS_BRIEFCASE_API_PATH = "/ods/api/";
export const ODS_BRIEFCASE_HOME_PATH = "/DAV/home";
export const WEBDAV_RDF_GRAPH_PROPERTY = "virt:rdf_graph";
export const WEBDAV_RDF_SPONGER_PROPERTY = "virt:rdf_sponger";
export const WEBDAV_RDF_SPONGER_OFF = "off";
export const WEBDAV_RDF_SINK_FOLDER_TYPE = "RDF Upload Folder";
export const WEBDAV_METHODS = ["OPTIONS", "PROPFIND", "PROPPATCH", "MKCOL", "GET", "HEAD", "PUT", "DELETE", "MOVE", "COPY"] as const;
export const GRAPH_SEED_ARCHIVE_CONTENT_TYPE = "application/gzip";
export const GRAPH_SEED_DIGEST_HEADER = "X-Maestro-Graph-Digest";
export const GRAPH_SEED_ETAG_PREFIX = "sha256-";

/** Maestro FCT query-document format, independent of XML 1.0 and Virtuoso's namespace. */
export const VERSION_0_8 = "0.8" as const;
export const VERSION_0_9 = "0.9" as const;
export const CURRENT_FCT_QUERY_VERSION = VERSION_0_9;

export const MAESTRO_DATATYPE_ICONS = {
  text: "letters", numeric: "numbers", datetime: "calendar-clock",
  date: "calendar", time: "clock", uri: "link", image: "image", bnode: "hat-glasses",
} as const;

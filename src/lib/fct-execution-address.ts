/** Shared, transport-independent meaning of FCT's graph@endpoint address.
 * The endpoint here is the server executing the query, NOT an RDF SERVICE
 * target appearing somewhere inside its generated SPARQL. */
export type FctExecutionAddress = { graph: string; endpoint: string };

export function parseFctExecutionAddress(addr: string): FctExecutionAddress | null {
  const match = /^(.*?)@(https?:\/\/\S+)$/i.exec(addr.trim());
  if (!match) return null;
  try {
    const url = new URL(match[2]);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    return { graph: match[1], endpoint: match[2] };
  } catch { return null; }
}

export function requireFctExecutionAddress(addr: string): FctExecutionAddress {
  const parsed = parseFctExecutionAddress(addr);
  if (!parsed) throw new Error('Expected an FCT execution address in "graph@https://server/sparql" form.');
  return parsed;
}

/** Central update used whenever a derived query changes its execution target.
 * Omitted components are intentionally preserved. */
export function updateFctExecutionAddress(current: string, change: Partial<FctExecutionAddress>): string {
  const previous = requireFctExecutionAddress(current);
  const graph = change.graph ?? previous.graph;
  const endpoint = change.endpoint ?? previous.endpoint;
  requireFctExecutionAddress(`${graph}@${endpoint}`);
  return `${graph}@${endpoint}`;
}

const SPARQL_QUERY_PROPERTY = "gttp://ggg.maestro.ecosys/ns/maestro#sparqlQuery";
const DEFAULT_GRAPH_PROPERTY = "http://www.w3.org/ns/sparql-service-description#defaultGraph";
export type SparqlHydraInterface = {
  template: string;
  mappings: Array<{ variable: string; property: string; required: boolean }>;
};
export type SparqlHydraEndpoint = {
  url: string;
  editorUrl?: string;
  urlParameters?: SparqlHydraInterface;
  editorUrlParameters?: SparqlHydraInterface;
};

/** Build a URL from the selected interface's own Hydra mapping. */
function sparqlCodeUrl(
  executionAddr: string | undefined,
  query: string,
  endpointMetadata: SparqlHydraEndpoint | undefined,
  interfaceKind: "endpoint" | "editor",
  dispatchedRequestUrl?: string,
): string | null {
  if (!executionAddr || !query.trim() || !endpointMetadata) return null;
  const parsed = parseFctExecutionAddress(executionAddr);
  if (!parsed) return null;
  const parameters = interfaceKind === "editor" ? endpointMetadata.editorUrlParameters : endpointMetadata.urlParameters;
  if (!parameters) return null;
  const queryMapping = parameters.mappings.find(mapping => mapping.property === SPARQL_QUERY_PROPERTY);
  if (!queryMapping) return null;
  const base = parameters.template.split("{?")[0];
  let url: URL;
  try { url = new URL(base); } catch { return null; }
  if (interfaceKind === "endpoint" && dispatchedRequestUrl) {
    try {
      const dispatched = new URL(dispatchedRequestUrl);
      const endpoint = new URL(parsed.endpoint);
      if (dispatched.origin === endpoint.origin && dispatched.pathname === endpoint.pathname) {
        for (const [name, value] of dispatched.searchParams) {
          if (name !== queryMapping.variable && !parameters.mappings.some(mapping => mapping.variable === name &&
              (mapping.property === SPARQL_QUERY_PROPERTY || mapping.property === DEFAULT_GRAPH_PROPERTY))) {
            url.searchParams.set(name, value);
          }
        }
      }
    } catch { /* Ignore an unavailable request trace. */ }
  }
  for (const mapping of parameters.mappings) {
    if (mapping.property === SPARQL_QUERY_PROPERTY) url.searchParams.set(mapping.variable, query);
    else if (mapping.property === DEFAULT_GRAPH_PROPERTY && parsed.graph && parsed.graph !== "$ALL$")
      url.searchParams.set(mapping.variable, parsed.graph);
  }
  url.hash = "";
  return url.toString();
}

/** Open the selected Graph Server's interactive editor, without executing. */
export function sparqlEditorUrl(
  executionAddr: string | undefined, query: string, endpointMetadata?: SparqlHydraEndpoint,
): string | null {
  return sparqlCodeUrl(executionAddr, query, endpointMetadata, "editor");
}

/** Construct the endpoint's Hydra-described GET representation of direct execution. */
export function sparqlResultsUrl(
  executionAddr: string | undefined, query: string, endpointMetadata?: SparqlHydraEndpoint,
  dispatchedRequestUrl?: string,
): string | null {
  return sparqlCodeUrl(executionAddr, query, endpointMetadata, "endpoint", dispatchedRequestUrl);
}

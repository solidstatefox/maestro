
import type { SparqlTransport } from "./app-lifecycle/foreground-sparql";
import { attributedSparqlFetch } from "@/lib/sparql-request-attribution";

/** Graph server metadata via the one SPARQL endpoint; no server-specific API route. */
type Binding = { value?: string };
type SparqlResults = {
  results?: {
    bindings?: Record<string, Binding>[];
  };
};

export type GraphServerSoftware = {
  product: string;
  version: string;
  buildDate: string;
};

const select = async (
  endpoint: string,
  query: string,
  signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
): Promise<SparqlResults> => {
  const response = await transport("/proxy/api/sparql", {
    method: "POST",
    headers: {
      "x-maestro-debug-source": "urn:maestro:component:GraphServerMetadata",
      "x-maestro-debug-component": "GraphServerMetadata",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      addr: `@${endpoint}`,
      query,
    }),
    signal,
  });

  if (!response.ok) {
    throw new Error(`SPARQL HTTP ${response.status}`);
  }

  return await response.json() as SparqlResults;
};

export async function graphServerSoftware(
  endpoint: string,
  signal?: AbortSignal,
  transport: SparqlTransport = attributedSparqlFetch,
): Promise<GraphServerSoftware> {
  const query = `PREFIX bif: <bif:>
SELECT
  (bif:sys_stat('st_dbms_name') AS ?product)
  (bif:sys_stat('st_dbms_ver') AS ?version)
  (bif:sys_stat('st_build_date') AS ?buildDate)
WHERE {}
LIMIT 1`;

  const row = (await select(endpoint, query, signal, transport))
    .results?.bindings?.[0];

  return {
    product: row?.product?.value ?? "Unknown",
    version: row?.version?.value ?? "",
    buildDate: row?.buildDate?.value ?? "",
  };
}

export async function graphServerDescription(
  endpoint: string,
  signal?: AbortSignal,
): Promise<string> {
  const iri = `<${endpoint.replace(/[<>]/g, "")}>`;

  const query = `SELECT DISTINCT ?description WHERE {
    { ?dataset <http://rdfs.org/ns/void#sparqlEndpoint> ${iri} . ?dataset ?p ?description . }
    UNION { ?service <http://www.w3.org/ns/sparql-service-description#endpoint> ${iri} . ?service ?p ?description . }
    UNION { ${iri} ?p ?description . }
    VALUES ?p {
      <http://purl.org/dc/terms/description>
      <https://schema.org/description>
      <http://www.w3.org/2000/01/rdf-schema#comment>
    }
    FILTER(
      isLiteral(?description) &&
      (LANG(?description) = "" || LANGMATCHES(LANG(?description), "en"))
    )
  } LIMIT 5`;

  const rows = (await select(endpoint, query, signal)).results?.bindings ?? [];
  const values = rows
    .map(row => row.description?.value?.trim() ?? "")
    .filter(Boolean);

  return (
    values.find(value => value.length >= 24) ??
    values[0] ??
    ""
  ).slice(0, 320);
}

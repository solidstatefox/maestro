// TODO(MAESTRO-POLICY-OUTLIER-RECORD-SERVICES): Revisit service-operation discovery separately; its endpoint/operation contract is not generic provider lookup.
import { createSparqlBuilder } from "./sparql-builder";

/** Build bounded RDF service discovery SELECTs for the generic SPARQL gateway.
 * No service/operation execution takes place here. The gateway remains the
 * authority for endpoint authorization, query limits and read-only execution.
 */
const SVC = "gttp://ggg.maestro.ecosys/ns/service#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const SH = "http://www.w3.org/ns/shacl#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";

export const MAX_RECORD_SERVICE_QUERY_LENGTH = 8_000;

export function safeRecordServiceIri(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 2048 &&
    /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(value);
}

export function buildRecordServiceDiscoveryQueries(graph: string, types: string[]): string[] {
  if (!safeRecordServiceIri(graph)) throw new Error("Invalid personal policy graph address.");
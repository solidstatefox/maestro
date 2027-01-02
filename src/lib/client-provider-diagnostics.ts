"use client";
// TODO(MAESTRO-POLICY-OUTLIER-DIAGNOSTICS): Revisit diagnostics-specific registry integration separately; preserve conformance inspection behavior.
import { GRAPH, resolveGraph } from "@/constants";
/** Read-only provider and policy diagnostic inventory. Personal RDF is the
 * authority. A missing SHACL ValidationReport is inconclusive (amber), never
 * inferred as passing from approval, presence or type alone. */
import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { createSparqlBuilder } from "@/lib/sparql-builder";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const SH = "http://www.w3.org/ns/shacl#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
export type ProviderDiagnostic = {
  uri: string; name: string; component: string; category: "Policies" | "mui:Providers";
  validation: "pass" | "fail" | "unknown";
};
const diagnosticsCache = new Map<string, Map<string, ProviderDiagnostic[]>>();
const DIAGNOSTICS_CACHE_SCOPES = 20;
export async function readClientProviderDiagnostics(uris: string[], signal?: AbortSignal, scopeKey = ""): Promise<ProviderDiagnostic[]> {
  const requested = [...new Set(uris)].filter(uri => uri.length > 0 && uri.length <= 4096 && /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(uri)).slice(0, 500);
  if (!requested.length) return [];
  let scope = diagnosticsCache.get(scopeKey);
  if (!scope) {
    scope = new Map<string, ProviderDiagnostic[]>();
    diagnosticsCache.set(scopeKey, scope);
    while (diagnosticsCache.size > DIAGNOSTICS_CACHE_SCOPES) diagnosticsCache.delete(diagnosticsCache.keys().next().value!);
  }
  const missing = requested.filter(uri => !scope!.has(uri));
  if (missing.length) {
  const ctx = await personalContext();
  const graph = `${resolveGraph(GRAPH.SHACL_POLICIES, ctx.base)}`, otcGraph = `${resolveGraph(GRAPH.OTC_TRANSCODERS, ctx.base)}`, approvalGraph = `${resolveGraph(GRAPH.POLICY_APPROVALS, ctx.base)}`;
  // Provider definitions are seeded in both the SHACL policy graph and the
  // OTC provider graph; curators are also providers via their ontology class.
  // SHACL ValidationReport is not automatically persisted by a validator.
  // Without an explicit report scoped to this focus, use amber, not green.
  const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?uri","?label","?kind","?component","?conforms"],
    prefixes:[{prefix:"mui",iri:MUI},{prefix:"sh",iri:SH},{prefix:"rdf",iri:RDF},{prefix:"rdfs",iri:RDFS}],
    where:[
      `VALUES ?uri { ${missing.map(uri => `<${uri}>`).join(" ")} }`,
      `{
        GRAPH <${graph}> {
          { ?uri a mui:Provider . BIND("mui:Providers" AS ?kind) }
          UNION { ?uri a mui:CurationProvider . BIND("mui:Providers" AS ?kind) }
          UNION { ?uri a mui:ClassPolicy . BIND("Policies" AS ?kind) }
          OPTIONAL { ?uri rdfs:label ?label }
        }
      } UNION {
        GRAPH <${otcGraph}> {
          ?uri a mui:Provider .
          BIND("mui:Providers" AS ?kind)
          OPTIONAL { ?uri rdfs:label ?label }
        }
      }`,
      `OPTIONAL { GRAPH <${graph}> {
        ?report a sh:ValidationReport ; sh:conforms ?conforms .
        { ?report sh:focusNode ?uri }
        UNION { ?report sh:result/sh:focusNode ?uri }
      } }`,
      `OPTIONAL { GRAPH <${approvalGraph}> { ?uri mui:lastRequestComponent ?component } }`,
    ],orderBy:["?kind","?label","?uri"],limit:500});
  const rows=await selectPersonal(query,ctx,signal,"client-provider-diagnostics:readClientProviderDiagnostics","view",{tab:"personal",ribbon:"session"});

  const result = new Map<string, ProviderDiagnostic>();
  for (const row of rows) {
    const uri = row.uri?.value ?? "";
    if (!uri) continue;
    const category = row.kind?.value === "Policies" ? "Policies" : "mui:Providers";
    const key = `${category}|${uri}`;
    const existing = result.get(key);
    const conforms = row.conforms?.value;
    const validation: ProviderDiagnostic["validation"] = conforms === "false" || conforms === "0" ? "fail"
      : conforms === "true" || conforms === "1" ? "pass" : "unknown";
    result.set(key, {
      uri, category,
      name: row.label?.value ?? existing?.name ?? uri.slice(uri.lastIndexOf("/") + 1),
      component: row.component?.value ?? existing?.component ?? "Current query",
      validation: validation === "unknown" ? existing?.validation ?? "unknown" : validation,
    });
  }
  if (signal?.aborted) throw new DOMException("Provider diagnostics read was aborted.", "AbortError");
  const byUri = new Map<string, ProviderDiagnostic[]>();
  for (const entry of result.values()) {
    const entries = byUri.get(entry.uri) ?? [];
    entries.push(entry);
    byUri.set(entry.uri, entries);
  }
  for (const uri of missing) scope!.set(uri, byUri.get(uri) ?? []);
  }
  return requested.flatMap(uri => scope!.get(uri) ?? []);
}

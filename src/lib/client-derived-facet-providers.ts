"use client";
import { GRAPH, resolveGraph } from "@/constants";
/** RDF/SHACL-discovered, effective-approval-gated regex facet derivations. */
import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { createSparqlBuilder } from "@/lib/sparql-builder";
import { readClientPolicyApprovals } from "@/lib/client-policy-approvals";
import type { MaestroQueryScope } from "./app-lifecycle/query-view-ownership";
import { digestSessionSignal } from "./client-digest-session";
import type { DerivedRegexField } from "@/lib/fct-derived-facets";
import { isProviderIconName } from "@/components/ui/provider-icon";
import { personalShaclCacheScope } from "@/lib/shacl-prepared-cache";
import { getOrLoadPolicyRegistry } from "@/lib/policy-registry";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const SH = "http://www.w3.org/ns/shacl#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const validIri = (value:string) => /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(value);

export async function discoverApprovedRegexDerivations(property: string,
  signal: AbortSignal, scope: MaestroQueryScope): Promise<DerivedRegexField[]> {
  signal.throwIfAborted();
  if (!validIri(property)) throw new Error("Invalid spawning facet IRI.");
  const ctx = await personalContext();
  const sessionSignal = digestSessionSignal(ctx.session,signal);
  sessionSignal.throwIfAborted();
  const identity = JSON.stringify([personalShaclCacheScope(ctx),ctx.base,scope,property]);
  const rows = await getOrLoadPolicyRegistry("query", identity, "derived-facet-provider-rows", async sharedSignal => {
    const sessionSignal = digestSessionSignal(ctx.session, sharedSignal);
    sessionSignal.throwIfAborted();
    const graph = `${resolveGraph(GRAPH.SHACL_POLICIES, ctx.base)}`;
    const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,
      projections:["?provider","?providerLabel","?icon","?pattern","?splitPattern","?sourceValuePredicate","?resultIri","?fieldLabel","?capture"],
      prefixes:[{prefix:"mui",iri:MUI},{prefix:"sh",iri:SH},{prefix:"rdf",iri:RDF},{prefix:"rdfs",iri:RDFS}],
      where:[`GRAPH <${graph}> {
        ?provider a mui:Provider ; mui:icon ?icon ; mui:accepts ?shape ; mui:derivedField ?field .
        OPTIONAL { ?provider rdfs:label ?providerLabel }
        OPTIONAL { ?provider mui:sourcePattern ?pattern }
        OPTIONAL { ?provider mui:splitPattern ?splitPattern }
        OPTIONAL { ?provider mui:sourceValuePredicate ?sourceValuePredicate }
        ?shape a mui:InputShape .
        { ?shape sh:property/sh:path <${property}> }
        UNION { ?shape sh:or/rdf:rest*/rdf:first/sh:property/sh:path <${property}> }
        ?field mui:resultPredicate ?resultIri ; rdfs:label ?fieldLabel .
        OPTIONAL { ?field mui:capture ?capture }
      }`],orderBy:["?provider","?capture"],limit:100});
    return selectPersonal(query,ctx,sessionSignal,"client-derived-facet-providers:discoverApprovedRegexDerivations","view",scope);
  }, sessionSignal, "providers");
  sessionSignal.throwIfAborted();
  const candidates = [...new Set(rows.filter(row => isProviderIconName(row.icon?.value)).map(row => row.provider?.value || "").filter(validIri))];
  if (!candidates.length) return [];
  // Approval is deliberately re-read on every access; cached candidates never
  // preserve a revoked provider's eligibility.
  const approved = new Set((await readClientPolicyApprovals(candidates, sessionSignal, "DerivedFacetProviderApproval", scope))
    .filter(status => status.status === "Approved").map(status => status.uri));
  sessionSignal.throwIfAborted();
  const fields: DerivedRegexField[] = [];
  for (const row of rows) {
    if (!approved.has(row.provider?.value || "") || !isProviderIconName(row.icon?.value)) continue;
    const iri=row.resultIri?.value || "", label=row.fieldLabel?.value || "",
      pattern=row.pattern?.value || "", capture=row.capture?.value || "";
    const splitPattern = row.splitPattern?.value || "";
    const sourceValuePredicate = row.sourceValuePredicate?.value || "";
    if (!validIri(iri) || !label.trim() || (sourceValuePredicate && !validIri(sourceValuePredicate))) continue;
    const metadata = {iri, label, providerUri:row.provider?.value || "", providerLabel:row.providerLabel?.value || "Derived fields", providerIcon: row.icon.value, ...(sourceValuePredicate ? {sourceValuePredicate} : {})};
    if (splitPattern && splitPattern.length <= 2000 && !pattern) fields.push({...metadata, mode:"split", splitPattern});
    else if (pattern && pattern.length <= 2000 && /^[1-9]$/.test(capture)) fields.push({...metadata, mode:"regex", pattern, capture});
  }
  return [...new Map(fields.map(field => [field.iri,field] as const)).values()];
}

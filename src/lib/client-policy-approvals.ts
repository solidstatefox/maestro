"use client";
import { GRAPH, resolveGraph } from "@/constants";

import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { createSparqlBuilder } from "@/lib/sparql-builder";
import type { MaestroQueryScope } from "./app-lifecycle/query-view-ownership";
import type { ProviderKind } from "@/lib/provider-catalog-xslt";
import { getOrLoadPerspectiveDiscovery } from "@/lib/perspective-discovery-cache";
import { personalShaclCacheScope } from "@/lib/shacl-prepared-cache";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const validIri = (value: string) => value.length > 0 && value.length <= 4096 && /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(value);
export type ClientApproval = {uri:string;status:"Approved"|"Pending"|null;category:"Policy"|"Provider"|null;providerKind?:ProviderKind|null};

/** Effective approvals are read from the authoritative RDF status graph.
 * A provider is Approved by a direct status assertion OR a version-matched
 * grant from any currently Approved curator. No inferred triples are written.
 * This lookup is browser-side; graph-server ACLs enforce protected writes. */
export async function readClientPolicyApprovals(uris: string[], signal?: AbortSignal, requestSource = "ProviderApprovalLookup", scope?: MaestroQueryScope, operationClockId?: string, onQuery?: (query: string) => void): Promise<ClientApproval[]> {
  const distinct = [...new Set(uris)];
  if (distinct.some(uri => !validIri(uri)) || distinct.length > 500) throw new Error("Invalid policy identifiers.");
  if (!distinct.length) return [];
  const ctx = await personalContext();
  const shapes = `${resolveGraph(GRAPH.SHACL_POLICIES, ctx.base)}`, otc = `${resolveGraph(GRAPH.OTC_TRANSCODERS, ctx.base)}`, status = `${resolveGraph(GRAPH.STATUS, ctx.base)}`;
  const cacheScope = personalShaclCacheScope(ctx);
  const output = new Map<string,ClientApproval>();
  for (let offset = 0; offset < distinct.length; offset += 20) {
    const batch = distinct.slice(offset,offset+20);
    const flags = [
      [shapes,"Provider","isProvider"], [shapes,"FacetProvider","isFacetProvider"], [otc,"Provider","isOtcProvider"],
      [shapes,"CurationProvider","isCurator"], [shapes,"ClassPolicy","isClassPolicy"],
      [shapes,"KindProvider","isKinds"], [shapes,"StateMachineProvider","isFsm"],
    ].map(([graph,type,flag])=>`{ GRAPH <${graph}> { ?policy a <${MUI}${type}> } BIND("${flag}" AS ?flag) }`);
    const widgets = [
      [shapes,"FacetWidget","isFacet"], [shapes,"PerspectiveWidget","isPerspective"],
      [shapes,"RecordViewerWidget","isFormat"], [otc,"RdfTranscoderWidget","isTranscoder"],
    ].map(([graph,type,flag])=>`{ GRAPH <${graph}> { ?policy <${MUI}widget> ?widget . ?widget a <${MUI}${type}> } BIND("${flag}" AS ?flag) }`);
    // Positive facts, not a wide Cartesian product of OPTIONAL joins.
    // Every branch remains correlated to the requested VALUES policy.
    const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,
      projections:["?policy","?assertion","?flag"],where:[
        `VALUES ?policy { ${batch.map(uri=>`<${uri}>`).join(" ")} }`,
        `{ { GRAPH <${status}> { ?policy <${MUI}status> ?assertion } }
          UNION ${flags.join(" UNION ")}
          UNION ${widgets.join(" UNION ")}
          UNION {
            GRAPH <${shapes}> {
              ?curator a <${MUI}CurationProvider> ; <${MUI}widget>/<${RDF}rest>*/<${RDF}first> ?policy .
            }
            { { GRAPH <${shapes}> { ?policy <${MUI}implementationDigest> ?currentDigest } }
              UNION { GRAPH <${otc}> { ?policy <${MUI}implementationDigest> ?currentDigest } } }
            GRAPH <${status}> {
              ?curator <${MUI}status> <${MUI}Approved> ; <${MUI}approvedDigest> ?grant .
              ?grant <${MUI}forProvider> ?policy ; <${MUI}implementationDigest> ?currentDigest .
            }
            BIND("curated" AS ?flag)
          } }`,
      ]});
    const rows = await getOrLoadPerspectiveDiscovery(`approvals:${cacheScope}:${batch.slice().sort().join("|")}`,60_000,
      sharedSignal=>{
        onQuery?.(query);
        return selectPersonal(query,ctx,sharedSignal,requestSource,"view",scope ?? {tab:"personal",ribbon:"session"},undefined,undefined,operationClockId);
      },signal);
    for (const uri of batch) {
      const matches = rows.filter(row => row.policy?.value===uri);
      const present = (key:string) => matches.some(row => row.flag?.value === key);
      const provider = present("isProvider") || present("isFacetProvider") || present("isOtcProvider");
      const providerKind:ProviderKind|null = present("isClassPolicy")?"policies"
        :present("isCurator")?"curators":present("isKinds")?"kinds"
        :present("isFsm")?"fsm-providers":present("isFacet")?"facet-widgets"
        :present("isPerspective")?"perspectives":present("isFormat")?"formats"
        :present("isTranscoder")?"transcoders":null;
      const known = provider || present("isCurator") || present("isClassPolicy");
      const explicit = matches.some(row=>row.assertion?.value === `${MUI}Approved`);
      const inherited = provider && !present("isCurator") && present("curated");
      output.set(uri,{uri,status: !known?null:explicit||inherited?"Approved":"Pending",
        category: !known?null:present("isClassPolicy")?"Policy":"Provider",providerKind});
    }
  }
  return distinct.map(uri=>output.get(uri) ?? {uri,status:null,category:null});
}


/** Read explicit script grants from the personal Status graph. A grant is
 * effective only for the exact provider implementation digest that was
 * reviewed; a changed implementation therefore requires a fresh grant. */
export async function readClientProviderScriptPermissions(
  uris: string[], signal?: AbortSignal, scope?: MaestroQueryScope,
): Promise<Map<string,boolean>> {
  const distinct=[...new Set(uris)];
  if(distinct.length>500||distinct.some(uri=>!validIri(uri)))throw new Error("Invalid provider identifiers.");
  const output=new Map<string,boolean>();
  if(!distinct.length)return output;
  const ctx=await personalContext();
  const shapes=resolveGraph(GRAPH.SHACL_POLICIES,ctx.base);
  const otc=resolveGraph(GRAPH.OTC_TRANSCODERS,ctx.base);
  const status=resolveGraph(GRAPH.STATUS,ctx.base);
  const values=distinct.map(uri=>`<${uri}>`).join(" ");
  const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,
    projections:["?provider","?digest","?allowed","?grantDigest"],
    prefixes:[{prefix:"mui",iri:MUI}],where:[
      `VALUES ?provider { ${values} }`,
      `{ GRAPH <${shapes}> { ?provider mui:implementationDigest ?digest } }
       UNION { GRAPH <${otc}> { ?provider mui:implementationDigest ?digest } }`,
      `OPTIONAL { GRAPH <${status}> {
        ?provider mui:allowScript ?allowed .
        OPTIONAL { ?provider mui:implementationDigest ?grantDigest }
      } }`,
    ]});
  const rows=await selectPersonal(query,ctx,signal,"ProviderScriptPermissionLookup","view",scope??{tab:"personal",ribbon:"session"});
  for(const uri of distinct){
    const matches=rows.filter(row=>row.provider?.value===uri);
    const digests=[...new Set(matches.map(row=>row.digest?.value).filter((value):value is string=>!!value))];
    const granted=digests.length===1&&matches.some(row=>
      (row.allowed?.value==="true"||row.allowed?.value==="1")&&row.grantDigest?.value===digests[0]);
    output.set(uri,granted);
  }
  return output;
}

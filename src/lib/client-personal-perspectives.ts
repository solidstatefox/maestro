"use client";
import { GRAPH, resolveGraph } from "@/constants";
import { fctQueryIriContext } from "@/lib/fct-iri";
import { maestroQueryFetch } from "@/lib/client-query-cache";

import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { readClientPolicyApprovals } from "@/lib/client-policy-approvals";
import type { PersonalPerspectiveKind } from "@/lib/personal-perspective-ids";
import { isClientQueryBookmarked, writeClientProviderDiscovery } from "@/lib/client-provider-provenance";
import { UI_COMPONENT } from "@/lib/maestro-ui-component-ids";
import { personalShaclCacheScope } from "@/lib/shacl-prepared-cache";
import { getOrLoadPolicyRegistry } from "@/lib/policy-registry";
import { canonicalQueryIdentityXml } from "@/lib/query-identity";
import { createSparqlBuilder } from "@/lib/sparql-builder";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const SH = "http://www.w3.org/ns/shacl#";
const safe = (v: string) => v.length < 4096 && /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(v);
function queryClassIris(classes: readonly string[], queryXml: string): string[] {
  const curies = fctQueryIriContext(queryXml);
  return [...new Set(classes.map(value => curies.expand(value.trim())).filter(safe))].slice(0,100);
}

export type ClientPerspective = { uri: string; kind: PersonalPerspectiveKind; label: string };

/** Follow the cached ontology as ordinary, bounded one-hop graph reads.
 * Virtuoso cannot reliably evaluate ?class rdfs:subClassOf+ ?target when
 * neither endpoint of the transitive path has a fixed start (TR... error).
 * All reads remain on the user's ODS personal /sparql transport. */
async function acceptedPerspectiveClasses(
  ctx: Awaited<ReturnType<typeof personalContext>>, ontology: string,
  classes: readonly string[], signal?: AbortSignal,
): Promise<string[]> {
  const visited = new Set(classes);
  let frontier = [...visited];
  const maxClasses = 1000;
  for (let depth = 0; frontier.length; depth++) {
    if (depth >= 32 || visited.size > maxClasses)
      throw new Error("Personal ontology hierarchy exceeds the bounded Perspective discovery traversal.");
    const parents = new Set<string>();
    for (let index = 0; index < frontier.length; index += 100) {
      const batch = frontier.slice(index, index + 100);
      const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?child","?parent"],
        prefixes:[{prefix:"rdfs",iri:RDFS}],
        where:[`VALUES ?child { ${batch.map(uri => `<${uri}>`).join(" ")} }`,`GRAPH <${ontology}> { ?child rdfs:subClassOf ?parent }`],limit:1001});
      const rows=await selectPersonal(query,ctx,signal,"urn:maestro:component:view-discover");
      if (rows.length >= 1001)
        throw new Error("Personal ontology subclass expansion was truncated; cannot safely discover Perspectives.");
      for (const row of rows) {
        const uri = row.parent?.value ?? "";
        if (safe(uri) && !visited.has(uri)) parents.add(uri);
      }
    }
    frontier = [...parents];
    for (const uri of frontier) visited.add(uri);
  }
  return [...visited];
}

/** Browser-owned, read-only catalog projection. The /sparql route is the
 * authenticated transport. Only approved providers are shown; approval and
 * matched-record discovery attestations remain server-authorized. */
export async function discoverClientPerspectives(classes: string[], signal?: AbortSignal, queryProviders: string[] = [], queryXml = ""): Promise<ClientPerspective[]> {
  const requested = queryClassIris(classes, queryXml);
  const additional = [...new Set(queryProviders.filter(safe))].slice(0, 100);
  if (!requested.length && !additional.length) return [];
  const ctx = await personalContext();
  const shapes = `${resolveGraph(GRAPH.SHACL_POLICIES, ctx.base)}`, ontology = `${resolveGraph(GRAPH.ONTOLOGY_CACHE, ctx.base)}`;
  // Cache identity follows FCT semantics, not the caller's XML formatting or
  // allocation counters. Sort set-valued class/provider scopes as well.
  const queryIdentity = canonicalQueryIdentityXml(queryXml);
  const identity = JSON.stringify([personalShaclCacheScope(ctx),ctx.base,[...requested].sort(),[...additional].sort(),queryIdentity]);
  const rows = await getOrLoadPolicyRegistry("query",identity,"personal-perspective-provider-rows",async sharedSignal=>{
    const acceptedIdentity = JSON.stringify([personalShaclCacheScope(ctx),ctx.base,ontology,[...requested].sort()]);
    const accepted = requested.length ? await getOrLoadPolicyRegistry("query",acceptedIdentity,"accepted-perspective-classes",
      sharedSignal => acceptedPerspectiveClasses(ctx,ontology,requested,sharedSignal),sharedSignal) : [];
    const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,
      projections:["?provider","?kind","?label","?stylesheet"],
      prefixes:[{prefix:"mui",iri:MUI},{prefix:"rdf",iri:RDF},{prefix:"rdfs",iri:RDFS}],
      where:[
        `GRAPH <${shapes}> {
          ?provider a mui:Provider ; mui:perspectiveKind ?kind ; mui:widget ?template ; mui:accepts ?input .
          ?template a mui:PerspectiveWidget ; (mui:templateContent|rdf:value) ?stylesheet .
          OPTIONAL { ?input <${SH}class> ?target }
          OPTIONAL { ?provider rdfs:label ?label }
        }`,
        `FILTER(${accepted.length ? `?target IN (${accepted.map(uri=>`<${uri}>`).join(", ")})` : "false"}
          ${additional.length ? ` || ?provider IN (${additional.map(uri=>`<${uri}>`).join(", ")})` : ""})`,
      ],orderBy:["?label"],limit:20});
    return selectPersonal(query,ctx,sharedSignal,"urn:maestro:component:view-discover");
  },signal,"providers");
  const possible = [...new Map(rows.map(row => ({
    uri: row.provider?.value ?? "", kind: row.kind?.value ?? "",
    label: row.label?.value || row.kind?.value || "",
    stylesheet: row.stylesheet?.value ?? "",
  })).filter(row => safe(row.uri) && (row.kind === "bookmarks" || row.kind === "history") &&
    row.stylesheet.length > 0 && row.stylesheet.length <= 250_000)
    .map(row => [row.uri, row] as const)).values()];
  // Re-check approvals on every access; the registry caches declarations only.
  const approvals = await readClientPolicyApprovals(possible.map(item => item.uri), signal,"urn:maestro:component:view-discover");
  const approved = new Set(approvals.filter(item => item.status === "Approved").map(item => item.uri));
  return possible.filter(item => approved.has(item.uri)).map(({ uri, kind, label }) => ({
    uri, kind: kind as PersonalPerspectiveKind, label,
  }));
}

/** The view ribbon's record-matched discovery is a browser-SPARQL operation.
 * Query classes alone do not establish a matched Record; prove the specific
 * Record's rdf:type against the live graph before writing provenance. */
export async function discoverMatchedClientPerspectives(
  classes: string[], queryXml: string, record: string, history?: string, signal?: AbortSignal,
  queryProviders: string[] = [], selectedPerspectiveUri = "",
): Promise<ClientPerspective[]> {
  const requested = queryClassIris(classes, queryXml);
  const contextual = [...new Set(queryProviders.filter(safe))].slice(0, 100);
  if (!requested.length && !contextual.length) return [];
  const ctx = await personalContext();
  const shapes = `${resolveGraph(GRAPH.SHACL_POLICIES, ctx.base)}`, ontology = `${resolveGraph(GRAPH.ONTOLOGY_CACHE, ctx.base)}`;
  // Record/history remain part of this cache scope, while equivalent FCT XML
  // and set-valued class/provider inputs share the same declaration lookup.
  const queryIdentity = canonicalQueryIdentityXml(queryXml);
  const candidateIdentity = JSON.stringify([personalShaclCacheScope(ctx),ctx.base,record,history??"",[...requested].sort(),[...contextual].sort(),queryIdentity]);
  const providers = await getOrLoadPolicyRegistry("record",candidateIdentity,"record-matched-perspective-candidates",async sharedSignal=>{
    const acceptedIdentity = JSON.stringify([personalShaclCacheScope(ctx),ctx.base,ontology,[...requested].sort()]);
    const accepted = requested.length ? await getOrLoadPolicyRegistry("query",acceptedIdentity,"accepted-perspective-classes",
      sharedSignal => acceptedPerspectiveClasses(ctx,ontology,requested,sharedSignal),sharedSignal) : [];
    const candidates = requested.length ? await selectPersonal(createSparqlBuilder().buildQuery({kind:"select",distinct:true,
      projections:["?provider","?kind","?target","?stylesheet"],
      prefixes:[{prefix:"mui",iri:MUI},{prefix:"rdf",iri:RDF},{prefix:"rdfs",iri:RDFS}],
      where:[`GRAPH <${shapes}> {
        ?provider a mui:Provider ; mui:perspectiveKind ?kind ; mui:widget ?template ; mui:accepts ?input .
        ?input <${SH}class> ?target .
        ?template a mui:PerspectiveWidget ; (mui:templateContent|rdf:value) ?stylesheet .
      }`,`FILTER(?target IN (${accepted.map(uri => `<${uri}>`).join(", ")}))`],limit:100}),ctx,sharedSignal,"urn:maestro:component:view-discover") : [];
    return candidates.map(row=>({
      uri:row.provider?.value??"",kind:row.kind?.value??"",target:row.target?.value??"",stylesheet:row.stylesheet?.value??"",
    })).filter(item=>safe(item.uri)&&safe(item.target)&&(item.kind==="bookmarks"||item.kind==="history")&&
      item.stylesheet.length>0&&item.stylesheet.length<=250_000);
  },signal,"providers");
  if(providers.length && safe(record) && await isClientQueryBookmarked(queryXml,signal)) {
    const xml = new DOMParser().parseFromString(queryXml,"application/xml");
    const root = xml.documentElement;
    const address = root?.localName==="query" ? root.getAttribute("addr")??"" : "";
    const delimiter = address.indexOf("@");
    if(delimiter>0){
      const graph = address.slice(0,delimiter);
      if(graph && graph!=="$ALL$" && !safe(graph))throw new Error("Invalid FCT named graph URI.");
      const target=address.slice(delimiter+1);
      try{
        const endpoint = new URL(target);
        if(["https:","http:"].includes(endpoint.protocol)){
          const validGraph = graph && graph!=="$ALL$" && safe(graph);
          // A matched Record must assert a class from the actual live-query
          // class scope. Provider targets were already checked against that
          // class and its cached superclasses on ODS, so no unanchored + path
          // is needed on the remote server either.
          const providerValues = [...new Set(providers.map(item=>`<${item.uri}>`))].join(" ");
          const pattern = `<${record}> a ?recordClass .`;
          const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?provider"],where:[
            `VALUES ?provider { ${providerValues} }`,
            validGraph ? `GRAPH <${graph}> { ${pattern} }` : pattern,
            `FILTER(?recordClass IN (${requested.map(uri => `<${uri}>`).join(", ")}))`,
          ]});
          const response=await maestroQueryFetch("/proxy/api/sparql",{method:"POST",credentials:"same-origin",cache:"no-store",signal,
            headers:{"x-maestro-view-tab": "view", "x-maestro-view-ribbon": `perspectives:${selectedPerspectiveUri || "default"}`, "Content-Type":"application/json","x-maestro-debug-source":"urn:maestro:component:view-discover","x-maestro-debug-component":"view-perspectives:record-match"},body:JSON.stringify({addr:address,query})});
          if(response.ok){
            const data = await response.json() as {results?:{bindings?:Array<{provider?:{value?:string}}>}};
            const matched = new Set((data.results?.bindings??[]).map(row=>row.provider?.value??"").filter(Boolean));
            if(matched.size)await writeClientProviderDiscovery([...matched],{
              component:UI_COMPONENT.perspectiveRibbon,queryXml,record,
              ...(history&&safe(history)?{history}:{}),
            },signal);
          }
        }
      }catch(error){if(signal?.aborted)throw error;}
    }
  }
  return discoverClientPerspectives(requested, signal, contextual, queryXml);
}

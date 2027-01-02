"use client";
import { GRAPH, resolveGraph } from "@/constants";
/** Personal graph-server registry: browser-owned RDF/SPARQL, separate from the
 * statically reseeded /graph and from the public courtesy endpoints. */
import { personalContext, selectPersonal, updatePersonal, type PersonalTransportAuthority } from "@/lib/client-personal-sparql";
import { createSparqlBuilder } from "@/lib/sparql-builder";
import { updateSessionSnapshot } from "@/lib/client-digest-session";
import { personalReadEndpoint } from "@/lib/personal-auth";
import { validGraphServerUrl } from "@/lib/graph-server-directory";
import type { EndpointOption, EndpointUrlParameters } from "@/canvas/top/appbar";

export const PERSONAL_SERVERS_CHANGED = "maestro:personal-graph-servers-changed";
export const PERSONAL_SERVER_TYPE = "gttp://ggg.maestro.ecosys/ns/ui#PersonalGraphServer";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const SCHEMA_ENTRYPOINT = "https://schema.org/EntryPoint";
const SCHEMA_URL = "https://schema.org/url";
const SCHEMA_DESCRIPTION = "https://schema.org/description";
const RDFS_LABEL = "http://www.w3.org/2000/01/rdf-schema#label";
const DCT_PART = "http://purl.org/dc/terms/isPartOf";
const SKOS_COLLECTION = "http://www.w3.org/2004/02/skos/core#Collection";
const HYDRA_SEARCH = "http://www.w3.org/ns/hydra/core#search";
const HYDRA_TEMPLATE = "http://www.w3.org/ns/hydra/core#template";
const HYDRA_MAPPING = "http://www.w3.org/ns/hydra/core#mapping";
const HYDRA_VARIABLE = "http://www.w3.org/ns/hydra/core#variable";
const HYDRA_PROPERTY = "http://www.w3.org/ns/hydra/core#property";
const HYDRA_REQUIRED = "http://www.w3.org/ns/hydra/core#required";
const iri = (s: string) => `<${s}>`;
const literal = (s: string) => JSON.stringify(s);
export type PersonalGraphServer = { uri: string; label: string; url: string; description: string; isPersonal: boolean; group?: string; urlParameters?: EndpointUrlParameters };
function graphNames(base: string) {
  const graph = resolveGraph(GRAPH.GRAPH_SERVERS, base);
  return { graph, group: `${graph}#personal`, entries: `${graph}#entries` };
}
export function normalizeGraphServerGroup(raw: string): string {
  const name=raw.trim();
  if (!name || name.length>128 || /[\u0000-\u001f\u007f]/.test(name) || ["__proto__","constructor","prototype"].includes(name))
    throw new Error("Enter a valid graph-server group name (1–128 characters).");
  return name;
}
function groupSubject(base: string, name: string): string {
  const names=graphNames(base);
  return name === "Personal Servers" ? names.group : name === "Graph Servers" ? names.entries : `${names.graph}#group-${encodeURIComponent(name)}`;
}
export async function listPersonalGraphServerGroups(signal?: AbortSignal): Promise<string[]> {
  const ctx=await personalContext();const names=graphNames(ctx.base);
  const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?group","?label"],where:[`GRAPH ${iri(names.graph)} { ?group ${iri(RDF_TYPE)} ${iri(SKOS_COLLECTION)} ; ${iri(RDFS_LABEL)} ?label . }`],orderBy:["?label"]});
  const rows=await selectPersonal(query,ctx,signal,"client-personal-graph-servers:groups","view",{tab:"personal",ribbon:"session"});
  const groups=new Set(["Graph Servers","Personal Servers"]);
  for(const row of rows){try{groups.add(normalizeGraphServerGroup(row.label?.value??""));}catch{/* invalid label */}}
  return [...groups];
}
function checkUrl(raw: string): string {
  const url = validGraphServerUrl(raw);
  if (!url || url.length > 1024) throw new Error("Enter a valid HTTP(S) SPARQL endpoint URL without credentials or fragment.");
  return url;
}
const notify = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(PERSONAL_SERVERS_CHANGED)); };

/** Stable RDF subject based on the URL, no collisions between registries. */
function nodeFor(base: string, url: string): string {
  return `${graphNames(base).graph}#endpoint-${encodeURIComponent(url)}`;
}
async function insertServer(url: string, label: string, description: string, isPersonal: boolean, groupName = isPersonal ? "Personal Servers" : "Graph Servers", expectedSession?: Awaited<ReturnType<typeof personalContext>>["session"]): Promise<string> {
  const ctx = await personalContext();
  if(expectedSession && ctx.session!==expectedSession)throw new Error("Personal user session changed.");
  const names = graphNames(ctx.base), subject = nodeFor(ctx.base, checkUrl(url));
  const group = normalizeGraphServerGroup(groupName);
  const candidateQuery=createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?group"],where:[`GRAPH ${iri(names.graph)} { ?group ${iri(RDF_TYPE)} ${iri(SKOS_COLLECTION)} ; ${iri(RDFS_LABEL)} ?name . FILTER(STR(?name)=${literal(group)}) FILTER(isIRI(?group)) }`],orderBy:["?group"]});
  const candidates=await selectPersonal(candidateQuery,ctx,undefined,"client-personal-graph-servers:resolveGroup","view",{tab:"personal",ribbon:"session"});
  const existingGroups=[...new Set(candidates.map(row=>row.group?.value).filter((value):value is string=>typeof value==="string" && /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(value)))];
  if(existingGroups.length>1)throw new Error("More than one RDF group has this name. Choose a unique group name.");
  const groupUri=existingGroups[0]??groupSubject(ctx.base,group);
  if (!label.trim() || label.length > 160 || description.length > 1024) throw new Error("Server label/description exceeds the allowed length.");
  // INSERT DATA is idempotent; existing RDF terms are a set. Endpoint URL is
  // an IRI and label is a literal (not an executable service URL).
  const insert=createSparqlBuilder().buildQuery({kind:"update",insertData:`GRAPH ${iri(names.graph)} {
    ${existingGroups.length ? "" : `${iri(groupUri)} ${iri(RDF_TYPE)} ${iri(SKOS_COLLECTION)} ; ${iri(RDFS_LABEL)} ${literal(group)} .`}
    ${iri(subject)} ${iri(RDF_TYPE)} ${iri(SCHEMA_ENTRYPOINT)} ;
      ${isPersonal ? `${iri(RDF_TYPE)} ${iri(PERSONAL_SERVER_TYPE)} ;` : ""}
      ${iri(SCHEMA_URL)} ${iri(url)} ; ${iri(RDFS_LABEL)} ${literal(label.trim())} ;
      ${iri(SCHEMA_DESCRIPTION)} ${literal(description.trim())} ;
      ${iri(DCT_PART)} ${iri(groupUri)} .
  }`,where:[]});
  await updatePersonal(insert,undefined,undefined,"client-personal-graph-servers:insertServer",ctx.session,"view",{tab:"personal",ribbon:"session"});
  await refreshPersonalGraphServers(ctx.session);
  notify(); return subject;
}
export async function addPersonalGraphServer(input: { url: string; label: string; description?: string; personal?: boolean; group: string }): Promise<string> {
  const ctx=await personalContext();
  const group=normalizeGraphServerGroup(input.group);
  const url = checkUrl(input.url);
  if ((await listPersonalGraphServers()).some(entry => entry.url === url))
    throw new Error("This graph server is already registered. Remove the existing registration before replacing it.");
  return insertServer(url, input.label, input.description ?? "", input.personal ?? false, group, ctx.session);
}
/** Re-run after every seeded login, including session rehydration. Never store
 * auth credentials in the RDF metadata or in the public server directory. */
export async function ensureLoggedInPersonalServer(): Promise<string> {
  const ctx = await personalContext();
  const url = checkUrl(personalReadEndpoint(ctx.session));
  // Do not overwrite the user's chosen name for an already registered server.
  // A repeated login must not accumulate additional rdfs:label statements.
  const existing = (await listPersonalGraphServers()).find(entry => entry.url === url);
  if (existing) {
    if (!existing.isPersonal) {
      const names = graphNames(ctx.base);
      const insert=createSparqlBuilder().buildQuery({kind:"update",insertData:`GRAPH ${iri(names.graph)} { ${iri(existing.uri)} ${iri(RDF_TYPE)} ${iri(PERSONAL_SERVER_TYPE)} . }`,where:[]});
      await updatePersonal(insert,undefined,undefined,"client-personal-graph-servers:ensureLoggedInPersonalServer",undefined,"view",{tab:"personal",ribbon:"session"});
      await refreshPersonalGraphServers(ctx.session);
      notify();
    }
    return existing.uri;
  }
  return insertServer(url, "Personal SPARQL", "Authenticated personal graph server", true);
}
export async function listPersonalGraphServers(signal?: AbortSignal,authority: PersonalTransportAuthority = "view"): Promise<PersonalGraphServer[]> {
  if (authority === "personal-initialization" && !signal) throw new Error("Personal directory initialization requires its XState signal.");
  const ctx=await personalContext();
  // Always ask the Personal Graph Server for the current directory. A saved
  // session snapshot is only a digest baseline, not proof of freshness.
  return fetchPersonalGraphServers(ctx,signal,authority);
}
async function refreshPersonalGraphServers(session:Awaited<ReturnType<typeof personalContext>>["session"]):Promise<void>{
  const ctx=await personalContext();
  if(ctx.session!==session)throw new Error("Personal user session changed.");
  const servers=await fetchPersonalGraphServers(ctx);
  await updateSessionSnapshot(session,{servers});
}
async function fetchPersonalGraphServers(ctx:Awaited<ReturnType<typeof personalContext>>,signal?:AbortSignal,authority:PersonalTransportAuthority="view"):Promise<PersonalGraphServer[]> {
  const names = graphNames(ctx.base);
  const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?server","?url","?label","?description","?type","?group","?groupLabel","?template","?mapping","?variable","?property","?required"],where:[`GRAPH ${iri(names.graph)} {
    ?server ${iri(RDF_TYPE)} ${iri(SCHEMA_ENTRYPOINT)} ; ${iri(SCHEMA_URL)} ?url .
    OPTIONAL { ?server ${iri(RDFS_LABEL)} ?label }
    OPTIONAL { ?server ${iri(SCHEMA_DESCRIPTION)} ?description }
    OPTIONAL { ?server ${iri(RDF_TYPE)} ?type . FILTER(?type = ${iri(PERSONAL_SERVER_TYPE)}) }
    OPTIONAL { ?server ${iri(DCT_PART)} ?group . ?group ${iri(RDFS_LABEL)} ?groupLabel }
    OPTIONAL {
      ?server ${iri(HYDRA_SEARCH)} ?search .
      ?search ${iri(HYDRA_TEMPLATE)} ?template .
      OPTIONAL {
        ?search ${iri(HYDRA_MAPPING)} ?mapping .
        ?mapping ${iri(HYDRA_VARIABLE)} ?variable ;
          ${iri(HYDRA_PROPERTY)} ?property .
        OPTIONAL { ?mapping ${iri(HYDRA_REQUIRED)} ?required }
      }
    }
  }`],orderBy:["?label","?server","?group","?mapping"],limit:2000});
  const rows=await selectPersonal(query,ctx,signal,"urn:maestro:component:graph-servers",authority,{tab:"personal",ribbon:"session"});
  // Hydra IriTemplates are RDF metadata on each EntryPoint in the gs graph.
  // Project the template and mapping triples directly; never round-trip through
  // a browser-only courtesy-directory JSON representation.
  const urlParametersByServer = new Map<string, EndpointUrlParameters>();
  for (const row of rows) {
    const server = row.server?.value ?? "";
    const template = row.template?.value ?? "";
    if (!server || !template) continue;
    const existing = urlParametersByServer.get(server) ?? { template, mappings: [] };
    if (existing.template !== template) continue;
    const variable = row.variable?.value ?? "";
    const property = row.property?.value ?? "";
    if (variable && property && /^[A-Za-z][A-Za-z0-9._~-]*$/.test(variable) &&
        /^[A-Za-z][A-Za-z0-9+.-]*:/.test(property) &&
        !existing.mappings.some(mapping => mapping.variable === variable && mapping.property === property)) {
      existing.mappings.push({
        variable,
        property,
        required: ["true", "1"].includes((row.required?.value ?? "").toLowerCase())
      });
    }
    urlParametersByServer.set(server, existing);
  }
  for (const [server, parameters] of urlParametersByServer) {
    const endpointUrl = rows.find(row => row.server?.value === server)?.url?.value ?? "";
    if (!parameters.mappings.length || parameters.template.split("{?")[0] !== endpointUrl) {
      urlParametersByServer.delete(server);
    }
  }
  const deduplicated = new Map<string, PersonalGraphServer>();
  for (const row of rows) {
    const uri = row.server?.value ?? "", url = validGraphServerUrl(row.url?.value ?? "");
    if (!uri.startsWith(`${resolveGraph(GRAPH.GRAPH_SERVERS, ctx.base)}#endpoint-`) || !url) continue;
    const previous = deduplicated.get(uri);
    let group=previous?.group;
    try { if(!group && row.groupLabel?.value)group=normalizeGraphServerGroup(row.groupLabel.value); } catch {/* ignore malformed RDF */}
    const urlParameters = previous?.urlParameters ?? urlParametersByServer.get(uri);
    deduplicated.set(uri, { uri, url, group, label: previous?.label || row.label?.value || url,
      description: previous?.description || row.description?.value || "",
      isPersonal: Boolean(previous?.isPersonal || row.type?.value === PERSONAL_SERVER_TYPE),
      ...(urlParameters ? { urlParameters } : {}) });
  }
  return [...deduplicated.values()];
}
/** Delete only explicitly managed subjects in this user's dedicated graph.
 * Never DELETE WHERE across the seed graph, arbitrary Graphs, or other users. */
export async function deletePersonalGraphServer(subject: string): Promise<void> {
  const ctx = await personalContext(); const names = graphNames(ctx.base);
  if (!subject.startsWith(`${resolveGraph(GRAPH.GRAPH_SERVERS, ctx.base)}#endpoint-`) || subject.length > 4096 || /[<>\s]/.test(subject))
    throw new Error("Only graph servers added to the active personal store can be deleted.");
  const update=createSparqlBuilder().buildQuery({kind:"update",delete:`GRAPH ${iri(names.graph)} { ${iri(subject)} ?predicate ?object }`,where:[`GRAPH ${iri(names.graph)} { ${iri(subject)} ?predicate ?object }`]});
  await updatePersonal(update,undefined,undefined,"client-personal-graph-servers:deletePersonalGraphServer",undefined,"view",{tab:"personal",ribbon:"session"});
  await refreshPersonalGraphServers(ctx.session);
  notify();
}
/** Preserve graph-sourced Hydra IriTemplate mappings in the endpoint projection. */
export function asEndpointOption(entry: PersonalGraphServer): EndpointOption {
  return { id: `personal:${encodeURIComponent(entry.url)}`, label: entry.label, url: entry.url, editorUrl: entry.url, isPersonal: entry.isPersonal,
    group: entry.group || (entry.isPersonal ? "Personal Servers" : "Graph Servers"),
    ...(entry.urlParameters ? { urlParameters: entry.urlParameters } : {}) };
}

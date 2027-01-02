"use client";
/** One authenticated SELECT hydrates appbar and the existing RDF->XState adapter.
 * Graphs remain independent; the browser owns all XState readiness guards. */
import { GRAPH, resolveGraph } from "@/constants";
import { graphForPrefix, type PersonalAuthSession } from "@/lib/personal-auth";
import { personalWriteEndpoint } from "@/lib/personal-endpoints";
import { updateSessionSnapshot } from "@/lib/client-digest-session";
import { personalAuthenticatedFetch } from "@/lib/client-personal-request";
import { compileStatusMachines, statusMachineRows, machineForTarget } from "@/lib/status-machine-runtime";
import { createSparqlBuilder } from "@/lib/sparql-builder";
import { invalidateClientStatusMachines, primeClientStatusMachines } from "@/lib/status-machine-client";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const SCHEMA = "https://schema.org/url";
type Term = { type?:string; value?:string };
export type BootstrapBinding = Record<string, Term>;
export type BootstrapButton = {uri:string;action:string;icon:string;tooltip:string;url:string};
export type BootstrapStatus = {resource:string;status:string};
/** Presentation metadata only; never an executable Perspective definition. */
export type BootstrapPerspective = {uri:string;label:string;icon?:string;populationSource?:string;nodeTogglePlacement?:string;nodeToggleIcon?:string};
const EMPTY_PERSPECTIVES: BootstrapPerspective[] = [];
const safeIri = (value:string) => /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(value) && value.length<=4096;
export function hasPerspectiveBootstrap(bindings:BootstrapBinding[]):boolean {
  return bindings.some(row=>row.section?.value==="perspective-probe");
}
/** Evaluate the same direct OR version-matched curator approval rule as
 * readClientPolicyApprovals, against the verified session's bootstrap facts.
 * Only unconstrained FCT query targets can be offered without query evidence. */
export function bootstrapPerspectives(bindings:BootstrapBinding[]):BootstrapPerspective[] {
  if(!hasPerspectiveBootstrap(bindings))return EMPTY_PERSPECTIVES;
  const approved=new Set(bindings.filter(row=>row.section?.value==="status"&&row.status?.value===`${MUI}Approved`).map(row=>row.resource?.value));
  const curated=new Set(bindings.filter(row=>row.section?.value==="perspective-grant"&&approved.has(row.resource?.value)).map(row=>row.perspective?.value));
  const candidates=new Map<string,BootstrapPerspective>();
  const conflicts=new Set<string>();
  for(const row of bindings){
    const uri=row.perspective?.value??"";
    if(row.section?.value!=="perspective"||!safeIri(uri)||(!approved.has(uri)&&!curated.has(uri)))continue;
    const item={uri,label:row.perspectiveLabel?.value||uri,icon:row.perspectiveIcon?.value||undefined,
      ...(row.populationSource?.type==="uri"&&row.nodeTogglePlacement?.type==="uri"&&row.nodeToggleIcon?.type==="literal"?{populationSource:row.populationSource.value,nodeTogglePlacement:row.nodeTogglePlacement.value,nodeToggleIcon:row.nodeToggleIcon.value}:{})};
    const previous=candidates.get(uri);
    if(previous&&JSON.stringify(previous)!==JSON.stringify(item))conflicts.add(uri);
    else candidates.set(uri,item);
  }
  return [...candidates.values()].filter(item=>!conflicts.has(item.uri)).sort((a,b)=>a.uri.localeCompare(b.uri));
}
let latest: {identity:string;buttons:BootstrapButton[];statuses:BootstrapStatus[];perspectives:BootstrapPerspective[];machineCount:number;machines:ReturnType<typeof compileStatusMachines>;verified:boolean} | null = null;
let revision = 0;
const identityOf = (session: PersonalAuthSession) => `${session.graphStore}\u0000${session.graphPrefix}\u0000${session.authType}\u0000${session.userName ?? session.username ?? ""}`;
export function clearAuthBootstrap():void { revision++; latest = null; invalidateClientStatusMachines();
  if (typeof window!=="undefined") window.dispatchEvent(new Event("maestro:auth-bootstrap-updated")); }
if (typeof window!=="undefined") window.addEventListener("maestro:personal-session-cleared",clearAuthBootstrap);
export function bootstrapHasMachines(): boolean { return Boolean(latest?.verified&&latest.machineCount); }
const EMPTY_BUTTONS: BootstrapButton[] = [];
export function currentBootstrapButtons(): BootstrapButton[] { return latest?.verified ? latest.buttons : EMPTY_BUTTONS; }
export function emptyBootstrapButtons(): BootstrapButton[] { return EMPTY_BUTTONS; }
export function subscribeBootstrapButtons(listener:()=>void):()=>void {
  window.addEventListener("maestro:auth-bootstrap-updated",listener);
  return ()=>window.removeEventListener("maestro:auth-bootstrap-updated",listener);
}
export async function replaceBootstrapButtons(session:PersonalAuthSession,buttons:BootstrapButton[],signal?:AbortSignal):Promise<void> {
  signal?.throwIfAborted();
  if(!latest || latest.identity!==identityOf(session) || !latest.verified)return;
  await updateSessionSnapshot(session,{buttons});
  signal?.throwIfAborted();
  if(!latest || latest.identity!==identityOf(session))return;
  latest={...latest,buttons};
  window.dispatchEvent(new Event("maestro:auth-bootstrap-updated"));
}
export function currentBootstrapPerspectiveSnapshot() { return latest?.verified ? latest : null; }
export function emptyBootstrapPerspectiveSnapshot() { return null; }
export function selectBootstrapPerspectives(snapshot:ReturnType<typeof currentBootstrapPerspectiveSnapshot>,session:PersonalAuthSession|null|undefined):BootstrapPerspective[] {
  return session&&snapshot?.verified&&snapshot.identity===identityOf(session)?snapshot.perspectives:EMPTY_PERSPECTIVES;
}
export function currentBootstrapStatuses(): BootstrapStatus[] { return latest?.verified ? latest.statuses : []; }
/** Cached bootstrap facts become executable only after the authenticated refresh succeeds. */
export function markAuthBootstrapVerified(session:PersonalAuthSession):void {
  if(!latest||latest.identity!==identityOf(session)||latest.verified)return;
  primeClientStatusMachines(`${graphForPrefix(session.graphPrefix)}@${personalWriteEndpoint(session)}`,graphForPrefix(session.graphPrefix),latest.machines);
  latest={...latest,verified:true};
  if(typeof window!=="undefined")window.dispatchEvent(new Event("maestro:auth-bootstrap-updated"));
}

/** A base row guarantees that a genuine authenticated SELECT succeeds even
 * before the user's first /graph seed or provider bookmarks are created. */
export function authBootstrapSelect(session: Pick<PersonalAuthSession,"graphPrefix">): string {
  const base = graphForPrefix(session.graphPrefix);
  const machine = resolveGraph(GRAPH.STATE_MACHINES,base), status = resolveGraph(GRAPH.STATUS,base);
  const appbar = resolveGraph(GRAPH.APPBAR,base), bookmarks = resolveGraph(GRAPH.BOOKMARKS,base);
  const policies = resolveGraph(GRAPH.SHACL_POLICIES,base);
  return createSparqlBuilder().buildQuery({kind:"select",
    projections:["?section","?machine","?target","?dimension","?initial","?from","?trigger","?to","?digest","?assertState","?button","?action","?icon","?tooltip","?url","?directUrl","?resource","?status","?perspective","?perspectiveLabel","?perspectiveIcon","?populationSource","?nodeTogglePlacement","?nodeToggleIcon"],
    prefixes:[{prefix:"mui",iri:MUI},{prefix:"sh",iri:"http://www.w3.org/ns/shacl#"},{prefix:"rdf",iri:"http://www.w3.org/1999/02/22-rdf-syntax-ns#"},{prefix:"rdfs",iri:"http://www.w3.org/2000/01/rdf-schema#"}],
    where:[`{ BIND("probe" AS ?section) }
      UNION { BIND("perspective-probe" AS ?section) }
      UNION { GRAPH <${policies}> {
        ?perspective a mui:Provider ; mui:accepts ?shape ; mui:widget ?widget .
        ?widget a mui:PerspectiveWidget ; (rdf:value|mui:templateContent) ?stylesheet .
        ?shape a sh:NodeShape ; sh:targetClass <https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#query> .
        FILTER(CONTAINS(STR(?stylesheet), 'xsl:stylesheet') || CONTAINS(STR(?stylesheet), 'xsl:transform'))
        FILTER NOT EXISTS { ?shape ?constraint ?value . FILTER(?constraint NOT IN (rdf:type, sh:targetClass, rdfs:label, rdfs:comment)) }
        FILTER NOT EXISTS { ?shape sh:targetClass ?otherClass . FILTER(?otherClass != <https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#query>) }
        FILTER NOT EXISTS { ?shape a ?otherType . FILTER(?otherType NOT IN (sh:NodeShape,mui:InputShape)) }
        FILTER NOT EXISTS { ?perspective mui:accepts ?otherShape . FILTER(?otherShape != ?shape) }
        FILTER NOT EXISTS { ?perspective mui:widget ?otherWidget . FILTER(?otherWidget != ?widget) }
        FILTER NOT EXISTS { ?widget (rdf:value|mui:templateContent) ?otherStylesheet . FILTER(?otherStylesheet != ?stylesheet) }
        FILTER NOT EXISTS { ?perspective mui:queryTemplate ?queryTemplate }
        FILTER NOT EXISTS { ?perspective mui:resultTemplate ?resultTemplate }
        OPTIONAL { ?perspective rdfs:label ?perspectiveLabel FILTER(LANG(?perspectiveLabel) = "" || LANGMATCHES(LANG(?perspectiveLabel), "en")) }
        OPTIONAL { ?perspective mui:icon ?perspectiveIcon }
        OPTIONAL { ?perspective mui:populationSource ?populationSource ; mui:nodeTogglePlacement ?nodeTogglePlacement ; mui:nodeToggleIcon ?nodeToggleIcon }
        BIND("perspective" AS ?section)
      } }
      UNION {
        GRAPH <${policies}> {
          ?resource a mui:CurationProvider ; mui:widget/rdf:rest*/rdf:first ?perspective .
          ?perspective a mui:Provider ; mui:widget/rdf:type mui:PerspectiveWidget ; mui:implementationDigest ?currentDigest .
          FILTER NOT EXISTS { ?perspective a mui:CurationProvider }
        }
        GRAPH <${status}> {
          ?resource mui:approvedDigest ?grant .
          ?grant mui:forProvider ?perspective ; mui:implementationDigest ?currentDigest .
        }
        BIND("perspective-grant" AS ?section)
      }
      UNION { GRAPH <${machine}> {
        ?machine a mui:StateMachineProvider ; sh:targetClass ?target ; mui:statusTrack ?track .
        ?track mui:trackDimension ?dimension ; mui:initialState ?initial ; mui:transition ?transition .
        ?transition mui:fromState ?from ; mui:trigger ?trigger ; mui:toState ?to .
        OPTIONAL { ?machine mui:implementationDigest ?digest }
        OPTIONAL { ?transition mui:assertState ?assertState }
        BIND("machine" AS ?section)
      } }
      UNION { GRAPH <${appbar}> {
        ?button a mui:AppbarButtonProvider ; mui:action ?action ; mui:icon ?icon ; mui:tooltip ?tooltip .
        OPTIONAL { ?button <${SCHEMA}> ?directUrl }
        BIND("appbar" AS ?section)
      } OPTIONAL { GRAPH <${bookmarks}> { ?action <${SCHEMA}> ?url } } }
      UNION { GRAPH <${status}> { ?resource mui:status ?status }
        GRAPH <${policies}> { ?resource a ?providerType .
          FILTER(?providerType IN (mui:Provider, mui:CurationProvider, mui:ClassPolicy)) }
        BIND("status" AS ?section)
      }`],limit:3000});
}
/** Parse and prime only after the entire authenticated response is valid.
 * XState's existing policy gate still verifies the required machine targets. */
export function hydrateAuthBootstrap(session:PersonalAuthSession, bindings:BootstrapBinding[], savedButtons?:BootstrapButton[], verified=true):void {
  const id=identityOf(session);
  const machineRows = bindings.filter(row=>row.section?.value==="machine");
  const machines = compileStatusMachines(statusMachineRows(machineRows));
  for(const target of ["http://www.w3.org/2000/01/rdf-schema#Resource",`${MUI}Provider`,`${MUI}ClassPolicy`,`${MUI}CurationProvider`]) machineForTarget(machines,target);
  const buttons = new Map<string,BootstrapButton>();
  const statuses:BootstrapStatus[]=[];
  for (const row of bindings) {
    if (row.section?.value==="appbar") {
      const uri=row.button?.value??"";
      if (uri && !buttons.has(uri)) buttons.set(uri,{uri,action:row.action?.value??"",icon:row.icon?.value??"",
        tooltip:row.tooltip?.value??"",url:row.directUrl?.value??row.url?.value??""});
    }
    if (row.section?.value==="status" && row.resource?.value && row.status?.value)
      statuses.push({resource:row.resource.value,status:row.status.value});
  }
  if(verified)primeClientStatusMachines(`${graphForPrefix(session.graphPrefix)}@${personalWriteEndpoint(session)}`,
    graphForPrefix(session.graphPrefix),machines);
  latest={identity:id,buttons:savedButtons??[...buttons.values()],statuses,perspectives:bootstrapPerspectives(bindings),machineCount:machines.length,machines,verified};
  revision++;
  if (typeof window!=="undefined") window.dispatchEvent(new CustomEvent("maestro:auth-bootstrap-updated",{detail:{identity:id,revision}}));
}

export async function refreshAuthBootstrap(session:PersonalAuthSession, signal?:AbortSignal, options:{apply?:boolean}={}):Promise<BootstrapBinding[]> {
  const expected=revision;
  // Bound only the upstream dispatch/response wait. Digest lock acquisition,
  // credential preparation, and response parsing are not charged to this limit.
  const response=await personalAuthenticatedFetch(session,"/proxy/api/sparql",{
    method:"POST",cache:"no-store",signal,headers:{"x-maestro-debug-source":"urn:maestro:component:AuthBootstrap","x-maestro-debug-component":"AuthBootstrap","Content-Type":"application/json"},
    body:JSON.stringify({personalRead:true,
      addr:`${graphForPrefix(session.graphPrefix)}@${personalWriteEndpoint(session)}`,
      query:authBootstrapSelect(session)}),
  },undefined,{dispatchTimeoutMs:60_000});
  if (!response.ok || response.status===206 || response.headers.get("X-Maestro-Incomplete")==="true") throw new Error(`Personal authentication bootstrap failed or was incomplete (HTTP ${response.status}).`);
  const parsed=await response.json() as {incomplete?:boolean;results?:{bindings?:BootstrapBinding[]}};
  if (parsed.incomplete || !Array.isArray(parsed.results?.bindings) || parsed.results.bindings.length >= 3000 || !parsed.results.bindings.some(row=>row.section?.value==="probe") || !hasPerspectiveBootstrap(parsed.results.bindings)) throw new Error("Authentication bootstrap returned invalid SPARQL Results JSON.");
  signal?.throwIfAborted();
  if (revision!==expected) throw new Error("Personal bootstrap was superseded.");
  if(options.apply!==false)hydrateAuthBootstrap(session,parsed.results.bindings);
  return parsed.results.bindings;
}

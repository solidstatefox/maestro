"use client";
import { GRAPH, resolveGraph } from "@/constants";
/** SHACL-selected Personal facet providers are discovered, validated and
 * approval-filtered exclusively in the browser and the user's RDF graphs. */
import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { browserLog, logMaestroBrowserCheckpoint } from "@/lib/maestro-client-logging";
import { readClientPolicyApprovals } from "@/lib/client-policy-approvals";
import { writeClientProviderDiscovery } from "@/lib/client-provider-provenance";
import { readClientShaclShapeTriples, validateClientShaclRows } from "@/lib/client-record-shacl";
import { UI_COMPONENT } from "@/lib/maestro-ui-component-ids";
import { COERCIBLE_NUMERIC_MODE, NUMERIC_LEXICAL_PATTERN, NUMERIC_FACET_PROJECTION } from "@/lib/virtuoso-numeric-coercion";
import type { DateProviderMatch, NumericProviderMatch, TagProviderMatch, ProviderMatches, FacetDiscoveryQuery } from "@/lib/app-lifecycle/providers";
import { isProviderIconName } from "@/components/ui/provider-icon";
import { fctQueryIriContext } from "@/lib/fct-iri";

const MUI="gttp://ggg.maestro.ecosys/ns/ui#", SH="http://www.w3.org/ns/shacl#";
const RDF="http://www.w3.org/1999/02/22-rdf-syntax-ns#", RDFS="http://www.w3.org/2000/01/rdf-schema#";
const valid=(value:string)=>value.length>0&&value.length<4096&&/^[a-z][a-z0-9+.-]*:[^\s<>\"{}|^`\\]+$/i.test(value);

/** Stable Log4j-style checkpoint events for focused Date/Numeric diagnostics. */
function facetProviderCheckpoint(
  checkpoint: string,
  provider: "DATE" | "NUMERIC",
  status: "PASS" | "FAIL" | "SKIP" | "ERROR",
  details: Record<string, unknown> = {},
): void {
  logMaestroBrowserCheckpoint(`MAESTRO-FP-${checkpoint}.${provider}`, {
    component: "client-facet-providers",
    kind: provider,
    status,
    ...details,
  });
}
type Input={properties:string[];queryXml:string;traceId?:string;namespaceQueryXml?:string;datatypeEvidence:Record<string,string[]>;dateFormatEvidence?:Record<string,{format:string;count:number}[]>;
  numericFiniteEvidence?:Record<string,boolean>;numericLexicalEvidence?:Record<string,boolean>;
  nodeNumericFiniteEvidence?:Record<string,boolean>;nodeNumericLexicalEvidence?:Record<string,boolean>;
  nodes?:readonly {id:string;iri:string}[];nodeDatatypeEvidence?:Record<string,string[]>};
type NumericEntry=NumericProviderMatch & {shape:string};
const unique=<T,>(values:T[])=>[...new Set(values)];
export function facetProviderDiscoveryProperties(properties: string[], queryXml = ""): string[] {
  const iriContext = fctQueryIriContext(queryXml);
  return unique(properties.map(value => iriContext.expand(value.trim())).filter(valid)).slice(0,200);
}
/** One bounded read session per exact applicability/refresh/session scope.
 * Datatype updates revalidate local evidence, not the personal RDF catalog.
 * A superseded subscriber cannot cancel the shared reads; the scope owner can.
 * No independent preflight network request or approval path exists. */
export function createFacetProviderReadSession(signal:AbortSignal) {
  const reads=new Map<string,Promise<unknown>>();
  const recorded=new Map<string,Set<string>>();
  function once<T>(key:string,read:()=>Promise<T>):Promise<T> {
    signal.throwIfAborted();
    const cached=reads.get(key);if(cached)return cached as Promise<T>;
    // Bound retention even for unusually large datatype/property catalogs.
    const pending=Promise.resolve().then(()=>{signal.throwIfAborted();return read();});
    // Retain failures until an explicit scope refresh as well. A new facet
    // datatype must not immediately retry a failed/slow transport.
    if(reads.size<4096)reads.set(key,pending);
    return pending;
  }
  const newProvenance=(uris:string[],xml:string)=>{
    let seen=recorded.get(xml);
    if(!seen){seen=new Set<string>();if(recorded.size>=8)recorded.delete(recorded.keys().next().value!);recorded.set(xml,seen);}
    return uris.filter(uri=>{if(seen.has(uri))return false;if(seen.size<1000)seen.add(uri);return true;});
  };
  return {signal,once,newProvenance};
}
export type FacetProviderReadSession=ReturnType<typeof createFacetProviderReadSession>;
/** Canonicalize datatype evidence so ordering/duplicates cannot rearm discovery. */
export function facetDatatypeEvidenceKey(properties:string[],evidence:Record<string,string[]>,queryXml=""):string {
  const iriContext=fctQueryIriContext(queryXml);
  const normalized:Record<string,string[]>={};
  for(const raw of properties){
    const property=iriContext.expand(raw.trim());
    if(!valid(property))continue;
    normalized[property]=unique([
      ...(normalized[property]??[]),
      ...(Array.isArray(evidence[raw])?evidence[raw]:[]),
      ...(Array.isArray(evidence[property])?evidence[property]:[]),
    ].filter(valid)).sort().slice(0,100);
  }
  return JSON.stringify(Object.fromEntries(Object.entries(normalized).sort(([a],[b])=>a.localeCompare(b))));
}
export async function discoverClientFacetProviders(
  input:Input, signal?:AbortSignal, onTags?: (approvedTags: TagProviderMatch[]) => void, session?:FacetProviderReadSession, onPotential?: (matches:ProviderMatches)=>void, onFamily?: (family: "temporal"|"numeric", matches: ProviderMatches)=>void, onFailure?: (message:string)=>void, onQuery?: (query:FacetDiscoveryQuery)=>void,
):Promise<ProviderMatches>{
  // One ID follows this attempt through SPARQL requests, SHACL checks, approval, and the terminal outcome.
  const discoveryRequestId = input.traceId || (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `facet-${Date.now()}-${Math.random().toString(36).slice(2,10)}`);
  const errorDiagnostic = (error: unknown) => {
    const value = error as { name?: unknown; message?: unknown; stack?: unknown; status?: unknown; responseBody?: unknown };
    return { errorName: error instanceof Error ? error.name : String(value?.name ?? "UnknownError"), errorMessage: error instanceof Error ? error.message : String(value?.message ?? error), errorStack: error instanceof Error ? value.stack ?? null : null, httpStatus: typeof value?.status === "number" ? value.status : null, responseBody: typeof value?.responseBody === "string" ? value.responseBody.slice(0, 12000) : null };
  };
  console.info("[MAESTRO-FACET-PROVIDER]", { requestId: discoveryRequestId, stage: "discovery.start", family: "DATE+NUMERIC", propertyCount: input.properties.length, nodeCount: input.nodes?.length ?? 0 });
  // Expand query-local CURIEs before VALUES generation and RDF-binding comparisons.
  const namespaceQueryXml=input.namespaceQueryXml??input.queryXml;
  const iriContext=fctQueryIriContext(namespaceQueryXml);
  const rawProperties=unique(input.properties.map(value=>value.trim()).filter(Boolean)).slice(0,200);
  const properties=facetProviderDiscoveryProperties(rawProperties,namespaceQueryXml);
  facetProviderCheckpoint("01.DISCOVERY_START","DATE",properties.length?"PASS":"SKIP",{propertyCount:properties.length,nodeCount:input.nodes?.length??0});
  facetProviderCheckpoint("01.DISCOVERY_START","NUMERIC",properties.length?"PASS":"SKIP",{propertyCount:properties.length,nodeCount:input.nodes?.length??0});
  if(!properties.length){ facetProviderCheckpoint("07.DISCOVERY_COMPLETE","DATE","SKIP",{reason:"no-current-properties"}); facetProviderCheckpoint("07.DISCOVERY_COMPLETE","NUMERIC","SKIP",{reason:"no-current-properties"}); return {temporal:[],numeric:[],tags:[]}; }
  const datatypeEvidence:Record<string,string[]>={};
  const dateFormatEvidence:Record<string,{format:string;count:number}[]>={};
  const numericFiniteEvidence:Record<string,boolean>={};
  const numericLexicalEvidence:Record<string,boolean>={};
  for(const raw of rawProperties){
    const property=iriContext.expand(raw);
    if(!valid(property))continue;
    datatypeEvidence[property]=unique([
      ...(datatypeEvidence[property]??[]),
      ...(Array.isArray(input.datatypeEvidence?.[raw])?input.datatypeEvidence[raw]:[]),
      ...(Array.isArray(input.datatypeEvidence?.[property])?input.datatypeEvidence[property]:[]),
    ].filter(valid)).slice(0,100);
    const formats=[
      ...(dateFormatEvidence[property]??[]),
      ...(input.dateFormatEvidence?.[raw]??[]),
      ...(input.dateFormatEvidence?.[property]??[]),
    ];
    dateFormatEvidence[property]=[...new Map(formats.filter(item=>item&&valid(item.format)&&Number.isSafeInteger(item.count)&&item.count>0)
      .map(item=>[item.format,item] as const)).values()].slice(0,100);
    numericFiniteEvidence[property]=input.numericFiniteEvidence?.[raw]===true||input.numericFiniteEvidence?.[property]===true;
    numericLexicalEvidence[property]=input.numericLexicalEvidence?.[raw]===true||input.numericLexicalEvidence?.[property]===true;
  }
  const nodes=(input.nodes??[]).map(node=>({...node,iri:iriContext.expand(node.iri.trim())}));
  const readSignal=session?.signal??signal;
  const once=<T,>(key:string,read:()=>Promise<T>)=>session?session.once(key,read):read();
  const ctx=await once("context",()=>personalContext());signal?.throwIfAborted();
  console.info("[MAESTRO-FACET-PROVIDER]", { requestId: discoveryRequestId, stage: "context.ready", endpoint: ctx.addr, personalGraph: ctx.base });
  const select=(id:FacetDiscoveryQuery["id"],label:string,query:string)=>{
    signal?.throwIfAborted();
    onQuery?.({id,label,query,addr:ctx.addr});
    const family = id === "calendar-path" || id === "calendar-datatype" ? "DATE" : id === "numeric" ? "NUMERIC" : null;
    if (family) facetProviderCheckpoint("02.PROVIDER_QUERY",family,"PASS",{source:id,requestId:discoveryRequestId,endpoint:ctx.addr,query});
    console.info("[MAESTRO-FACET-PROVIDER]", { requestId: discoveryRequestId, stage: "sparql.request", family: family ?? "TAG", queryId: id, label, endpoint: ctx.addr, query });
    return once(`select:${query}`,async()=>{
      try {
        const rows=await selectPersonal(query,ctx,readSignal,"client-facet-providers:discoverClientFacetProviders","view",{tab:"shared",ribbon:"query"});
        if(family) facetProviderCheckpoint("03.PROVIDER_RESPONSE",family,"PASS",{source:id,requestId:discoveryRequestId,endpoint:ctx.addr,count:rows.length});
        console.info("[MAESTRO-FACET-PROVIDER]", { requestId: discoveryRequestId, stage: "sparql.response", family: family ?? "TAG", queryId: id, endpoint: ctx.addr, rowCount: rows.length, status: "success" });
        return rows;
      } catch(error) {
        const diagnostic = errorDiagnostic(error);
        if(family) facetProviderCheckpoint("03.PROVIDER_RESPONSE",family,"ERROR",{source:id,requestId:discoveryRequestId,endpoint:ctx.addr,query,...diagnostic});
        console.error("[MAESTRO-FACET-PROVIDER]", { requestId: discoveryRequestId, stage: "sparql.response.failed", family: family ?? "TAG", queryId: id, label, endpoint: ctx.addr, query, ...diagnostic });
        throw error;
      }
    });
  };
  const shapeRowsFor=(shape:string,family:"DATE"|"NUMERIC")=>once(`shape:${shape}`,async()=>{
    console.info("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryRequestId,stage:"shacl.shape.request",family,endpoint:ctx.addr,shape});
    try { const rows=await readClientShaclShapeTriples(shape,readSignal,{tab:"shared",ribbon:"query"});
      facetProviderCheckpoint("04.SHAPE_READ",family,"PASS",{requestId:discoveryRequestId,endpoint:ctx.addr,shape,count:rows.length});
      console.info("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryRequestId,stage:"shacl.shape.response",family,endpoint:ctx.addr,shape,tripleCount:rows.length,status:"success"}); return rows;
    } catch(error) { const diagnostic=errorDiagnostic(error); facetProviderCheckpoint("04.SHAPE_READ",family,"ERROR",{requestId:discoveryRequestId,endpoint:ctx.addr,shape,...diagnostic}); console.error("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryRequestId,stage:"shacl.shape.failed",family,endpoint:ctx.addr,shape,...diagnostic}); throw error; }
  });
  const approvals=(uris:string[],family:"DATE"|"NUMERIC"|"TAG"="TAG")=>{const batch=unique(uris).sort();return once(`approvals:${JSON.stringify(batch)}`,async()=>{
    console.info("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryRequestId,stage:"approval.request",family,endpoint:ctx.addr,providerUris:batch});
    try { const decisions=await readClientPolicyApprovals(batch,readSignal,"client-facet-providers:discovery-approval",{tab:"shared",ribbon:"query"});
      const approved=decisions.filter(row=>row.status==="Approved").map(row=>row.uri);
      if(family!=="TAG") facetProviderCheckpoint("06.APPROVAL_RESULT",family,"PASS",{requestId:discoveryRequestId,endpoint:ctx.addr,candidateCount:batch.length,count:approved.length});
      console.info("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryRequestId,stage:"approval.response",family,endpoint:ctx.addr,candidateCount:batch.length,approvedProviderUris:approved,decisions:decisions.map(row=>({uri:row.uri,status:row.status})),status:"success"}); return decisions;
    } catch(error) { const diagnostic=errorDiagnostic(error); if(family!=="TAG") facetProviderCheckpoint("06.APPROVAL_RESULT",family,"ERROR",{requestId:discoveryRequestId,endpoint:ctx.addr,candidateCount:batch.length,...diagnostic}); console.error("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryRequestId,stage:"approval.failed",family,endpoint:ctx.addr,providerUris:batch,...diagnostic}); throw error; }
  });};
  const validate=(shape:string,property:string,rows:Awaited<ReturnType<typeof readClientShaclShapeTriples>>,data:string[],lexicalEvidence=false)=>once(`validation:${JSON.stringify([shape,property,data,lexicalEvidence])}`,async()=>{
    const subject=`urn:maestro:facet:${encodeURIComponent(property)}`;
    const triples=[
      ...data.map(datatype=>({subject,predicate:`${MUI}inferredDatatype`,object:datatype,objectType:"uri" as const})),
      ...(lexicalEvidence?[{subject,predicate:`${MUI}inferredNumericLexical`,object:"true",objectType:"literal" as const}]:[]),
    ];
    const report=await validateClientShaclRows(shape,subject,rows,triples);
    facetProviderCheckpoint("05.CANDIDATE_VALIDATION","NUMERIC",report.conforms?"PASS":"FAIL",{reason:report.conforms?"shape-conforms":"shape-nonconformance",count:report.violations?.length??0}); return report;
  });
  const validateCalendarEvidence=(shape:string,property:string,rows:Awaited<ReturnType<typeof readClientShaclShapeTriples>>,datatypes:string[],formats:string[])=>{
    const subject=`urn:maestro:facet:${encodeURIComponent(property)}`;
    const triples=[
      ...datatypes.map(datatype=>({subject,predicate:`${MUI}inferredDatatype`,object:datatype,objectType:"uri" as const})),
      ...formats.map(format=>({subject,predicate:`${MUI}inferredDateFormat`,object:format,objectType:"uri" as const})),
      // Conventional creation/history predicates are an independent evidence
      // route, but only after this exact current-scope population supplied
      // temporal datatype or strict lexical-format evidence.
      ...((datatypes.some(value=>[
        "http://www.w3.org/2001/XMLSchema#date",
        "http://www.w3.org/2001/XMLSchema#dateTime",
        "http://www.w3.org/2001/XMLSchema#dateTimeStamp",
        "http://www.w3.org/2001/XMLSchema#gYear",
        "http://www.w3.org/2001/XMLSchema#gYearMonth",
      ].includes(value)) || formats.length > 0) &&
        ["http://purl.org/dc/terms/created","https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#historyCreated"].includes(property)
        ? [{subject,predicate:`${MUI}inferredDatePredicate`,object:property,objectType:"uri" as const}]
        : []),
    ];
    return once(`calendar-validation:${JSON.stringify([shape,property,datatypes,formats])}`,async()=>{ console.info("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryRequestId,stage:"shacl.validation.request",family:"DATE",endpoint:ctx.addr,shape,property,inferredDatatypes:datatypes,inferredDateFormats:formats}); const report=await validateClientShaclRows(shape,subject,rows,triples); const violations=report.violations??[]; facetProviderCheckpoint("05.CANDIDATE_VALIDATION","DATE",report.conforms?"PASS":"FAIL",{requestId:discoveryRequestId,endpoint:ctx.addr,shape,property,reason:report.conforms?"shape-conforms":"shape-nonconformance",count:violations.length}); console.info("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryRequestId,stage:"shacl.validation.response",family:"DATE",endpoint:ctx.addr,shape,property,conforms:report.conforms,violations}); return report; });
  };
  const graph=`${resolveGraph(GRAPH.SHACL_POLICIES, ctx.base)}`,ontology=`${resolveGraph(GRAPH.ONTOLOGY_CACHE, ctx.base)}`;
  const values=properties.map(value=>`<${value}>`).join(" ");
  const prefixes=`PREFIX mui: <${MUI}> PREFIX sh: <${SH}> PREFIX rdf: <${RDF}> PREFIX rdfs: <${RDFS}>`;
  // Start the Tag Cloud lookup immediately. This provider is structurally
  // matched by the live facet property; unrelated Calendar/Numeric SHACL
  // probes must not delay or veto it. Its own approval is still mandatory.
  const reportFailure=(family:string,error:unknown)=>{if(signal?.aborted)return;const diagnostic=errorDiagnostic(error);console.error("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryRequestId,stage:"discovery.failed",family,endpoint:ctx.addr,...diagnostic});if(family==="Calendar"||family==="Calendar shape")facetProviderCheckpoint("07.DISCOVERY_COMPLETE","DATE","ERROR",{reason:"discovery-exception",requestId:discoveryRequestId,endpoint:ctx.addr,...diagnostic});if(family==="Numeric")facetProviderCheckpoint("07.DISCOVERY_COMPLETE","NUMERIC","ERROR",{reason:"discovery-exception",requestId:discoveryRequestId,endpoint:ctx.addr,...diagnostic});browserLog.warn(`facet-provider.${family}-discovery.unavailable`,error);onFailure?.(`${family}: ${error instanceof Error?error.message:String(error)}`);};
  const tagDiscovery = (async (): Promise<TagProviderMatch[]> => {
    try {
      const rows = await select("tag-cloud", "mui:Provider Tag Cloud SPARQL", `${prefixes} SELECT DISTINCT ?provider ?property ?icon WHERE { GRAPH <${graph}> {
        ?provider a mui:Provider ; mui:icon ?icon ; mui:accepts ?shape ; mui:widget ?widget ; mui:tagProperty ?property .
        ?widget a mui:TagCloudFacetWidget . ?shape a mui:InputShape .
        { { ?shape sh:property/sh:path ?property }
          UNION { ?shape sh:or/rdf:rest*/rdf:first/sh:property/sh:path ?property } }
        } VALUES ?property { ${values} }
      } LIMIT 200`);
      const candidates:TagProviderMatch[] = [...new Map(rows.map(row => ({
        uri: row.provider?.value ?? "", property: row.property?.value ?? "", icon: row.icon?.value ?? "",
      })).filter(row => valid(row.uri) && isProviderIconName(row.icon) && properties.includes(row.property))
        .map(row => [`${row.uri}|${row.property}`,row] as const)).values()];
      const decisions = await approvals(candidates.map(row => row.uri));
      signal?.throwIfAborted();
      const approved = new Set(decisions.filter(row => row.status === "Approved").map(row => row.uri));
      const ready = candidates.filter(row => approved.has(row.uri));
      if (!signal?.aborted) onTags?.(ready);
      return ready;
    } catch (error) {
      reportFailure("Tag Cloud",error);
      return [];
    }
  })();
  const calendarDiscovery=(async()=>{
  signal?.throwIfAborted();
  const dateRows=await select("calendar-path", "mui:Provider Calendar path SPARQL", `${prefixes} SELECT DISTINCT ?provider ?property ?label ?icon ?range ?acceptedDatatype ?acceptedDateFormat WHERE {
    GRAPH <${graph}> { ?provider a mui:Provider ; mui:icon ?icon ; mui:accepts ?shape ; mui:widget ?widget .
      ?widget a mui:DateRangeFacetWidget .
      { ?shape sh:path ?property . BIND(?shape AS ?propertyShape) }
      UNION
      { ?shape sh:property ?propertyShape . ?propertyShape sh:path ?property }
      OPTIONAL { ?widget rdfs:label ?label }
      OPTIONAL { { ?propertyShape sh:datatype ?acceptedDatatype } UNION { ?propertyShape sh:or/rdf:rest*/rdf:first/sh:datatype ?acceptedDatatype } }
      OPTIONAL { ?propertyShape mui:dateFormat ?acceptedDateFormat }
    }
    VALUES ?property { ${values} }
    OPTIONAL { GRAPH <${ontology}> { ?property rdfs:range ?range } }
  } LIMIT 200`);
  const dateUris=new Set(dateRows.map(row=>row.provider?.value??"").filter(valid));
  const datesByKey=new Map<string,DateProviderMatch>();
  for (const row of dateRows) {
    const property=row.property?.value??"",accepted=row.acceptedDatatype?.value,range=row.range?.value,acceptedFormat=row.acceptedDateFormat?.value;
    const data=datatypeEvidence[property]??[],formats=dateFormatEvidence[property]??[];
    const datatypeMatch=Boolean(accepted&&data.includes(accepted)&&(!range||range===accepted));
    const formatMatch=Boolean(acceptedFormat&&formats.some(item=>item.format===acceptedFormat&&item.count>0));
    if (!datatypeMatch&&!formatMatch) { facetProviderCheckpoint("05.CANDIDATE_VALIDATION","DATE","FAIL",{reason:"no-datatype-or-format-evidence"}); continue; }
    if (!valid(row.provider?.value??"")||!isProviderIconName(row.icon?.value??"")||!properties.includes(property)) { facetProviderCheckpoint("05.CANDIDATE_VALIDATION","DATE","FAIL",{reason:"invalid-provider-icon-or-property"}); continue; }
    facetProviderCheckpoint("05.CANDIDATE_VALIDATION","DATE","PASS",{reason:datatypeMatch?"datatype-match":"date-format-match"});
    const uri=row.provider?.value??"",key=uri+"|"+property;
    const prior=datesByKey.get(key);
    const dateFormats=formatMatch&&acceptedFormat?[...(prior?.dateFormats??[]),acceptedFormat]:prior?.dateFormats??[];
    datesByKey.set(key,{
      uri,property,label:row.label?.value??"Date/time range",icon:row.icon?.value??"",
      ...(dateFormats.length?{dateFormats:[...new Set(dateFormats)]}:{}),
    });
  }
  const dates:DateProviderMatch[]=[...datesByKey.values()];
  // Generic Calendar providers define SHACL datatype constraints instead of
  // naming particular properties. Materialize actual current-scope datatype
  // evidence and validate it against the provider's RDF shape in the browser.
  // Missing evidence never authorizes a widget. The user's approval gate below
  // remains mandatory, exactly as for Numeric and Tag Cloud.
  // A new/optional Calendar policy must not take down Numeric and Tag Cloud
  // on graph servers that cannot evaluate its SHACL discovery path.
  try {
  signal?.throwIfAborted();
  const inferredDateRows=await select("calendar-datatype", "mui:Provider Calendar datatype SPARQL", `${prefixes} SELECT DISTINCT ?provider ?shape ?label ?icon WHERE {
    GRAPH <${graph}> {
      ?provider a mui:Provider ; mui:icon ?icon ; mui:accepts ?shape ; mui:widget ?widget .
      ?widget a mui:DateRangeFacetWidget .
      ?shape a mui:InputShape .
      {
        ?shape sh:path ?inferredProperty .
      }
      UNION
      {
        ?shape sh:property/sh:path ?inferredProperty .
      }
      UNION
      {
        ?shape sh:or/rdf:rest*/rdf:first/sh:property/sh:path ?inferredProperty .
      }
      VALUES ?inferredProperty { mui:inferredDatatype mui:inferredDateFormat mui:inferredDatePredicate }
      OPTIONAL { ?widget rdfs:label ?label }
    }
  } LIMIT 30`);
  for (const row of inferredDateRows) {
    const uri=row.provider?.value??"",shape=row.shape?.value??"";
    if (!valid(uri) || !valid(shape) || !isProviderIconName(row.icon?.value)) continue;
    dateUris.add(uri);
    const shapeRows=await shapeRowsFor(shape,"DATE");
    for (const property of properties) {
      const evidence=unique((datatypeEvidence[property]??[]).filter(valid)).slice(0,100);
      const formats=unique((dateFormatEvidence[property]??[]).filter(item=>valid(item.format)&&Number.isSafeInteger(item.count)&&item.count>0).map(item=>item.format)).slice(0,100);
      if (!evidence.length&&!formats.length) continue;
      signal?.throwIfAborted();
      const report=await validateCalendarEvidence(shape,property,shapeRows,evidence,formats);
      if (report.conforms && !dates.some(item=>item.property===property && item.uri===uri)) {
        dates.push({uri,property,label:row.label?.value??"Date/time range",icon:row.icon?.value??"",...(formats.length?{dateFormats:formats}:{})});
      }
    }
  }
  } catch (error) {
    if (signal?.aborted) throw error;
    reportFailure("Calendar shape",error);
  }
  const statuses=await approvals([...dateUris],"DATE");
  signal?.throwIfAborted();
  const approved=new Set(statuses.filter(p=>p.status==="Approved").map(p=>p.uri));
  const temporal=dates.filter(p=>approved.has(p.uri));
  facetProviderCheckpoint("07.DISCOVERY_COMPLETE","DATE",temporal.length?"PASS":"FAIL",{candidateCount:dates.length,count:temporal.length,requestId:discoveryRequestId,endpoint:ctx.addr});
  console.info("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryRequestId,stage:"activation.discovery.complete",family:"DATE",endpoint:ctx.addr,candidateCount:dates.length,approvedCount:temporal.length,providerUris:dates.map(item=>item.uri),approvedProviderUris:temporal.map(item=>item.uri),status:temporal.length?"ready":"no-approved-provider"});
  console.info("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryRequestId,stage:"provider.matches.publish",family:"DATE",endpoint:ctx.addr,providerUris:temporal.map(item=>item.uri),propertyMatches:temporal.map(item=>({uri:item.uri,property:item.property,label:item.label,icon:item.icon}))});
  onFamily?.("temporal",{temporal,numeric:[],tags:[]});
  return {temporal,discovered:dates.map(p=>p.uri)};
  })().catch(error=>{reportFailure("Calendar",error);return {temporal:[],discovered:[]};});
  const numericDiscovery=(async()=>{
  signal?.throwIfAborted();
  const numericRows=await select("numeric", "mui:Provider Numeric SPARQL", `${prefixes} SELECT DISTINCT ?provider ?shape ?icon ?aggregate ?expression ?alias ?subjectSlot ?predicateSlot ?objectSlot ?coercion ?lexicalPattern WHERE {
    GRAPH <${graph}> { ?provider a mui:Provider ; mui:icon ?icon ; mui:accepts ?shape ; mui:widget ?widget ;
      mui:countProjection ?projection ; mui:countTriple ?triple .
      ?widget a mui:NumericRangeFacetWidget .
      OPTIONAL { ?provider mui:numericCoercion ?coercion ; mui:numericPattern ?lexicalPattern }
      ?projection mui:aggregate ?aggregate ; mui:expression ?expression ; mui:alias ?alias .
      ?triple mui:subjectSlot ?subjectSlot ; mui:predicateSlot ?predicateSlot ; mui:objectSlot ?objectSlot .
      ?shape a mui:InputShape .
      FILTER EXISTS {
        { ?shape sh:property/sh:qualifiedValueShape/sh:in/rdf:rest*/rdf:first ?numericDatatype .
          FILTER(?numericDatatype IN (<http://www.w3.org/2001/XMLSchema#integer>,
            <http://www.w3.org/2001/XMLSchema#decimal>,<http://www.w3.org/2001/XMLSchema#double>,
            <http://www.w3.org/2001/XMLSchema#float>)) }
        UNION { ?shape sh:or/rdf:rest*/rdf:first/sh:property/sh:path mui:inferredNumericLexical }
      }
    }
  } LIMIT 20`);
  const numericByUri=new Map<string,NumericEntry>();
  for(const row of numericRows){
    const uri=row.provider?.value??"",shape=row.shape?.value??"",aggregate=row.aggregate?.value??"",
      expression=row.expression?.value??"",alias=row.alias?.value??"";
    const coercible=row.coercion?.value===COERCIBLE_NUMERIC_MODE&&row.lexicalPattern?.value===NUMERIC_LEXICAL_PATTERN;
    const invalidReason = !valid(uri)||!valid(shape)||!isProviderIconName(row.icon?.value) ? "invalid-provider-shape-or-icon"
      : !["MIN","MAX","AVG","SUM"].includes(aggregate) ? "unsupported-aggregate"
      : (coercible?expression!==NUMERIC_FACET_PROJECTION:expression!=="xsd:decimal(?facetValue)") ? "invalid-projection-expression"
      : !/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(alias) ? "invalid-projection-alias"
      : row.subjectSlot?.value!=="view"||row.predicateSlot?.value!=="facetProperty"||row.objectSlot?.value!=="facetValue" ? "invalid-triple-slots" : "";
    if(invalidReason){facetProviderCheckpoint("05.CANDIDATE_VALIDATION","NUMERIC","FAIL",{reason:invalidReason});continue;}
    facetProviderCheckpoint("05.CANDIDATE_VALIDATION","NUMERIC","PASS",{reason:"projection-contract-valid"});
    const entry:NumericEntry=numericByUri.get(uri)??{uri,shape,icon:row.icon?.value??"",eligibleProperties:[],eligibleNodes:[],projections:[]};
    entry.projections.push({aggregate:aggregate as "MIN"|"MAX"|"AVG"|"SUM",
      expression:coercible?NUMERIC_FACET_PROJECTION:"xsd:decimal(?facetValue)",alias});
    numericByUri.set(uri,entry);
  }
  const numeric:NumericEntry[]=[...numericByUri.values()].filter(item=>item.projections.some(p=>p.alias==="min")&&item.projections.some(p=>p.alias==="max"));
  if(numeric.length&&input.queryXml?.includes("<query")){
    for(const entry of numeric){
      const shapeRows=await shapeRowsFor(entry.shape,"NUMERIC");
      for(const property of properties){
        const data=unique((Array.isArray(datatypeEvidence[property])?datatypeEvidence[property]:[]).filter(valid)).slice(0,100);
        const finiteEvidence=numericFiniteEvidence[property]===true;
        const lexicalEvidence=numericLexicalEvidence[property]===true;
        if(!finiteEvidence||!data.length)continue;
        signal?.throwIfAborted();
        const conform=await validate(entry.shape,property,shapeRows,data,lexicalEvidence);
        if(conform.conforms)entry.eligibleProperties.push(property);
      }
      // A Query Tree occurrence is eligible on its *own* returned RDF
      // datatype evidence. Two uses of one predicate may differ by scope.
      for(const node of nodes) {
        if(!properties.includes(node.iri) || !/^[a-z][a-z0-9]*$/.test(node.id))continue;
        const data=unique((input.nodeDatatypeEvidence?.[node.id]??[]).filter(valid)).slice(0,100);
        const finiteEvidence=input.nodeNumericFiniteEvidence?.[node.id]===true;
        const lexicalEvidence=input.nodeNumericLexicalEvidence?.[node.id]===true;
        if(!finiteEvidence||!data.length)continue;
        signal?.throwIfAborted();
        const conform=await validate(entry.shape,`urn:maestro:node:${node.id}`,shapeRows,data,lexicalEvidence);
        if(conform.conforms)(entry.eligibleNodes??=[]).push(node.id);
      }
    }
  }
  signal?.throwIfAborted();
  const eligibleNumeric=numeric.filter(p=>p.eligibleProperties.length>0 || (p.eligibleNodes?.length??0)>0);
  const statuses=await approvals(numeric.map(p=>p.uri),"NUMERIC");
  signal?.throwIfAborted();
  const approved=new Set(statuses.filter(p=>p.status==="Approved").map(p=>p.uri));
  const ready=eligibleNumeric.filter(p=>approved.has(p.uri)).map(({uri,icon,eligibleProperties,eligibleNodes,projections})=>({uri,icon,eligibleProperties,eligibleNodes,projections}));
  facetProviderCheckpoint("07.DISCOVERY_COMPLETE","NUMERIC",ready.length?"PASS":"FAIL",{candidateCount:numeric.length,eligibleCount:eligibleNumeric.length,count:ready.length});
  onFamily?.("numeric",{temporal:[],tags:[],numeric:ready});
  return {numeric:ready,discovered:eligibleNumeric.map(p=>p.uri)};
  })().catch(error=>{reportFailure("Numeric",error);return {numeric:[],discovered:[]};});
  const [calendar,numbers,tags]=await Promise.all([calendarDiscovery,numericDiscovery,tagDiscovery]);
  signal?.throwIfAborted();
  const matches:ProviderMatches={temporal:calendar.temporal,numeric:numbers.numeric,tags};
  // Positive eligibility precedes renderer publication; provenance does not
  // authorize it and cannot create a speculative match.
  onPotential?.(matches);
  if(input.queryXml?.includes("<query")&&input.queryXml.length<=200_000){
    const discovered=unique([...calendar.discovered,...numbers.discovered,...tags.map(p=>p.uri)]);
    const fresh=session?session.newProvenance(discovered,input.queryXml):discovered;
    if (fresh.length) {
      try {
        await writeClientProviderDiscovery(fresh,{component:UI_COMPONENT.personalPane,queryXml:input.queryXml},readSignal);
      } catch (error) {
        if (signal?.aborted) throw error;
        // Recording discovery provenance is separate from approving, matching,
        // and rendering an already approved provider. A read-only provider must
        // remain usable when the personal provenance update is unavailable.
        browserLog.warn("facet-provider.provenance.unavailable", error);
        onFailure?.(`Provenance: ${error instanceof Error?error.message:String(error)}`);
      }
    }
  }
  signal?.throwIfAborted();
  return matches;
}

"use client";
import { GRAPH, resolveGraph } from "@/constants";
/** Query-context SHACL Core, evaluated IN THE BROWSER against the RDF tree
 * linked from the exact current History visit. /sparql is transport only.
 * The Record validator uses the same rdf-validate-shacl processor and report
 * data contract; the visible report component is shared without duplication. */
import rdf from "@zazuko/env";
import { validateWithPreparedShaclValidator, personalShaclCacheScope } from "@/lib/shacl-prepared-cache";
import { getOrLoadPolicyRegistry } from "@/lib/policy-registry";
import { Writer } from "n3";
import { createBlankNodeLabelAllocator } from "@/lib/bnode";
import { personalContext, selectPersonal, type PersonalContext } from "@/lib/client-personal-sparql";
import { createSparqlBuilder } from "@/lib/sparql-builder";
import { VFCT } from "@/lib/history-query-rdf";
import { readShapeBatches, type ShapeRead } from "@/lib/shacl-shape-batch";
import type { ShaclValidationReport } from "@/lib/shacl-validation-report";

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const SH = "http://www.w3.org/ns/shacl#";
const BOOKMARK = "http://www.w3.org/2002/01/bookmark#";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const valid = (v: string) => v.length < 4096 && /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(v);
const safe = (v: string) => { if (!valid(v)) throw new Error("Invalid SHACL context IRI"); return `<${v}>`; };
type Cell = { type?: string; value?: string; datatype?: string; "xml:lang"?: string };
type Row = Record<string, Cell>;
type Triple = { subject: string; predicate: string; object: string; type: string; datatype?: string; lang?: string };
export type ValidatedHistoryQuery = { historyId: string; queryRoot: string; report: ShaclValidationReport; queryProviders: string[]; providerErrors?: string[] };

const toTerm = (value: Cell, bnode: (name: string) => string) => {
  if (value?.value === undefined) throw new Error("Incomplete SPARQL RDF term");
  if (value.type === "uri") return rdf.namedNode(value.value);
  if (value.type === "bnode") return rdf.blankNode(bnode(value.value));
  return value["xml:lang"] ? rdf.literal(value.value, value["xml:lang"]) : rdf.literal(value.value, rdf.namedNode(value.datatype || `${XSD}string`));
};
async function shapeRows(ctx:PersonalContext,shapes:readonly string[],signal:AbortSignal,operationClockId?:string):Promise<Map<string,ShapeRead>> {
  const ordered=[...new Set(shapes)].sort();
  const identity=JSON.stringify([personalShaclCacheScope(ctx),ctx.base,ordered]);
  return getOrLoadPolicyRegistry("query",identity,"shape-closure-batch",sharedSignal=>
    readShapeBatches(resolveGraph(GRAPH.SHACL_POLICIES,ctx.base),ordered,4001,
      (query,requestSignal)=>selectPersonal(query,ctx,requestSignal,"QueryContextValidation:Shapes",undefined,undefined,undefined,undefined,operationClockId),sharedSignal),signal);
}
function completeShape(rows:Map<string,ShapeRead>,shape:string):Row[]{
  const result=rows.get(shape);
  if(!result||!result.rows)throw result?.error??new Error(`SHACL shape ${shape} was not loaded.`);
  return result.rows;
}
/** The same SHACL Core algorithm as Record: explicit focus, actual RDF graph,
 * unsupported SHACL-SPARQL fails closed, N-Triples validation report. */
async function evaluate(shape: string, focus: string, shapeTriples: Row[], triples: Triple[], cacheScope=""): Promise<ShaclValidationReport> {
  const cacheKey=JSON.stringify([cacheScope,shape,focus,shapeTriples]);
  const buildShapes=()=>{
    const shapeNodes = createBlankNodeLabelAllocator("query_shape");
    const shapes = rdf.dataset();
    for (const row of shapeTriples) {
      if (!row.s || !row.p || !row.o) continue;
      const subject = toTerm(row.s, shapeNodes), predicate = toTerm(row.p, shapeNodes);
      if (subject.termType === "Literal" || predicate.termType !== "NamedNode") throw new Error("Invalid SHACL graph RDF term");
      shapes.add(rdf.quad(subject, predicate, toTerm(row.o, shapeNodes)));
    }
    const shapeNode = rdf.namedNode(shape);
    shapes.add(rdf.quad(shapeNode,rdf.namedNode(`${RDF}type`),rdf.namedNode(`${SH}NodeShape`)));
    shapes.add(rdf.quad(shapeNode,rdf.namedNode(`${SH}targetNode`),rdf.namedNode(focus)));
    if ([...shapes].some(q=>q.predicate.value === `${SH}sparql`))
      throw new Error("SHACL-SPARQL constraints require a supported evaluator; cannot report conformance from SHACL Core alone.");
    return shapes;
  };
  const data = rdf.dataset();
  const dataBlanks = createBlankNodeLabelAllocator("query_data");
  for (const triple of triples) {
    const subject = triple.subject.startsWith("_:") ? rdf.blankNode(dataBlanks(triple.subject)) : rdf.namedNode(triple.subject);
    const object = triple.type === "uri" ? rdf.namedNode(triple.object)
      : triple.type === "bnode" ? rdf.blankNode(dataBlanks(triple.object))
      : triple.lang ? rdf.literal(triple.object, triple.lang)
      : rdf.literal(triple.object, rdf.namedNode(triple.datatype || `${XSD}string`));
    data.add(rdf.quad(subject,rdf.namedNode(triple.predicate),object));
  }
  const result = await validateWithPreparedShaclValidator(cacheKey,buildShapes,validator=>validator.validate(data));
  const violations = result.results.map(v=>({ path:v.path?.value ?? "",
    message: Array.isArray(v.message) ? v.message.map(m=>typeof m === "string"?m:m.value).join("; ") : String(v.message ?? "SHACL constraint violation"),
    ...(v.value ? {value:v.value.value} : {}) }));
  const reportNTriples = await new Promise<string>((resolve,reject)=>{
    const writer = new Writer({format:"N-Triples"});
    writer.addQuads([...result.dataset]);
    writer.end((error,text)=>error?reject(error):resolve(text??""));
  });
  return { complete:true, conforms:result.conforms, message: result.conforms ? "SHACL Core validation passed." : `${violations.length} SHACL Core violation(s).`,
    violations, unsupportedConstraints:[], optionalMissing:[], reportNTriples, standard:"SHACL Core" };
}
function mergeReports(reports: ShaclValidationReport[]): ShaclValidationReport {
  return { complete:reports.every(r=>r.complete), conforms:reports.every(r=>r.complete && r.conforms),
    message:reports.every(r=>r.complete && r.conforms)
      ? `Current History query conforms to ${reports.length} contextual SHACL shape(s).`
      : `Current History query fails ${reports.filter(r=>!r.complete || !r.conforms).length} contextual SHACL shape(s).`,
    violations:reports.flatMap(r=>r.violations), optionalMissing:reports.flatMap(r=>r.optionalMissing ?? []),
    unsupportedConstraints:reports.flatMap(r=>r.unsupportedConstraints), reportNTriples:reports.map(r=>r.reportNTriples??"").join("\n"), standard:"SHACL Core" };
}

type PreparedHistoryQueryRdf={ctx:PersonalContext;root:string;data:Triple[]};
function queryContextRegistryIdentity(ctx:PersonalContext,historyId:string,queryXml:string){return JSON.stringify([personalShaclCacheScope(ctx),ctx.base,historyId,queryXml.trim()]);}
async function prepareHistoryQueryRdf(ctx:PersonalContext,historyId:string,queryXml:string,signal:AbortSignal,operationClockId?:string):Promise<PreparedHistoryQueryRdf>{
  safe(historyId);
  const historyGraph=safe(`${resolveGraph(GRAPH.HISTORY, ctx.base)}`);
  // No legacy History conversion or fallback. Every new visit has an explicit
  // bookmark:recalls link and a structured query tree from the initial INSERT DATA.
  const visitQuery=createSparqlBuilder().buildQuery({kind:"select",projections:["?root","?xml"],
    prefixes:[{prefix:"vfct",iri:VFCT},{prefix:"bookmark",iri:BOOKMARK}],
    where:[`GRAPH ${historyGraph} { ${safe(historyId)} a vfct:QueryHistoryVisit ; vfct:historyQueryXML ?xml ; bookmark:recalls ?root . }`],limit:2});
  const visits=await selectPersonal(visitQuery,ctx,signal,"QueryContextValidation:History",undefined,undefined,undefined,undefined,operationClockId) as Row[];
  if(visits.length!==1 || !visits[0].root?.value || !visits[0].xml?.value)
    throw new Error("Current History visit is missing its structured query RDF; legacy XML-only visits are unsupported.");
  const root=visits[0].root.value;safe(root);
  // A stale visit from a previous live query must never validate the new one.
  if(visits[0].xml.value.trim()!==queryXml.trim()) throw new Error("History visit does not match the current live FCT query.");
  const dataQuery=createSparqlBuilder().buildQuery({kind:"select",projections:["?s","?p","?o"],
    prefixes:[{prefix:"vfct",iri:VFCT},{prefix:"bookmark",iri:BOOKMARK}],
    where:[`GRAPH ${historyGraph} {
      ${safe(historyId)} bookmark:recalls ${safe(root)} .
      ${safe(root)} (vfct:child|vfct:attribute)* ?s . ?s ?p ?o .
    }`],limit:10001});
  const dataRows=await selectPersonal(dataQuery,ctx,signal,"QueryContextValidation:Data",undefined,undefined,undefined,undefined,operationClockId) as Row[];
  if (!dataRows.length || dataRows.length >=10001) throw new Error("History query RDF is empty or incomplete.");
  const data:Triple[]=dataRows.filter(row=>row.s?.value && row.p?.value && row.o?.value!==undefined).map(row=>({
    subject:row.s.value!, predicate:row.p.value!, object:row.o.value!, type:row.o.type??"literal",datatype:row.o.datatype,lang:row.o["xml:lang"] }));

 return{ctx,root,data};
}
async function discoverProvidersForPreparedQuery(prepared:PreparedHistoryQueryRdf,signal:AbortSignal,operationClockId?:string):Promise<{queryProviders:string[];providerErrors:string[]}>{
 const{ctx,root,data}=prepared;const loadedShapes=new Map<string,ShapeRead>();const historyGraph=safe(`${resolveGraph(GRAPH.HISTORY,ctx.base)}`);
  const policyGraph=safe(resolveGraph(GRAPH.SHACL_POLICIES,ctx.base));
  const providerQuery=createSparqlBuilder().buildQuery({kind:"select",
    projections:["?provider","?shape","(MAX(?envelopeFlag) AS ?envelope)"],
    prefixes:[{prefix:"sh",iri:SH},{prefix:"mui",iri:MUI},{prefix:"vfct",iri:VFCT}],
    where:[
      `GRAPH ${policyGraph} { ?provider a mui:Provider ; mui:accepts ?shape . }`,
      `{
        { GRAPH ${policyGraph} { ?shape a mui:InputShape ; sh:property/sh:path ?contextPath . } VALUES ?contextPath { mui:query mui:focus } VALUES ?envelopeFlag { 1 } }
        UNION
        {
          {
            { GRAPH ${policyGraph} { ?shape sh:targetClass vfct:query . } }
            UNION { GRAPH ${policyGraph} { ?shape sh:class vfct:query . } }
            UNION { GRAPH ${policyGraph} { ?shape sh:targetNode ${safe(root)} . } }
            UNION { GRAPH ${policyGraph} { ?shape sh:targetSubjectsOf ?p . } GRAPH ${historyGraph} { ${safe(root)} ?p ?o . } }
            UNION { GRAPH ${policyGraph} { ?shape sh:targetObjectsOf ?p . } GRAPH ${historyGraph} { ?s ?p ${safe(root)} . } }
          }
          VALUES ?envelopeFlag { 0 }
        }
      }`,
    ],groupBy:["?provider","?shape"],orderBy:["?provider","?shape"],limit:101});
  const providerRows=await selectPersonal(providerQuery,ctx,signal,"QueryContextValidation:Providers",undefined,undefined,undefined,undefined,operationClockId);
  if(providerRows.length>=101) throw new Error("More than 100 query-target providers; discovery incomplete.");
  const matches:string[]=[];
  const providerErrors:string[]=[];
  // The History RDF identifies the one actual view carrier. An input shape
  // declaring mui:query / mui:focus is evaluated against an ephemeral envelope,
  // not guessed from a provider URI. Nothing is written to the personal graph.
  const viewNodes = new Set(data.filter(t => t.predicate === `${RDF}type` && t.object === `${VFCT}view`).map(t => t.subject));
  const carriers = [...new Set(data.filter(t => t.predicate === `${VFCT}child` && viewNodes.has(t.object)).map(t => t.subject))];
  const envelope = `${root}/provider-input`;
  const contextData: Triple[] = [...data, {subject:envelope,predicate:`${MUI}query`,object:root,type:"uri"},
    ...carriers.map(object => ({subject:envelope,predicate:`${MUI}focus`,object,type:"uri"}))];
  const providerShapes=[...new Set(providerRows.map(row=>row.shape?.value??""))].filter(valid);
  const missing=providerShapes.filter(shape=>!loadedShapes.has(shape));
  for(const [shape,result] of await shapeRows(ctx,missing,signal))loadedShapes.set(shape,result);
  const outcomes = new Map<string,boolean>();
  // A provider with several applicable declared shapes must not pass because
  // only one of those shapes happened to conform. Fail closed on its errors.
  for(const row of providerRows){
    signal.throwIfAborted();
    const provider=row.provider?.value??"",shape=row.shape?.value??"";
    if(!valid(provider))continue;
    if(!valid(shape)){outcomes.set(provider,false);providerErrors.push(`${provider}: invalid SHACL shape identity.`);continue;}
    try {
      const shapeData=completeShape(loadedShapes,shape);
      const isEnvelope = ["true","1"].includes(row.envelope?.value ?? "");
      const check=await evaluate(shape,isEnvelope?envelope:root,shapeData,isEnvelope?contextData:data,personalShaclCacheScope(ctx));
      outcomes.set(provider,(outcomes.get(provider)??true) && check.complete && check.conforms);
    } catch(error) {
      signal.throwIfAborted(); outcomes.set(provider,false);
      providerErrors.push(`${provider}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const [provider,conforms] of outcomes) if (conforms) matches.push(provider);
  signal.throwIfAborted();
  if((await personalContext()).session!==ctx.session)throw new Error("Personal user session changed.");

 return{queryProviders:matches,providerErrors};
}
/** Provider discovery is independent of Query policy conformance. It still
 * reconstructs the exact persisted History RDF and checks provider SHACL input
 * shapes plus effective approval before returning an eligible provider. */
export async function discoverCurrentHistoryQueryProviders(historyId:string,queryXml:string,signal:AbortSignal,operationClockId?:string,approvalRevision=0):Promise<{historyId:string;queryRoot:string;queryProviders:string[];providerErrors:string[]}>{
 safe(historyId);const ctx=await personalContext();const base=queryContextRegistryIdentity(ctx,historyId,queryXml);
 const prepared=await getOrLoadPolicyRegistry("query",base,"history-rdf",shared=>prepareHistoryQueryRdf(ctx,historyId,queryXml,shared,operationClockId),signal);
 const identity=JSON.stringify([base,approvalRevision]);
 const result=await getOrLoadPolicyRegistry("query",identity,"mui:Provider",shared=>discoverProvidersForPreparedQuery(prepared,shared,operationClockId),signal,"providers");
 signal.throwIfAborted();if((await personalContext()).session!==ctx.session)throw new Error("Personal user session changed.");
 return{historyId,queryRoot:prepared.root,...result};
}

export async function validateCurrentHistoryQuery(historyId:string,queryXml:string,signal:AbortSignal,operationClockId?:string,approvalRevision=0):Promise<ValidatedHistoryQuery>{
 safe(historyId);const ctx=await personalContext();const base=queryContextRegistryIdentity(ctx,historyId,queryXml);
 const prepared=await getOrLoadPolicyRegistry("query",base,"history-rdf",shared=>prepareHistoryQueryRdf(ctx,historyId,queryXml,shared,operationClockId),signal);
 const{root,data}=prepared;const historyGraph=safe(`${resolveGraph(GRAPH.HISTORY,ctx.base)}`);
  // Find standard SHACL Core targets for the QUERY root (not just result URIs).
  // This is separate from provider input shapes, which are evaluated *after*.
  const targetQuery=createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?shape"],
    prefixes:[{prefix:"sh",iri:SH},{prefix:"mui",iri:MUI},{prefix:"vfct",iri:VFCT}],
    where:[`GRAPH <${resolveGraph(GRAPH.SHACL_POLICIES,ctx.base)}> {
      ?shape a sh:NodeShape .
      FILTER NOT EXISTS { ?provider mui:accepts ?shape }
      FILTER(
        EXISTS { ?shape sh:targetNode ${safe(root)} } ||
        EXISTS { ?shape sh:targetClass vfct:query } ||
        EXISTS { ?shape sh:targetSubjectsOf ?p . GRAPH ${historyGraph} { ${safe(root)} ?p ?o } } ||
        EXISTS { ?shape sh:targetObjectsOf ?p . GRAPH ${historyGraph} { ?s ?p ${safe(root)} } }
      )
    }`],orderBy:["?shape"],limit:101});
  const targets=await getOrLoadPolicyRegistry("query",base,"query-target-shapes",sharedSignal=>selectPersonal(targetQuery,ctx,sharedSignal,"QueryContextValidation:Targets",undefined,undefined,undefined,undefined,operationClockId),signal);
  if(targets.length>=101) throw new Error("Too many query-context SHACL shapes; discovery incomplete.");
  if(!targets.length) throw new Error("No SHACL shape targets the current History query RDF. Seed the query-context shape.");
  const targetShapes=[...new Set(targets.map(target=>target.shape?.value??""))];
  if(targetShapes.some(shape=>!valid(shape)))throw new Error("Invalid query-context SHACL target.");
  const loadedShapes=await shapeRows(ctx,targetShapes,signal,operationClockId);
  const reports:ShaclValidationReport[]=[];
  for(const shape of targetShapes){signal.throwIfAborted();
    reports.push(await evaluate(shape,root,completeShape(loadedShapes,shape),data,personalShaclCacheScope(ctx)));}
  if(!reports.length) throw new Error("No usable query-context SHACL shapes were returned.");
  const report=mergeReports(reports);
  if(!report.conforms) return {historyId,queryRoot:root,report,queryProviders:[]};
 const identity=JSON.stringify([base,approvalRevision]);
 const providerResult=await getOrLoadPolicyRegistry("query",identity,"mui:Provider",shared=>discoverProvidersForPreparedQuery(prepared,shared,operationClockId),signal,"providers");
 signal.throwIfAborted();if((await personalContext()).session!==ctx.session)throw new Error("Personal user session changed.");
 return{historyId,queryRoot:root,report,...providerResult};
}

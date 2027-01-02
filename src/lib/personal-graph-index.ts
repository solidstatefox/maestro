/** Public SD/VoID metadata contract. All graph names are RDF IRIs, not strings. */
import {GRAPH,resolveGraph} from '../constants';
import {createSparqlBuilder} from './sparql-builder';
import {isPersonalGraph,type GraphStatistics} from './personal-graph-tree';
import {inspectPersonalUpdateGraphs,explicitPersonalGraphDropTarget} from './personal-update-graph-guard';
const SD='http://www.w3.org/ns/sparql-service-description#';
const VOID='http://rdfs.org/ns/void#';
const RDF='http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const PROV='http://www.w3.org/ns/prov#';
const DCT='http://purl.org/dc/terms/';
const iri=(value:string)=>`<${value}>`;
const named=iri(SD+'namedGraph'),name=iri(SD+'name'),description=iri(SD+'graph'),triples=iri(VOID+'triples'),type=iri(RDF+'type');
export const indexGraph=(base:string)=>resolveGraph(GRAPH.INDEX,base);
const collection=(base:string)=>iri(indexGraph(base)+'#collection');
const marker=(base:string)=>iri(indexGraph(base)+'#maestro-bootstrap');
const activity=iri(PROV+'Activity');
const graph=(base:string)=>iri(indexGraph(base));
const statisticTerms=[['count','n',triples],['subjects','ns',iri(VOID+'distinctSubjects')],['predicates','np',iri(VOID+'properties')],['objects','no',iri(VOID+'distinctObjects')]] as const;
function requireGraph(base:string,target:string){if(!isPersonalGraph(base,target))throw new Error('Graph outside personal namespace.');}
export function subgraphIri(base:string,parent:string,suffix:string){
  requireGraph(base,parent);
  if(parent===indexGraph(base)||parent.startsWith(indexGraph(base)+'/')||parent.startsWith(indexGraph(base)+'#'))throw new Error('The graph index namespace is reserved.');
  if(!/^[A-Za-z0-9_~.-]{1,255}(?![\s\S])/.test(suffix)||suffix==='.'||suffix==='..')throw new Error('Enter one graph suffix (letters, digits, hyphen, underscore, dot or tilde).');
  const target=parent+(parent.endsWith('/')?'':'/')+suffix;requireGraph(base,target);if(target===indexGraph(base))throw new Error('The graph index is reserved.');return target;
}
/** Keep aggregate witnesses in standalone SELECTs. Virtuoso can return
 * inconsistent scalar subquery bindings when joined to OPTIONAL entries. */
export function catalogWitnessSelect(base:string,kind:'members'|'triples'){
  const where=kind==='members'?`GRAPH ${graph(base)} { ${collection(base)} ${named} ?entry . }`:`GRAPH ${iri(indexGraph(base))} { ?s ?p ?o . }`;
  return createSparqlBuilder().buildQuery({kind:"select",projections:[kind==='members'?"(COUNT(DISTINCT ?entry) AS ?n)":"(COUNT(*) AS ?n)"],where:[where]});
}
export function catalogSelect(base:string){
  const optional=statisticTerms.map(([,v,p])=>`OPTIONAL { ?description ${p} ?${v} . }`).join(" ");
  const branch=`{ GRAPH ${graph(base)} { ${collection(base)} ${named} ?entry . OPTIONAL { ?entry ${name} ?g . } OPTIONAL { ?entry ${description} ?description . ${optional} } } }
    UNION
    { GRAPH ${graph(base)} { ${marker(base)} ${type} ${activity} . } BIND(1 AS ?boot) }`;
  return createSparqlBuilder().buildQuery({kind:"select",projections:["?entry","?g","?description","?n","?ns","?np","?no","?boot"],where:[branch],orderBy:["?g"]});
}
export function bootstrapSelect(base:string,targets:readonly string[]){
  targets.forEach(g=>requireGraph(base,g));
  const branches=targets.map(g=>`{ BIND(${iri(g)} AS ?g) FILTER EXISTS { GRAPH ${iri(g)} { ?s ?p ?o . } } }`);
  return createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?g"],where:[branches.join(" UNION ")],orderBy:["?g"]});
}
export function bootstrapMarkerUpdate(base:string){
  const triples=`${collection(base)} ${type} ${iri(SD+'GraphCollection')} . ${collection(base)} ${iri(DCT+'title')} "Personal Graph Index" . ${marker(base)} ${type} ${activity} .`;
  return createSparqlBuilder().buildQuery({kind:"update",insertData:`GRAPH ${graph(base)} { ${triples} }`,where:[]});
}
export function graphCountSelect(base:string,target:string){
  requireGraph(base,target);
  return createSparqlBuilder().buildQuery({kind:"select",projections:["(COUNT(*) AS ?n)"],where:[`GRAPH ${iri(target)} { ?s ?p ?o . }`]});
}
export function graphStatisticsSelect(base:string,target:string){
  requireGraph(base,target);
  return createSparqlBuilder().buildQuery({kind:"select",projections:["(COUNT(*) AS ?n)","(COUNT(DISTINCT ?s) AS ?ns)","(COUNT(DISTINCT ?p) AS ?np)","(COUNT(DISTINCT ?o) AS ?no)"],where:[`GRAPH ${iri(target)} { ?s ?p ?o . }`]});
}
async function entries(base:string,targets:readonly string[]){
  return Promise.all([...new Set(targets)].map(async target=>{
    requireGraph(base,target);const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(target));
    const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    return `(${iri(target)} ${iri(indexGraph(base)+'#named-'+id)} ${iri(indexGraph(base)+'#graph-'+id)})`;
  }));
}
/** Reuse third-party descriptions already registered for the name. Registration
 * alone preserves existing counts; mutation invalidates them or sets a verified count. */
export async function catalogUpsert(base:string,targets:readonly string[],mode:'register'|'invalidate'|number|GraphStatistics){
  if(!targets.length)return undefined;
  const values:GraphStatistics|undefined=typeof mode==='number'?(mode===0?{count:0,subjects:0,predicates:0,objects:0}:{count:mode}):typeof mode==='object'?mode:undefined;
  if(values)for(const [key] of statisticTerms){const n=values[key];if(n!==null&&n!==undefined&&(!Number.isSafeInteger(n)||n<0||(key!=='count'&&values.count!==null&&n>values.count)))throw new Error('Invalid graph statistics.');}
  const rows=await entries(base,targets);
  const existing=`OPTIONAL { GRAPH ${graph(base)} { ${collection(base)} ${named} ?existing . ?existing ${name} ?g . OPTIONAL { ?existing ${description} ?oldDescription . } } }`;
  const del=mode==='register'?'':`GRAPH ${graph(base)} { ${statisticTerms.map(([,v,p])=>`?d ${p} ?old_${v} .`).join(' ')} }`;
  const count=values?statisticTerms.map(([key,,p])=>values[key]===null||values[key]===undefined?'':`?d ${p} ${values[key]} .`).join(' '):'';
  const insert=`GRAPH ${graph(base)} {
    ${collection(base)} ${type} ${iri(SD+'GraphCollection')} ; ${named} ?e .
    ?e ${type} ${iri(SD+'NamedGraph')} ; ${name} ?g ; ${description} ?d .
    ?d ${type} ${iri(SD+'Graph')} . ${count}
  }`;
  const where=`VALUES (?g ?newEntry ?newDescription) { ${rows.join(' ')} } ${existing}
    BIND(COALESCE(?existing,?newEntry) AS ?e) BIND(COALESCE(?oldDescription,?newDescription) AS ?d)
    ${mode==='register'?'':statisticTerms.map(([,v,p])=>`OPTIONAL { GRAPH ${graph(base)} { ?d ${p} ?old_${v} . } }`).join(' ')}`;
  return createSparqlBuilder().buildQuery({kind:"update",...(del?{delete:del}:{}),insert,where:[where]});
}
/** Unlink named graph entries, without deleting third-party descriptions that
 * may be linked elsewhere. Counts on detached descriptions are not consumed. */
export function catalogDrop(base:string,target:string){
  requireGraph(base,target);
  const pattern=`${collection(base)} ${named} ?entry . ?entry ${name} ${iri(target)} .`;
  return createSparqlBuilder().buildQuery({kind:"update",delete:`GRAPH ${graph(base)} { ${collection(base)} ${named} ?entry . }`,where:[`GRAPH ${graph(base)} { ${pattern} }`]});
}
/** Only the explicit write templates, not WHERE-only graph references. */
export function indexMutation(base:string,update:string):{targets:string[];mode:'invalidate'|0|'drop'}|undefined{
  const {structure}=inspectPersonalUpdateGraphs(update);
  const drop=explicitPersonalGraphDropTarget(update);
  const where=/\bWHERE\b/i.exec(structure);
  const head=where&&!/^\s*DELETE\s+WHERE\b/i.test(structure)?update.slice(0,where.index):update;
  const targets=[...new Set(inspectPersonalUpdateGraphs(head).graphs)].filter(g=>g!==indexGraph(base)&&isPersonalGraph(base,g));
  if(!targets.length)return undefined;
  return {targets,mode:drop?'drop':/^\s*CLEAR\b/i.test(structure)?0:'invalidate'};
}

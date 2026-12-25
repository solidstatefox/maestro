/** Exact Sankey-shaped evidence, not Sankey's display-limited flow graph. */
import type { SankeyTerm } from "../sankey-coverage";
import { sankeyTermKey, type SankeyTreeEdge } from "../sankey-query-tree";
import { observedSankeyEdge, sankeyEvidencePaths } from "../sankey-evidence";
import type { TensorAuthoringPlan, TensorEvidenceBranch, PrototypeAxis } from "./compiler";
import { MAESTRO_OTHER_TIMEOUT_LABEL } from "../maestro-query-timeouts";
export type TensorEvidenceProjection = Readonly<{columns: readonly Readonly<{branchId:string;column:string}>[];paths:readonly (readonly string[])[];rootColumn:string;countColumn:string;maxRows:number}>;
export type EvidenceRow = Readonly<{root:SankeyTerm;bindings:Readonly<Record<string,SankeyTerm>>}>;
export type CorrelatedEdge = SankeyTreeEdge & {root:SankeyTerm;row:number};
export type TensorEvidence = Readonly<{scope:string;rows:readonly EvidenceRow[];edges:readonly CorrelatedEdge[];complete:true}>;
export type EvidenceResponse = Readonly<{status:number;partial:boolean;scope:string;payload:unknown}>;
const XSD="http://www.w3.org/2001/XMLSchema#", RDF="http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const bad=(m:string):never=>{throw new Error(`Tensor evidence: ${m}`);};
const iri=(v:string)=>/^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^`\\\u0000-\u0020]*$/.test(v);
const record=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=="object"||Array.isArray(v))return bad("invalid result object");return v as Record<string,unknown>;};
function term(value:unknown,scope:string):SankeyTerm {
  const v=record(value), type=v.type, lexical=v.value;
  if(typeof lexical!=="string")return bad("invalid RDF lexical value");
  if(type==="uri"){if(!iri(lexical))return bad("invalid resource IRI");return Object.freeze({type,value:lexical});}
  if(type==="bnode"){if(!lexical)return bad("empty blank-node label");return Object.freeze({type,value:lexical,scope});}
  if(type!=="literal"&&type!=="typed-literal")return bad("unknown RDF term kind");
  const lang=v["xml:lang"];
  if(lang!==undefined&&(typeof lang!=="string"||!(/^[A-Za-z]+(?:-[A-Za-z0-9]+)*$/.test(lang))))return bad("invalid RDF language");
  const dt=v.datatype??(lang?RDF+"langString":XSD+"string");
  if(typeof dt!=="string"||!iri(dt)||(lang&&dt!==RDF+"langString")||(!lang&&dt===RDF+"langString"))return bad("invalid RDF datatype");
  return Object.freeze({type:"literal",value:lexical,datatype:dt,...(typeof lang==="string"?{lang:lang.toLowerCase()}:{})});
}
function count(value:unknown):number {
  const v=record(value);if((v.type!=="literal"&&v.type!=="typed-literal")||typeof v.value!=="string"||!/^\d+$/.test(v.value))return bad("missing exact row count");
  const n=Number(v.value);if(!Number.isSafeInteger(n))return bad("row count outside safe range");return n;
}
export function decodeTensorEvidence(plan:TensorAuthoringPlan,projection:TensorEvidenceProjection,response:EvidenceResponse,signal?:AbortSignal):TensorEvidence {
  signal?.throwIfAborted();
  if(response.status!==200||response.partial||!response.scope)bad("incomplete or unverified upstream response");
  const payload=record(response.payload);
  if(payload.incomplete===true)bad("incomplete or unverified upstream response");
  const head=record(payload.head),result=record(payload.results);
  const columnByBranch=new Map(projection.columns.map(c=>[c.branchId,c.column]));
  const paths=sankeyEvidencePaths(plan.branches);
  if(JSON.stringify(projection.paths)!==JSON.stringify(paths.map(path=>path.map(b=>b.id))))bad("invalid relationship path projection");
  const pathSets=paths.map(path=>({branches:path,ids:new Set(path.map(b=>b.id))}));
  const hardIds=new Set(paths.flatMap(path=>path.filter(b=>b.hardRid).map(b=>b.id)));
  const observedHard=new Map<string,Set<string>>();
  const expectedColumns=[projection.rootColumn,projection.countColumn,...projection.columns.map(c=>c.column)];
  const vars=head.vars;
  if(!Array.isArray(vars)||vars.length!==expectedColumns.length||expectedColumns.some(c=>!vars.includes(c)))bad("unexpected evidence columns");
  if(!Array.isArray(result.bindings)||!result.bindings.length) return bad("missing count witness");
  const raw=result.bindings as unknown[];const total=count(record(raw[0])[projection.countColumn]);
  if(total>projection.maxRows)bad(`evidence exceeds the configured ${projection.maxRows.toLocaleString()}-row Sheet limit; truncation witness found`);
  if(raw.length!==Math.max(total,1))bad(`row count mismatch; response is truncated. If the upstream query timed out, try increasing the "${MAESTRO_OTHER_TIMEOUT_LABEL}" timeout in Maestro controls > Query timeouts.`);
  const rows:EvidenceRow[]=[],keys=new Set<string>();
  const terms=new Map<string,SankeyTerm>();
  const intern=(value:unknown)=>{const t=term(value,response.scope),key=sankeyTermKey(t);const prior=terms.get(key);if(prior)return prior;terms.set(key,t);return t;};
  for(const item of raw){
    signal?.throwIfAborted();const r=record(item);
    if(count(r[projection.countColumn])!==total||Object.keys(r).some(k=>!expectedColumns.includes(k)))bad("inconsistent count or unexpected binding");
    if(!total){if(Object.keys(r).some(k=>k!==projection.countColumn))bad("nonempty evidence with zero witness");continue;}
    const root=intern(r[projection.rootColumn]);if(root.type!=="uri"&&root.type!=="bnode")bad("candidate root must be a resource");
    const bindings:Record<string,SankeyTerm>=Object.create(null);
    const descend=(bs:readonly TensorEvidenceBranch[],parent:SankeyTerm|undefined)=>{for(const b of bs){
      const c=columnByBranch.get(b.id);if(!c)return bad(`missing projection for ${b.id}`);
      const child=r[c]===undefined?undefined:intern(r[c]);
      if(child&&!parent)bad("child binding without its actual parent");
      if(child&&parent){bindings[b.id]=child;}
      descend(b.children,child);
    }};descend(plan.branches,root);
    const boundIds=Object.keys(bindings);
    // A row may contain several sibling projections (for example RGB
    // derived BINDs). Validate each bound relationship against a rooted path:
    // its mandatory ancestors must be present, but sibling/descendant paths
    // are independent and need not be bound in this factorized row.
    const validBoundPaths=boundIds.every(id=>pathSets.some(path=>{
      const index=path.branches.findIndex(branch=>branch.id===id);
      return index>=0&&path.branches.slice(0,index+1).every(branch=>!branch.hardRid||bindings[branch.id]!==undefined);
    }));
    // Factorization permits one ordinary RDF child path per parent row.
    // Multiple sibling bindings are valid together only when every sibling is
    // a derived BIND; those are independent projections, not RDF path joins.
    const hasSiblingProduct=(branches:readonly TensorEvidenceBranch[],enforceSiblingConstraint=true):boolean=>{
      const bound=branches.filter(branch=>bindings[branch.id]!==undefined);
      // Multiple root properties are independent candidate axes, not a joined
      // RDF child product. Apply the sibling-product guard only below a bound
      // relationship, where branches share the same RDF parent resource.
      return (enforceSiblingConstraint&&bound.length>1&&!bound.every(branch=>branch.derived))
        ||bound.some(branch=>hasSiblingProduct(branch.children,true));
    };
    if(!validBoundPaths||hasSiblingProduct(plan.branches,false))bad("evidence row is not a valid correlated relationship path");
    if(hardIds.size){const rootKey=sankeyTermKey(root),seen=observedHard.get(rootKey)??new Set<string>();
      for(const id of boundIds)if(hardIds.has(id))seen.add(id);observedHard.set(rootKey,seen);}
    const key=JSON.stringify([sankeyTermKey(root),projection.columns.map(c=>bindings[c.branchId]?sankeyTermKey(bindings[c.branchId]):null)]);
    if(keys.has(key))bad("duplicate DISTINCT evidence row");keys.add(key);
    rows.push(Object.freeze({root,bindings:Object.freeze(bindings)}));
  }
  for(const seen of observedHard.values())if(seen.size!==hardIds.size)bad("evidence row is not a valid correlated relationship path: hard relationship was not witnessed for a candidate root");
  signal?.throwIfAborted();return Object.freeze({scope:response.scope,rows:Object.freeze(rows),
    // Diagnostic projection is computed only on demand. Ranking needs rows,
    // not a second object graph for every bound relationship.
    get edges(): readonly CorrelatedEdge[] {
      const edges:CorrelatedEdge[]=[];
      for(let row=0;row<rows.length;row++){
        const {root,bindings}=rows[row];
        const descend=(bs:readonly TensorEvidenceBranch[],parent:SankeyTerm|undefined)=>{for(const b of bs){const child=bindings[b.id];if(child&&parent&&!b.derived)edges.push({...observedSankeyEdge(b,parent,child),root,row});descend(b.children,child);}};
        descend(plan.branches,root);
      }
      return Object.freeze(edges);
    },complete:true});
}
export type CandidateObject = Readonly<{term:SankeyTerm;witnessRows:readonly number[];axes:readonly CandidateAxis[]}>;
export type CandidateAxis = Readonly<{branchId:string;objects:readonly CandidateObject[];missing:boolean}>;
export type CandidateTensor = Readonly<{root:SankeyTerm;witnessRows:readonly number[];axes:readonly CandidateAxis[]}>;
/** Expand the actual same-parent candidate objects, retaining every row
 * witness. No interpolation, pooling, comparison, scoring or chart limits. */
export function expandFeatureTree(plan:TensorAuthoringPlan,evidence:TensorEvidence,signal?:AbortSignal):readonly CandidateTensor[] {
  if(evidence.complete!==true)bad("incomplete evidence cannot be expanded");
  const group=(indexes:readonly number[],get:(r:EvidenceRow)=>SankeyTerm|undefined)=>{
    const map=new Map<string,{term:SankeyTerm;indexes:number[]}>();for(const i of indexes){signal?.throwIfAborted();const t=get(evidence.rows[i]);if(!t)continue;const k=sankeyTermKey(t);let g=map.get(k);if(!g)map.set(k,g={term:t,indexes:[]});g.indexes.push(i);}return [...map.values()];
  };
  const expand=(axes:readonly PrototypeAxis[],indexes:readonly number[]):CandidateAxis[]=>axes.map(axis=>{
    const objects=group(indexes,r=>r.bindings[axis.branch.id]).map(g=>Object.freeze({term:g.term,witnessRows:Object.freeze(g.indexes),axes:Object.freeze(expand(axis.features[0]?.children??[],g.indexes))}));
    return Object.freeze({branchId:axis.branch.id,objects:Object.freeze(objects),missing:objects.length===0});
  });
  return Object.freeze(group(evidence.rows.map((_,i)=>i),r=>r.root).map(g=>Object.freeze({root:g.term,witnessRows:Object.freeze(g.indexes),axes:Object.freeze(expand(plan.prototype.axes,g.indexes))})));
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Parser } from 'n3';
import { TensorRegistry, MUI, type ExecutionAdapters } from '../src/lib/tensor/registry';
import type { SeedTerm, SeedTriple } from '../src/lib/seed-rdf-types';
import type { SankeyTerm } from '../src/lib/sankey-coverage';
import type { PrototypeAxis, PrototypeFeature } from '../src/lib/tensor/compiler';
import type { AxisSpecification, PolygonSpecification, FunctionReference } from '../src/lib/tensor/axis-specification';
import type { CandidateTensor, CandidateAxis, CandidateObject } from '../src/lib/tensor/evidence';
import { hydrateMaestroKinds, clearMaestroKinds, snapshotMaestroKinds } from '../src/lib/maestro-kinds';
import { resolveTensorOperand } from '../src/lib/tensor/operand';
import { parseAxisParameter } from '../src/lib/tensor/axis-specification';
import { traceBadges } from '../src/lib/tensor/resemblance-presentation';
import { executeTensorPlan, previewCustomAggregation, type TensorExecutorOptions, type MaterializedTensorPlan } from '../src/lib/tensor/executor';
const manifest = JSON.parse(readFileSync('graph/manifest.json','utf8')) as Record<string,string>;
const seed: SeedTriple[] = Object.entries(manifest).filter(([,v])=>v==='tensor').flatMap(([f])=>{
  const quads = new Parser({format:'Turtle'}).parse(readFileSync('graph/'+f,'utf8'));
  const term = (t: typeof quads[number]['object']): SeedTerm => {
    if (t.termType==='Literal') return {termType:'Literal',value:t.value,language:t.language,datatype:{value:t.datatype.value}};
    if (t.termType==='NamedNode'||t.termType==='BlankNode') return {termType:t.termType,value:t.termType==='BlankNode'?`${f}:${t.value}`:t.value};
    throw Error('Unexpected RDF term');
  };
  return quads.map(q=>({subject:term(q.subject as typeof q.object),predicate:term(q.predicate),object:term(q.object)}));
});
const registry=new TensorRegistry(seed);
const xsd='http://www.w3.org/2001/XMLSchema#';
const u=(value:string):SankeyTerm=>({type:'uri',value:'urn:'+value});
const b=(value:string,scope='prototype:a'):SankeyTerm=>({type:'bnode',value,scope});
const num=(value:number):SankeyTerm=>({type:'literal',datatype:xsd+'decimal',value:String(value)});
const text=(value:string):SankeyTerm=>({type:'literal',datatype:xsd+'string',value});
const ref=(name:string,metadata:Record<string,unknown>={}):FunctionReference=>({iri:MUI+name,version:'1.0.0',metadata});
const polygon:PolygonSpecification={aggregation:ref('WeightedRadialRMS'),specification:ref('ExponentialSpecification')};
const spec=(overrides:Partial<AxisSpecification>={}):AxisSpecification=>({mode:'terminal',metric:ref('AbsoluteDistance'),normalization:ref('LinearNormalization',{scale:100}),polygon,propertyWeight:5,weights:{},unionAggregations:{},missing:{iri:MUI+'MissingZero',version:'1.0.0'},ties:'first',penalty:{tau:.5,semanticUnder:0,semanticOver:0,cardinalityUnder:0,cardinalityOver:0},...overrides});
const feat=(id:string,term:SankeyTerm,weight=1,children:readonly PrototypeAxis[]=[]):PrototypeFeature=>({id,term,weight,children});
const axis=(id:string,features:readonly PrototypeFeature[],specification=spec()):PrototypeAxis=>({branch:{id,iri:'urn:'+id,direction:'forward',label:id,children:features[0]?.children.map(a=>a.branch)??[]},features,specification});
const object=(term:SankeyTerm,axes:readonly CandidateAxis[]=[]):CandidateObject=>({term,axes,witnessRows:[0]});
const ca=(branchId:string,objects:readonly CandidateObject[]):CandidateAxis=>({branchId,objects,missing:!objects.length});
const candidate=(name:string,axes:readonly CandidateAxis[]):CandidateTensor=>({root:u(name),axes,witnessRows:[0]});
// Use exact Stage 3 output contracts; no fake metric or normalization engine.
function materialized(axes:readonly PrototypeAxis[],candidates:readonly CandidateTensor[],ps=polygon,bindings:Record<string,SankeyTerm>={}):MaterializedTensorPlan {
  // Only unused transport/authoring fields are placeholders; actual evidence,
  // complete marker, candidate identities and specification are explicit.
  return {complete:true,plan:{authoring:{rootId:'a',rankKey:'root-key',configurationFocusId:'deep',prototype:{term:b('a'),sourceTerms:[],axes,polygon:ps}}},evidence:{complete:true,scope:'response',rows:candidates.map(c=>({root:c.root,bindings})),edges:[]},candidates} as unknown as MaterializedTensorPlan;
}
const run=(axes:readonly PrototypeAxis[],cs:readonly CandidateTensor[],opts:TensorExecutorOptions={},r=registry,ps=polygon)=>executeTensorPlan(materialized(axes,cs,ps),r,opts);
const near=(a:number|null,b:number)=>assert.ok(a!==null&&Math.abs(a-b)<1e-12,`${a} != ${b}`);

test('rank all root resources before paging; recursive child polygons remain correlated (white paper universities)',async()=>{
 const leaves=['x','y','z'].map(id=>axis(id,[feat(id+'f',num(100))]));
 const a=axis('school',[feat('schoolf',b('school'),1,leaves)],spec({mode:'recursive',recursiveOntologicalSuppressed:true,metric:ref('OntologicalDistance'),normalization:ref('ExactMatchNormalization')}));
 const child=(id:string,vs:number[])=>object(u(id),vs.map((v,i)=>ca(leaves[i].branch.id,[object(num(v))])));
 const A=child('schoolA',[100,20,20]), B=child('schoolB',[20,100,100]);
 const result=await run([a],[candidate('other',[ca('school',[A])]),candidate('best',[ca('school',[A,B])])]);
 assert.equal(result.populationSize,2);assert.equal(result.ranked[0].root.value,'urn:best');
 near(result.ranked[0].score,1-Math.sqrt(.64/3));near(result.ranked[1].score,1-Math.sqrt(1.28/3));
 const trace=result.ranked[0].trace.axes[0].features[0];
 assert.equal(trace.pairs.length,2);assert.equal(trace.pairs.find(p=>p.candidateKey===trace.winner)?.candidate.value,'urn:schoolB');
 assert.equal(trace.pairs[0].child?.axes.length,3);assert.ok(result.ranked[0].score<1);
});
test('custom aggregation preview shares raw polymorphic evaluation and derives RGB M from axis normalization scales',async()=>{
 const axes=[
  axis('n3',[feat('red',num(555))],spec({normalization:ref('LinearNormalization',{scale:555})})),
  axis('np',[feat('green',num(508))],spec({normalization:ref('LinearNormalization',{scale:555})})),
  axis('nq',[feat('blue',num(512))],spec({normalization:ref('LinearNormalization',{scale:555})}))
 ];
 const custom={latex:String.raw`1-\frac{\sqrt{\delta(x_1)^2+\delta(x_2)^2+\delta(x_3)^2}}{M}`,arguments:[{name:'x_1',nodeId:'n3'},{name:'x_2',nodeId:'np'},{name:'x_3',nodeId:'nq'}]};
 const ps={...polygon,customAggregation:custom};
 const candidateAxes=[ca('n3',[object(num(550))]),ca('np',[object(num(500))]),ca('nq',[object(num(510))])];
 const bindings={n3:num(550),np:num(500),nq:num(510)};
 const input=materialized(axes,[candidate('candidate',candidateAxes)],ps,bindings);
 const result=await executeTensorPlan(input,registry,{});
 const expected=1-Math.sqrt(5**2+8**2+2**2)/(555*Math.sqrt(3));
 near(result.ranked[0].trace.base!,expected);
 const preview=await previewCustomAggregation(custom,result.ranked[0].trace,input.evidence.rows,registry,snapshotMaestroKinds());
 assert.equal(preview.sample,'urn:candidate');
 assert.deepEqual(preview.variables.map(v=>v.name),['x_1','x_2','x_3','\\delta(x_1)','\\delta(x_2)','\\delta(x_3)','M']);
 assert.deepEqual(preview.variables.slice(0,3).map(v=>v.value),['550','500','510']);
 assert.deepEqual(preview.variables.slice(3,6).map(v=>v.value),['5','8','2']);
 near(Number(preview.variables[6].value),555*Math.sqrt(3));
 near(preview.result,expected);
});
test('custom aggregation resolves forward assignments, prototype aliases and RGB intermediate variables',async()=>{
 const axes=[
  axis('n3',[feat('red',num(555))]),
  axis('np',[feat('green',num(508))]),
  axis('nq',[feat('blue',num(512))])
 ];
 const custom={latex:String.raw`M = 255\sqrt{3}

1 - \frac{d_{\mathrm{RGB}}}{M},
d_{\mathrm{RGB}} = \sqrt{(?n3-x_1)^2 + (?np-x_2)^2 + (?nq-x_3)^2}`,arguments:[{name:'x_1',nodeId:'n3'},{name:'x_2',nodeId:'np'},{name:'x_3',nodeId:'nq'}]};
 const ps={...polygon,customAggregation:custom};
 const bindings={n3:num(555),np:num(508),nq:num(512)};
 const input=materialized(axes,[candidate('same-rgb',[ca('n3',[object(num(555))]),ca('np',[object(num(508))]),ca('nq',[object(num(512))])])],ps,bindings);
 const result=await executeTensorPlan(input,registry,{});
 near(result.ranked[0].trace.base!,1);
 const preview=await previewCustomAggregation(custom,result.ranked[0].trace,input.evidence.rows,registry,snapshotMaestroKinds());
 near(preview.result,1);
 near(Number(preview.variables.find(v=>v.name==='M')?.value),255*Math.sqrt(3));
 assert.equal(preview.variables.find(v=>v.name==='d_{\\mathrm{RGB}}')?.value,'0');
});
test('custom aggregation rejects circular, duplicate and undefined intermediate assignments',async()=>{
 const a=axis('n3',[feat('red',num(100))]);
 const make=(latex:string)=>({ ...polygon,customAggregation:{latex,arguments:[{name:'x_1',nodeId:'n3'}]} });
 const input=(latex:string)=>materialized([a],[candidate('candidate',[ca('n3',[object(num(90))])])],make(latex),{n3:num(90)});
 await assert.rejects(executeTensorPlan(input('a = b\nb = a\nx_1'),registry,{}),/circular custom aggregation assignment/);
 await assert.rejects(executeTensorPlan(input('a = 1\na = 2\nx_1'),registry,{}),/duplicate custom aggregation assignment/);
 await assert.rejects(executeTensorPlan(input('a = missing\nx_1'),registry,{}),/assignment "a" did not resolve to a numeric result/);
});
test('polymorphic aggregation refuses a Distance function without LaTeX serialization at compute time',async()=>{
 const a=axis('n3',[feat('red',num(100))]);
 const custom={latex:String.raw`\delta(x_1)`,arguments:[{name:'x_1',nodeId:'n3'}]};
 const ps={...polygon,customAggregation:custom};
 const stripped=seed.filter(triple=>!(triple.subject.value===MUI+'AbsoluteDistance'&&triple.predicate.value===MUI+'tensorLatex'));
 const withoutLatex=new TensorRegistry(stripped);
 const input=materialized([a],[candidate('candidate',[ca('n3',[object(num(90))])])],ps,{n3:num(90)});
 await assert.rejects(executeTensorPlan(input,withoutLatex,{}),/LaTeX serialization unavailable for Distance function Absolute Distance/);
});
test('independent row maxima allow shared winners and retain all typed raw evidence',async()=>{
 const a=axis('p',[feat('f',num(100)),feat('g',num(90)),feat('h',num(40),0)]);
 const r=await run([a],[candidate('c',[ca('p',[object(num(95)),object(num(0))])])]);
 const t=r.ranked[0].trace.axes[0];near(r.ranked[0].score,.95);assert.equal(t.features[0].winner,t.features[1].winner);
 assert.equal(t.features[2].state,'zero-weight');assert.equal(t.features[0].pairs.length,2);
 assert.equal(t.features[0].pairs.find(p=>p.candidateKey===t.features[0].winner)?.raw,5);
 assert.equal(t.metric?.entryPoint,'numeric.absolute');assert.equal(t.prototypeCardinality,2);assert.equal(r.comparisons,4);
});
test('all four independent penalty measures, group weighting and non-mutating scores',async()=>{
 const p=axis('p',[feat('f',num(100)),feat('g',num(100))],spec({penalty:{tau:.8,semanticUnder:2,semanticOver:3,cardinalityUnder:4,cardinalityOver:5}}));
 const q=axis('q',[feat('h',num(100),2)],spec({penalty:{tau:.5,semanticUnder:0,semanticOver:1,cardinalityUnder:0,cardinalityOver:2}}));
 const r=await run([p,q],[candidate('c',[ca('p',[object(num(50))]),ca('q',[object(num(100)),object(num(0))])])]);
 const t=r.ranked[0].trace;const base=1-Math.sqrt(.125);near(t.base,base);
 const P=t.axes[0].measures!,Q=t.axes[1].measures!;near(P.Us,.375);near(P.Uc,.5);near(P.Es,.5);near(P.Ec,0);near(Q.Us,0);near(Q.Uc,0);near(Q.Es,.5);near(Q.Ec,.5);
 near(t.score,base*Math.exp(-(.5*(2*.375+3*.5+4*.5)+.5*(.5+2*.5))));
 near(t.axes[0].features[0].closeness,.5);near(t.axes[1].features[0].closeness,1);
});
test('exact ties are deterministic under both first and all policies',async()=>{
 const rows=[object(num(110)),object(num(90))];const f=[feat('f',num(100))];
 const one=await run([axis('p',f)],[candidate('c',[ca('p',rows)])]);
 const all=await run([axis('p',f,spec({ties:'all'}))],[candidate('c',[ca('p',rows.slice().reverse())])]);
 const x=one.ranked[0].trace.axes[0].features[0],y=all.ranked[0].trace.axes[0].features[0];
 assert.equal(x.winners.length,1);assert.equal(y.winners.length,2);assert.equal(x.winner,y.winner);near(one.ranked[0].score,.9);
});
test('missing policies do not fabricate numeric evidence; exclude renormalizes',async()=>{
 for(const policy of ['MissingZero','MissingUnknown','MissingExclude','MissingReject']) {
  const p=axis('p',[feat('f',num(100))],spec({missing:{iri:MUI+policy,version:'1.0.0'}}));
  const q=axis('q',[feat('g',num(100))]);
  const r=await run([p,q],[candidate('c',[ca('p',[]),ca('q',[object(num(100))])])]);
  if(policy==='MissingZero'){near(r.ranked[0].score,1-Math.sqrt(.5));const t=r.ranked[0].trace.axes[0].features[0];assert.equal(t.missing,true);assert.equal(t.winner,null);assert.equal(t.pairs.length,0);}
  if(policy==='MissingUnknown'){assert.equal(r.unresolved.length,1);assert.equal(r.unresolved[0].score,null);assert.equal(r.allScored,false);}
  if(policy==='MissingExclude'){near(r.ranked[0].score,1);assert.equal(r.ranked[0].trace.axes[0].features[0].state,'excluded');}
  if(policy==='MissingReject'){assert.equal(r.rejected.length,1);assert.equal(r.ranked.length,0);}
 }
 const p=axis('p',[feat('f',num(100))],spec({missing:{iri:MUI+'MissingExclude',version:'1.0.0'}}));
 assert.equal((await run([p],[candidate('c',[ca('p',[])])])).unresolved.length,1);
});
test('rejected child pairs are ineligible; unknown child pairs propagate to root',async()=>{
 for(const policy of ['MissingReject','MissingUnknown']) {
  const leaf=axis('leaf',[feat('f',num(100))],spec({missing:{iri:MUI+policy,version:'1.0.0'}}));
  const p=axis('p',[feat('pf',b('child'),1,[leaf])],spec({mode:'recursive',metric:undefined,normalization:undefined}));
  const r=await run([p],[candidate('c',[ca('p',[object(u('missing'),[ca('leaf',[])]),object(u('present'),[ca('leaf',[object(num(80))])])])])]);
  if(policy==='MissingReject'){near(r.ranked[0].score,.8);assert.equal(r.ranked[0].trace.axes[0].features[0].pairs.find(p=>p.candidate.value==='urn:missing')?.state,'rejected');}
  else {assert.equal(r.ranked.length,0);assert.equal(r.unresolved.length,1);}
 }
 const rejectedLeaf=axis('leaf',[feat('f',num(100))],spec({missing:{iri:MUI+'MissingReject',version:'1.0.0'}}));
 const parent=axis('p',[feat('pf',b('child'),1,[rejectedLeaf])],spec({mode:'recursive',metric:undefined,normalization:undefined,missing:{iri:MUI+'MissingZero',version:'1.0.0'}}));
 const rejected=await run([parent],[candidate('only-rejected-child',[ca('p',[object(u('child'),[ca('leaf',[])])])])]);
 assert.equal(rejected.ranked.length,0);
 assert.equal(rejected.rejected.length,1);
 assert.equal(rejected.rejected[0].axes[0].features[0].state,'rejected');
});
test('RDF identity preserves lexical, datatype and response-local blank-node identity',async()=>{
 const identity=spec({metric:ref('RDFTermIdentity'),normalization:ref('IdentityNormalization')});
 const a=axis('p',[feat('f',b('same','first'))],identity);
 const r=await run([a],[candidate('x',[ca('p',[object(b('same','second'))])]),candidate('y',[ca('p',[object(b('same','first'))])])]);
 assert.deepEqual(r.ranked.map(c=>c.score),[1,0]);
 const baxis=axis('p',[feat('f',text('1'))],identity);near((await run([baxis],[candidate('x',[ca('p',[object(num(1))])])])).ranked[0].score,0);
});
test('abort, missing evidence, malformed candidate axes and invalid input fail closed',async()=>{
 const a=axis('p',[feat('f',num(100))]);const c=candidate('x',[ca('p',[object(num(100)),object(num(0))])]);
 const complete=await run([a],[c],{});assert.equal(complete.comparisons,2);assert.equal(complete.ranked.length,1);
 const abort=new AbortController();abort.abort();await assert.rejects(executeTensorPlan(materialized([a],[c]),registry,{signal:abort.signal}),/abort/i);
 await assert.rejects(executeTensorPlan({...materialized([a],[c]),complete:false} as unknown as MaterializedTensorPlan,registry,{}),/complete evidence/);
 await assert.rejects(run([a],[candidate('x',[])]),/axis identity/);
 const incompatible=await run([a],[candidate('x',[ca('p',[object(text('100'))])])]);assert.equal(incompatible.ranked.length,0);assert.equal(incompatible.rejected.length,1);assert.match(incompatible.rejected[0].axes[0].features[0].pairs[0].incompatibility??'',/numeric datatype|typed numeric/);
 await assert.rejects(run([a],[candidate('x',[ca('p',[object(num(100)),object(num(100))])])]),/duplicate candidate/);
 const empty=await run([a],[]);assert.equal(empty.populationSize,0);assert.deepEqual(empty.ranked,[]);
});
test('asynchronous registry comparison honors abort, batch and remote errors',async()=>{
 const ac=new AbortController();let called=0;
 const adapters:ExecutionAdapters={signal:ac.signal,embedding:{models:new Map([['m',{revision:'1',dimensions:2}]]),embed:async texts=>{called++;ac.abort();return texts.map(()=>[1,0]);}}};
 const r=new TensorRegistry(seed,[],adapters);
 const a=axis('p',[feat('f',text('x'))],spec({metric:ref('SemanticTextDistance',{model:'m',vectorMetric:MUI+'ManhattanDistance'}),normalization:ref('LinearNormalization',{scale:2})}));
 await assert.rejects(executeTensorPlan(materialized([a],[candidate('x',[ca('p',[object(text('y'))])])]),r,{signal:ac.signal}),/abort/i);assert.equal(called,1);
});
test('registered alternate polygon aggregation is used, and ranking ties are stable',async()=>{
 const a=axis('p',[feat('f',num(100),1),feat('g',num(0),3)]);
 const p={...polygon,aggregation:ref('WeightedArithmeticMean')};
 const r=await run([a],[candidate('z',[ca('p',[object(num(100))])]),candidate('a',[ca('p',[object(num(100))])])],{},registry,p);
 near(r.ranked[0].score,.25);assert.deepEqual(r.ranked.map(c=>c.root.value),['urn:a','urn:z']);
});
test('exclude renormalizes even with extreme excluded weights; cooperative yield observes cancellation',async()=>{
 const p=axis('p',[feat('f',num(100),1e308)],spec({missing:{iri:MUI+'MissingExclude',version:'1.0.0'}}));
 const q=axis('q',[feat('g',num(100),1e-308)]);
 const r=await run([p,q],[candidate('x',[ca('p',[]),ca('q',[object(num(100))])])]);near(r.ranked[0].score,1);
 const ac=new AbortController();const c=candidate('x',[ca('q',Array.from({length:20},(_,i)=>object(num(i))))]);
 const pending=executeTensorPlan(materialized([q],[c]),registry,{batchSize:1,signal:ac.signal});
 setTimeout(()=>ac.abort(),0);await assert.rejects(pending,/abort/i);
});

// Hydrate the actual RDF-discovered regexes through the existing registry API.
function hydrateKindsFromRdf(){
 const rows=new Parser({format:'Turtle'}).parse(readFileSync('graph/kinds/provider.ttl','utf8'));
 hydrateMaestroKinds(rows.filter(q=>q.predicate.value===MUI+'pattern').map(q=>({id:q.subject.value.split('/').pop()!,pattern:q.object.value})));
}
test('extensional numeric Kinds resolve both operands, preserve RDF identity and expose evidence',async()=>{
 try{
  hydrateKindsFromRdf();const kinds=snapshotMaestroKinds();
  const p=axis('rank',[feat('f',text('38'))],spec({normalization:ref('LinearNormalization',{scale:50})}));
  const c=candidate('state',[ca('rank',[object({type:'literal',datatype:'urn:Rank',value:'32'})])]);
  const r=await run([p],[c],{kinds});near(r.ranked[0].score,.88);
  const trace=r.ranked[0].trace;const pair=trace.axes[0].features[0].pairs[0];
  assert.equal(pair.raw,6);assert.equal(pair.candidate.datatype,'urn:Rank');assert.equal(trace.axes[0].features[0].prototype.datatype,xsd+'string');
  assert.deepEqual(pair.operands,{prototype:{kind:'numeric',membership:'extensional',value:38},candidate:{kind:'numeric',membership:'extensional',value:32}});
  assert.match(traceBadges(trace,x=>x)[0].note!,/extensional numeric → 32/);
  const typed=await run([p],[candidate('typed',[ca('rank',[object(num(32))])])],{kinds});near(typed.ranked[0].score,.88);
  assert.equal(typed.ranked[0].trace.axes[0].features[0].pairs[0].operands?.candidate?.membership,'intensional');
  // One value may match more than one Kind. Numeric membership must not depend on display order.
  assert.equal(kinds.membership('numeric','1234567','literal',xsd+'string'),'extensional');assert.equal(kinds.membership('phone','1234567','literal',xsd+'string'),'extensional');
  assert.equal(resolveTensorOperand(text('3.8e1'),MUI+'TensorNumberPair',kinds).value,38);
  assert.equal(resolveTensorOperand({type:'literal',value:'38'},MUI+'TensorNumberPair',kinds).value,38);
  hydrateMaestroKinds([{id:'numeric',pattern:'^99$'}]);const revised=snapshotMaestroKinds();
  assert.notEqual(kinds.revision,revised.revision);assert.equal(revised.membership('numeric','38','literal',xsd+'string'),null);assert.equal(kinds.membership('numeric','38','literal',xsd+'string'),'extensional');
  clearMaestroKinds();assert.equal(snapshotMaestroKinds().membership('numeric','38','literal',xsd+'string'),null);
  assert.equal(resolveTensorOperand(num(38),MUI+'TensorNumberPair',snapshotMaestroKinds()).value,38);
 }finally{clearMaestroKinds();}
});
test('a matching Kind does not bypass finite lexical, intensional datatype or prototype checks',async()=>{
 try{
  hydrateKindsFromRdf();const kinds=snapshotMaestroKinds();const input=MUI+'TensorNumberPair';
  for(const bad of [text('38th'),text('1e999'),text('NaN'),text('0x26'),u('38'),{type:'literal',value:'38.5',datatype:xsd+'integer'}, {type:'literal',value:'256',datatype:xsd+'unsignedByte'},{type:'literal',value:'1',datatype:xsd+'boolean'}] as SankeyTerm[])assert.throws(()=>resolveTensorOperand(bad,input,kinds));
  const p=axis('rank',[feat('f',text('38'))]);const mixed=await run([p],[candidate('state',[ca('rank',[object(text('38th')),object(num(38))])])],{kinds});assert.equal(mixed.ranked[0].score,1);assert.ok(mixed.ranked[0].trace.axes[0].features[0].pairs.some(p=>p.incompatibility));
  const invalid=axis('rank',[feat('f',text('invalid'))]);await assert.rejects(run([invalid],[],{kinds}),/prototype operand at urn:rank/);
  await assert.rejects(run([invalid],[candidate('state',[ca('rank',[])])],{kinds}),/prototype operand/);
  hydrateMaestroKinds([{id:'numeric',pattern:'.*'}]);assert.throws(()=>resolveTensorOperand(text('38th'),input,snapshotMaestroKinds()),/finite lexical/);
 }finally{clearMaestroKinds();}
});
test('Date Kind requires a valid timezone-qualified dateTime; lexical kinds do not turn literals into IRIs',()=>{
 try{
  hydrateKindsFromRdf();const kinds=snapshotMaestroKinds(),input=MUI+'TensorDateTimePair';
  const t=text('2024-02-29T12:00:00Z');assert.equal(resolveTensorOperand(t,input,kinds).interpretation?.membership,'extensional');
  assert.equal(resolveTensorOperand({...t,datatype:xsd+'dateTime'},input,kinds).interpretation?.membership,'intensional');
  for(const v of ['2023-02-29T12:00:00Z','2024-02-29','2024-02-29T12:00:00','2024-02-29T12:00:00+15:00'])assert.throws(()=>resolveTensorOperand(text(v),input,kinds));
  const mail={type:'literal',value:'test@example.com',datatype:'urn:Email'} as SankeyTerm;assert.equal(resolveTensorOperand(mail,MUI+'TensorStringPair',kinds).interpretation?.kind,'email');
  assert.throws(()=>resolveTensorOperand(text('https://example.com'),MUI+'TensorResourcePair',kinds));
 }finally{clearMaestroKinds();}
});
test('Axis parameter requiredness, datatype, and domain come from registry and shared authoring parser',()=>{
 const scale=registry.get(MUI+'LinearNormalization').parameters[0];assert.equal(scale.name,'scale');assert.equal(scale.required,true);assert.equal(scale.defaultValue,undefined);
 assert.equal(parseAxisParameter(scale,'50'),50);
 for(const bad of ['', '0', '-1','38th','Infinity','1e999'])assert.throws(()=>parseAxisParameter(scale,bad));
 const lower=registry.get(MUI+'BoundedSimilarityNormalization').parameters.find(p=>p.name==='lower')!;assert.equal(parseAxisParameter(lower,'0'),0);
});

test('prototype union is one requirement and its best alternative wins',async()=>{
 const p=axis('p',[{...feat('f',num(0),.25),unionId:'a'},{...feat('g',num(100),.25),unionId:'a'},feat('h',num(20),.5)]);
 const r=await run([p],[candidate('c',[ca('p',[object(num(100)),object(num(20))])])]);
 const a=r.ranked[0].trace.axes[0];near(r.ranked[0].score,1);assert.equal(a.prototypeCardinality,2);near(a.measures!.Uc,0);near(a.measures!.Us,0);
 assert.equal(a.features[0].winners.length,0);assert.equal(a.features[1].winners.length,1);
});

test('custom distance formula executes with portable v_1 and v_2 operands',async()=>{
 const custom=spec({metric:undefined,normalization:undefined,customMetric:String.raw`\frac{1}{1+(v_1-v_2)^2}`});
 const p=axis('p',[feat('f',num(100))],custom);
 const result=await run([p],[candidate('c',[ca('p',[object(num(90))])])]);
 near(result.ranked[0].trace.axes[0].features[0].pairs[0].closeness,1/101);
 await assert.rejects(run([p],[candidate("bad",[ca("p",[object(text("not numeric"))])])]),/candidate operand at/);
});
test('custom aggregation resolves portable slots through query node IDs and replaces the aggregate stage',async()=>{
 const custom:PolygonSpecification={...polygon,customAggregation:{latex:String.raw`\frac{x_1+x_2}{2}`,arguments:[{name:'x_1',nodeId:'a1'},{name:'x_2',nodeId:'b2'}]}};
 const p=axis('p',[feat('f',num(100))]);
 const result=await executeTensorPlan(materialized([p],[candidate('c',[ca('p',[object(num(100))])])],custom,{a1:num(0.2),b2:num(0.8)}),registry,{});
 near(result.ranked[0].trace.base!,0.5);
 assert.equal(result.ranked[0].trace.axes[0].features[0].closeness,1);
});

test('custom aggregation gathers sibling arguments across factorized witness rows and resolves prototype node aliases',async()=>{
 const ids=['n3','np','nq'] as const;
 const axes=[
  axis('n3',[feat('red',num(555))]),
  axis('np',[feat('green',num(508))]),
  axis('nq',[feat('blue',num(512))])
 ];
 const custom:PolygonSpecification={...polygon,customAggregation:{
  latex:String.raw`1-\frac{\sqrt{(?n3-x_1)^2+(?np-x_2)^2+(?nq-x_3)^2}}{255\sqrt{3}}`,
  arguments:ids.map((nodeId,index)=>({name:`x_${index+1}`,nodeId}))
 }};
 const root=u('candidate');
 const witnesses: MaterializedTensorPlan['evidence']['rows']=[
  {root,bindings:{n3:num(550)}},
  {root,bindings:{np:num(500)}},
  {root,bindings:{nq:num(510)}}
 ];
 const cs=[{root,axes:ids.map((id,index)=>ca(id,[object(num([550,500,510][index]))])),witnessRows:[0,1,2]} as CandidateTensor];
 const baseInput=materialized(axes,cs,custom,{});
 const input={...baseInput,evidence:{...baseInput.evidence,rows:witnesses}};
 const result=await executeTensorPlan(input,registry,{});
 const expected=1-Math.sqrt(5**2+8**2+2**2)/(255*Math.sqrt(3));
 near(result.ranked[0].trace.base!,expected);
});
 
test('custom aggregation uses raw candidate RDF arguments and ignores provider-resolved projections',async()=>{
 const custom:PolygonSpecification={...polygon,customAggregation:{latex:String.raw`\frac{x_1+x_2}{2}`,arguments:[{name:'x_1',nodeId:'a1'},{name:'x_2',nodeId:'b2'}]}};
 const p=axis('p',[feat('f',num(100))]),cs=[candidate('c',[ca('p',[object(num(100))])])];
 const input=materialized([p],cs,custom,{a1:num(0.4),b2:num(0.8)});
 const resolved=[{row:0,nodeId:'a1',value:0.2},{row:0,nodeId:'b2',value:0.6}] as const;
 const result=await executeTensorPlan(input,registry,{resolvedAggregationBindings:resolved});
 near(result.ranked[0].trace.base!,0.6);
 const nonNumeric=materialized([p],cs,custom,{a1:text('raw text'),b2:text('other text')});
 await assert.rejects(executeTensorPlan(nonNumeric,registry,{resolvedAggregationBindings:resolved}),/must be numeric when used outside/);
});

test('custom aggregation argument slots remain independent from canonical FCT node IDs',async()=>{
 const ids=['r','mo','n3','np','nq'] as const;
 const arguments_=ids.map((nodeId,index)=>({name:`x_${index+1}`,nodeId}));
 const latex=String.raw`\frac{x_1+x_2+x_3+x_4+x_5}{5}`;
 const custom:PolygonSpecification={...polygon,customAggregation:{latex,arguments:arguments_}};
 const p=axis('p',[feat('f',num(100))]),cs=[candidate('c',[ca('p',[object(num(100))])])];
 const raw=Object.fromEntries(ids.map((id,index)=>[id,num((index+1)/10)]));
 const input=materialized([p],cs,custom,raw);
 const resolved=ids.map((nodeId,index)=>({row:0,nodeId,value:1-(index+1)/10}));
 const result=await executeTensorPlan(input,registry,{resolvedAggregationBindings:resolved});
 near(result.ranked[0].trace.base!,0.3);
});
test('Ontological distance scores axis presence, ignores candidate vertex values, and preserves missing-axis policy',async()=>{
 const ontology=spec({metric:ref('OntologicalDistance'),normalization:ref('ExactMatchNormalization')});
 const p=axis('ontology',[feat('required-feature',u('prototype-feature'))],ontology);
 const present=await run([p],[candidate('candidate-with-value',[ca('ontology',[object(text('completely different value'))])])]);
 near(present.ranked[0].trace.axes[0].features[0].pairs[0].raw,0);
 near(present.ranked[0].trace.axes[0].features[0].closeness,1);
 near(present.ranked[0].score,1);
 const missingAxis=axis('ontology',[feat('required-feature',u('prototype-feature'))],spec({metric:ref('OntologicalDistance'),normalization:ref('ExactMatchNormalization'),missing:{iri:MUI+'MissingUnknown',version:'1.0.0'}}));
 const absent=await run([missingAxis],[candidate('candidate-without-axis-value',[ca('ontology',[])])]);
 assert.equal(absent.ranked.length,0);
 assert.equal(absent.unresolved.length,1);
 assert.equal(absent.unresolved[0].axes[0].features[0].state,'unknown');
 assert.equal(absent.unresolved[0].axes[0].features[0].missing,true);
});

test('derived facet outputs participate in Resemblance using their configured numeric metric',async()=>{
 const base=axis('n3',[feat('n3value',num(555))],spec({metric:ref('AbsoluteDistance'),normalization:ref('LinearNormalization',{scale:100})}));
 const derived={...base,branch:{...base.branch,iri:'urn:maestro:derived:n3'}};
 const result=await run([derived],[candidate('candidate',[ca('n3',[object(num(500))])])]);
 const pair=result.ranked[0].trace.axes[0].features[0].pairs[0];
 near(pair.raw,55);near(pair.closeness,.45);
 assert.equal(pair.provenance,'metric');
});

test('normalized polymorphic delta uses raw candidate RDF values and the configured axis distance',async()=>{
 const base=axis('n3',[feat('n3value',num(555))],spec({metric:ref('AbsoluteDistance'),normalization:ref('LinearNormalization',{scale:100})}));
 const derived={...base,branch:{...base.branch,iri:'urn:maestro:derived:n3'}};
 const custom:PolygonSpecification={...polygon,customAggregation:{latex:String.raw`\nu\delta(x_1)`,arguments:[{name:'x_1',nodeId:'n3'}]}};
 const input=materialized([derived],[candidate('candidate',[ca('n3',[object(num(500))])])],custom,{n3:num(500)});
 const result=await executeTensorPlan(input,registry,{});
 near(result.ranked[0].trace.axes[0].features[0].closeness,.45);
 near(result.ranked[0].trace.base!,.45);
});

test('polymorphic raw delta accepts a nonnumeric RDF argument through its selected lexical Distance',async()=>{
 const p=axis('name',[feat('name-value',text('Maestro'))],spec({metric:ref('LevenshteinDistance'),normalization:ref('LinearNormalization',{scale:10})}));
 const custom:PolygonSpecification={...polygon,customAggregation:{latex:String.raw`\delta(x_1)/10`,arguments:[{name:'x_1',nodeId:'name'}]}};
 const input=materialized([p],[candidate('candidate',[ca('name',[object(text('Maest'))])])],custom,{name:text('Maest')});
 const result=await executeTensorPlan(input,registry,{});
 near(result.ranked[0].trace.base!,0.2);
});
test('recursive Ontological Distance scores relationship presence and ignores values/descendants without scored child axes',async()=>{
 const childAxis=axis('gender',[feat('female',text('female'))],spec({metric:ref('RDFTermIdentity'),normalization:ref('IdentityNormalization')}));
 const parent=axis('hasChild',[feat('child',u('prototype-child'),1,[childAxis])],spec({mode:'recursive',recursivePresenceOnly:true,metric:ref('OntologicalDistance'),normalization:ref('ExactMatchNormalization')}));
 const literalCandidate=object(text('candidate child value'),[ca('gender',[object(text('male'))])]);
 const result=await run([parent],[candidate('alice-match',[ca('hasChild',[literalCandidate])])]);
 near(result.ranked[0].score,1);
 const pair=result.ranked[0].trace.axes[0].features[0].pairs[0];
 assert.equal(pair.raw,0);assert.equal(pair.closeness,1);assert.equal(pair.child,undefined);
 assert.equal(result.ranked[0].trace.axes[0].features[0].pairs[0].provenance,'metric');
});

test('recursive Ontological parent yields to explicitly scored child features, including literal-valued vertices',async()=>{
 const gender=axis('gender',[feat('female',text('female'))],spec({metric:ref('RDFTermIdentity'),normalization:ref('IdentityNormalization')}));
 const parent=axis('hasChild',[feat('child',u('prototype-child'),1,[gender])],spec({mode:'recursive',recursiveOntologicalSuppressed:true,metric:ref('OntologicalDistance'),normalization:ref('ExactMatchNormalization')}));
 const female=object(text('child literal'),[ca('gender',[object(text('female'))])]);
 const male=object(u('child-resource'),[ca('gender',[object(text('male'))])]);
 const result=await run([parent],[candidate('alice-female-child',[ca('hasChild',[female,male])])]);
 const feature=result.ranked[0].trace.axes[0].features[0];
 assert.equal(feature.pairs.length,2);
 assert.ok(feature.pairs.every(pair=>pair.child));
 assert.equal(feature.pairs.find(pair=>pair.candidate.value==='child literal')?.child?.score,1);
 assert.equal(feature.pairs.find(pair=>pair.candidate.value==='urn:child-resource')?.child?.score,0);
 near(result.ranked[0].score,1);
 assert.equal(result.ranked[0].trace.axes[0].specification.metric?.iri,MUI+'OntologicalDistance');
 assert.equal(result.ranked[0].trace.axes[0].metric,undefined);
});
test('custom aggregation applies recursively without bypassing the parent polygon stages',async()=>{
 const custom:PolygonSpecification={...polygon,customAggregation:{latex:String.raw`\frac{x_1+x_2}{2}`,arguments:[{name:'x_1',nodeId:'a1'},{name:'x_2',nodeId:'b2'}]}};
 const child=axis('child',[feat('leaf',num(100))]);
 const parent=axis('parent',[feat('nested',b('nested'),1,[child])],spec({mode:'recursive',metric:undefined,normalization:undefined,polygon:custom}));
 const root=candidate('c',[ca('parent',[object(u('nested'),[ca('child',[object(num(100))])])])]);
 const result=await executeTensorPlan(materialized([parent],[root],polygon,{a1:num(0.2),b2:num(0.8)}),registry,{});
 near(result.ranked[0].trace.axes[0].features[0].pairs[0].child!.base!,0.5);
});

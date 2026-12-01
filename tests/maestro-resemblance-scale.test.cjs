const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const {Worker}=require('node:worker_threads');
// This loader exercises the real pure TS module graph on Node without browser
// globals. The same module graph is loaded inside an actual isolated worker.
// Match tsconfig.json esModuleInterop so CommonJS function exports from stdlib
// and Talisman are imported the same way as in the application.
function installLoader(){
  const fs=require('node:fs'),ts=require('typescript');
  require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);
}
installLoader();
const P=require('../src/lib/tensor/resemblance-presentation.ts');
const {createSpiderHitIndex,spiderXY}=require('../src/lib/tensor/spider-hit-index.ts');
const {TensorRegistry,MUI}=require('../src/lib/tensor/registry.ts');
const {snapshotMaestroKindDefinitions,snapshotMaestroKinds}=require('../src/lib/maestro-kinds.ts');
const {decodeTensorEvidence,expandFeatureTree}=require('../src/lib/tensor/evidence.ts');
const {executeTensorPlan}=require('../src/lib/tensor/executor.ts');
const {ProviderFurnitureChannel}=require('../src/lib/provider-workspace-furniture.ts');
const XSD='http://www.w3.org/2001/XMLSchema#',SH='http://www.w3.org/ns/shacl#',RDF='http://www.w3.org/1999/02/22-rdf-syntax-ns#',RDFS='http://www.w3.org/2000/01/rdf-schema#';
const uri=value=>({type:'uri',value}),numeric=value=>({type:'literal',value:String(value),datatype:XSD+'decimal'}),bn=value=>({type:'bnode',value,scope:'prototype:a'});
const named=value=>({termType:'NamedNode',value}),literal=(value,datatype=XSD+'string')=>({termType:'Literal',value:String(value),datatype:{value:datatype}});
// A small RDF registry fixture, with the production entry points and kinds.
// No fake comparison adapter or different numerical engine is supplied.
function registrySeed(){
 const seed=[];const add=(s,p,o)=>seed.push({subject:named(s),predicate:named(p),object:o});
 const set=(s,p,v)=>add(s,MUI+p,typeof v==='string'?literal(v):v);
 function fn(id,kind,input,output,entry,accepts=[],parameters=[]){
   const s=MUI+id,i=s+'Implementation';add(s,RDF+'type',named(MUI+kind));add(s,RDFS+'label',literal(id));
   for(const [k,v] of Object.entries({tensorFamily:named(MUI+'TestFamily'),tensorInputKind:named(MUI+input),tensorOutputKind:named(MUI+output),tensorVersion:'1.0.0',tensorImplementation:named(i),tensorFormula:id,tensorDomain:'Test domain'}))set(s,k,v);
   add(i,RDF+'type',named(MUI+'TensorFunctionImplementation'));set(i,'tensorEntryPoint',entry);set(i,'tensorBackend',named(MUI+'TensorLocal'));set(i,'tensorVersion','1.0.0');set(i,'tensorImplementationStatus',named(MUI+'TensorProposed'));
   for(const a of accepts)set(s,'tensorAcceptsOutput',named(MUI+a));
   for(const [index,name] of parameters.entries()){const p=s+'_'+name;set(s,'tensorParameter',named(p));set(p,'tensorParameterName',name);add(p,SH+'name',literal(name));add(p,SH+'datatype',named(XSD+'decimal'));add(p,SH+'order',literal(index+1,XSD+'integer'));add(p,SH+'minCount',literal(1,XSD+'integer'));add(p,SH+'maxCount',literal(1,XSD+'integer'));}
 }
 fn('AbsoluteDistance','DistanceFunction','TensorNumberPair','TensorNonNegativeDistance','numeric.absolute');
 fn('LinearNormalization','NormalizationFunction','TensorScalar','TensorUnitCloseness','normalization.linear',['TensorNonNegativeDistance'],['scale']);
 fn('WeightedRadialRMS','AggregationFunction','TensorWeightedFeatureVector','TensorUnitCloseness','aggregation.weightedRadialRMS');
 fn('ExponentialSpecification','SpecificationFunction','TensorPolygonSpecification','TensorUnitCloseness','specification.exponential');
 const s=MUI+'MissingZero';add(s,RDF+'type',named(MUI+'TensorMissingPolicy'));add(s,RDFS+'label',literal('Zero closeness'));set(s,'tensorVersion','1.0.0');set(s,'tensorEvidenceRule','Confirmed empty');set(s,'tensorDefault',literal(true,XSD+'boolean'));
 return seed;
}
function fixture(n=200){
 const ref=(name,metadata={})=>({iri:MUI+name,version:'1.0.0',metadata});
 const polygon={aggregation:ref('WeightedRadialRMS'),specification:ref('ExponentialSpecification')};
 const specification={mode:'terminal',metric:ref('AbsoluteDistance'),normalization:ref('LinearNormalization',{scale:n}),polygon,weights:{},missing:{iri:MUI+'MissingZero',version:'1.0.0'},ties:'all',penalty:{tau:.5,semanticUnder:0,semanticOver:0,cardinalityUnder:0,cardinalityOver:0}};
 const branch=(id,children=[])=>({id,iri:'urn:'+id,direction:'forward',label:id,children});
 const leaf=branch('leaf'),p=branch('p',[leaf]),q=branch('q');
 const feat=(id,term,children=[])=>({id,term,weight:1,children});
 const leafAxis={branch:leaf,features:[feat('lf',numeric(n/2))],specification};
 const axes=[{branch:p,features:[feat('pf',bn('child'),[leafAxis])],specification:{...specification,mode:'recursive',metric:undefined,normalization:undefined}},{branch:q,features:[feat('qf',numeric(n/2))],specification}];
 const authoring={rootId:'a',configurationFocusId:'a',rankKey:'test',prototype:{term:bn('a'),sourceTerms:[],axes,polygon},populationTree:{attributes:{},children:[]},populationXml:'',executionTree:{attributes:{},children:[]},executionXml:'',branches:[p,q],presentationBranches:[p,q]};
 const projection={rootColumn:'root',countColumn:'count',maxRows:n+4,paths:[['p','leaf'],['q']],columns:[{branchId:'p',column:'p'},{branchId:'leaf',column:'leaf'},{branchId:'q',column:'q'}]};
 const count={type:'literal',value:String(n+4),datatype:XSD+'integer'};
 const bindings=Array.from({length:n},(_,i)=>({root:uri('urn:root1'),p:uri('urn:child'+i),leaf:numeric(i),count}));
 // A repeated child under a second parent must deduplicate exactly, ignoring
 // only different witness row indexes. A missing root preserves zero scores.
 bindings.push({root:uri('urn:root1'),q:numeric(n/2),count},{root:uri('urn:root2'),p:uri('urn:child0'),leaf:numeric(0),count},{root:uri('urn:root2'),q:numeric(n/2),count},{root:uri('urn:root3'),count});
 const payload={head:{vars:['root','p','leaf','q','count']},results:{bindings}};
 return {plan:{authoring,projection,sparql:'',timeoutMs:1000},payload,seed:registrySeed(),kinds:snapshotMaestroKindDefinitions(),labels:{labels:[],shortforms:[],prefixes:[],nextNamespaceNumber:1},n};
}
function makeWorker(){
 const entry=path.resolve('src/lib/tensor/resemblance.worker.ts');
 const worker=new Worker(`(${installLoader.toString()})();const{parentPort,workerData}=require('node:worker_threads');global.self={onmessage:null,postMessage:value=>parentPort.postMessage(value)};require(workerData);parentPort.on('message',data=>self.onmessage({data}));`,{eval:true,workerData:entry});
 let id=0;const phases=[];
 function call(command,input,transfer=[]){return new Promise((resolve,reject)=>{const requestId=++id;const error=err=>{worker.off('message',receive);reject(err)};const receive=reply=>{if(reply.id!==requestId)return;if('phase' in reply){phases.push(reply.phase);return;}worker.off('message',receive);worker.off('error',error);if(reply.ok)resolve(reply.value);else reject(Error(reply.error));};worker.on('message',receive);worker.once('error',error);worker.postMessage({id:requestId,command,input},transfer);});}
 return {worker,call,phases};
}
function byteResponse(payload){return {status:200,partial:false,scope:'complete',bytes:new TextEncoder().encode(JSON.stringify(payload)).buffer};}
const stripChild=({prepared,...geom})=>({...geom,series:geom.series.map(s=>({...s,vertices:s.vertices.map(({child,childRef,...v})=>v)}))});
test('real CommonJS stdlib imports support rectangular axis pooling under the worker test loader',()=>{
 const {axisMatrix,dot}=require('../src/lib/tensor/numerics.ts');
 const matrix=axisMatrix(2,3);
 [[.1,.8,.3],[.9,.2,.7]].forEach((row,r)=>row.forEach((value,c)=>matrix.set(r,c,value)));
 assert.deepEqual([matrix.rowMax(0),matrix.rowMax(1)],[.8,.9]);
 assert.deepEqual([matrix.columnMax(0),matrix.columnMax(1),matrix.columnMax(2)],[.9,.8,.7]);
 assert.equal(dot([2,3],[4,5]),23);
});
test('real isolated worker yields identical recursive ranks, page badges, geometry, child projection and focused deduplication', {timeout:20000},async()=>{
 const f=fixture(),{plan,payload,seed,kinds,labels}=f;
 labels.labels.push([MUI+"AbsoluteDistance","Absolute Distance"]);const displayLabel=x=>x===MUI+"AbsoluteDistance"?"Absolute Distance":x;
 const registry=new TensorRegistry(seed),evidence=decodeTensorEvidence(plan.authoring,plan.projection,{status:200,partial:false,scope:'complete',payload});
 const expected=await executeTensorPlan({plan,evidence,candidates:expandFeatureTree(plan.authoring,evidence),complete:true},registry,{maxComparisons:10000,kinds:snapshotMaestroKinds(kinds)});
 const w=makeWorker();try{
  const bytes=byteResponse(payload);await w.call('compute',{plan,evidence:bytes,registry:registry.workerSource(),kinds,maxComparisons:10000},[bytes.bytes]);assert.equal(bytes.bytes.byteLength,0);
  const pop=P.focusTensorPopulation(plan.authoring,expected,displayLabel,evidence),rows=P.focusedResultRows(pop,displayLabel);
  const summary=await w.call('focus',{plan,labels});assert.deepEqual(summary.rows,P.focusedResultRows(pop,displayLabel,false));assert.equal(summary.comparisons,expected.comparisons);assert.equal(summary.count,3);assert.ok(!summary.rows.some(r=>r.badges));
  const page=await w.call('page',{rows:summary.rows.slice(0,1)});assert.deepEqual(page.rows,rows.slice(0,1));
  const expectedGeometry=P.focusedPageGeometry(pop,{rows:rows.slice(0,1)},displayLabel);assert.deepEqual(stripChild(page.geometry),stripChild(expectedGeometry));
  const vertex=page.geometry.series[1].vertices.find(v=>v.childRef),reference=expectedGeometry.series[1].vertices.find(v=>v.child);assert.ok(vertex.childRef);assert.equal(vertex.child,undefined);
  const child=await w.call('child',{ref:vertex.childRef});assert.deepEqual(stripChild(child),stripChild(P.makeSpiderGeometry(plan.authoring.prototype.axes[0].features[0].children,[{key:page.geometry.series[1].key,label:vertex.label,color:page.geometry.series[1].color,trace:reference.child}],displayLabel)));
  await w.call('page',{rows:summary.rows.slice(1,2)});assert.equal(await w.call('child',{ref:vertex.childRef}),undefined);
  const focusPlan={...plan,authoring:{...plan.authoring,configurationFocusId:'p'}};const focused=await w.call('focus',{plan:focusPlan,labels});const direct=P.focusTensorPopulation(focusPlan.authoring,expected,displayLabel,evidence);
  assert.deepEqual(focused.rows,P.focusedResultRows(direct,displayLabel,false));assert.equal(focused.count,f.n);
  assert.ok(w.phases.includes('metric evaluation and ranking'));assert.ok(w.phases.includes('page badges'));
  const correspondence=await w.call('correspondence',{branchId:'leaf',selectedKey:focused.rows[0].uri});assert.ok(correspondence.links.length>0);
  const priorPhases=w.phases.length;await w.call('compute',{plan,registry:registry.workerSource(),kinds,maxComparisons:10000});
  assert.ok(!w.phases.slice(priorPhases).includes('evidence decoding'));assert.ok(!w.phases.slice(priorPhases).includes('recursive feature expansion'));
  const retained=await w.call('focus',{plan,labels});assert.deepEqual(retained.rows,summary.rows);
  const incomplete=byteResponse({...payload,incomplete:true});await assert.rejects(w.call('compute',{plan,evidence:incomplete,registry:registry.workerSource(),kinds,maxComparisons:10000},[incomplete.bytes]),/incomplete/);
  await assert.rejects(w.call('focus',{plan,labels}),/No completed root ranking/);
 }finally{await w.worker.terminate();}
});
test('dense interpolation shares one comparison array for every feature vertex and retains all original identities',()=>{
 const n=10000;const branches=[{id:'p',iri:'urn:p'},{id:'q',iri:'urn:q'}],axes=branches.map((branch,i)=>({branch,features:[{id:'f'+i,term:numeric(0)}]}));
 const pairs=Array.from({length:n},(_,i)=>({candidate:numeric(i),candidateKey:String(i),state:'scored',closeness:1-i/n}));
 const trace={axes:[{branchId:'p',features:[{featureId:'f0',state:'scored',closeness:1,winner:'0',winners:['0'],pairs}]},{branchId:'q',features:[{featureId:'f1',state:'scored',closeness:0,winner:null,pairs:[]}]}]};
 const geom=P.makeSpiderGeometry(axes,[{key:'urn:r',label:'R',color:'#123456',trace}],x=>x),vertices=geom.series[1].vertices;
 assert.equal(vertices.length,n+1);assert.equal(vertices[0].values.length,n);assert.equal(new Set(vertices.slice(0,n).map(v=>v.values)).size,1);assert.deepEqual(vertices.slice(0,n).map(v=>v.term.value),pairs.map(p=>p.candidate.value));
 const clone=structuredClone(geom);assert.equal(clone.series[1].vertices[0].values,clone.series[1].vertices[n-1].values);
 const hit=createSpiderHitIndex(geom.series);const v=vertices[n-1],xy=spiderXY(v.angle,v.radius);assert.ok(hit(...xy,'urn:r'));assert.equal(hit(0,0,null),undefined);
});
test('hit index resolves exact foreground ties and unwindowed vertices; display radii do not alter scores',()=>{
 const v={angle:100,radius:.5,displayRadius:.9,label:'target',branchId:'p',featureId:'f'};
 const series=[{key:'a',label:'A',color:'#123456',vertices:[...Array.from({length:1024},(_,i)=>({...v,angle:i/1024,radius:0,displayRadius:0,label:String(i)})),v]},{key:'b',label:'B',color:'#234567',vertices:[{...v,label:'B'}]}];
 const hit=createSpiderHitIndex(series),xy=spiderXY(v.angle,v.displayRadius);assert.equal(hit(...xy,'a').vertex,v);assert.equal(hit(...xy,'b').series.key,'b');assert.equal(hit(...xy,null).series.key,'b');assert.equal(v.radius,.5);
});
test('page enrichment preserves complete rank and row identity through hover; stale, changed and aborted writes fail closed',()=>{
 const c=new ProviderFurnitureChannel(2),owner=new AbortController();c.attach(owner.signal);
 const rows=[{uri:'urn:a',title:'A',score:.9},{uri:'urn:b',title:'B',score:.5},{uri:'urn:c',title:'C',score:.2}];c.publish(owner.signal,{complete:true,rows});const first=c.getSnapshot().rows;c.highlight('urn:a');assert.equal(c.getSnapshot().rows,first);
 const enriched=first.map(r=>({...r,badges:[{label:'p',value:'v'}]}));c.enrichPage(owner.signal,{complete:true,rows:enriched});const same=c.getSnapshot().rows;c.select('urn:b');assert.equal(c.getSnapshot().rows,same);assert.equal(c.getSnapshot().total,3);
 c.setPage(1);assert.equal(c.getSnapshot().rows[0].uri,'urn:c');assert.throws(()=>c.enrichPage(owner.signal,{complete:true,rows:enriched}),/Stale/);assert.throws(()=>c.enrichPage(owner.signal,{complete:true,rows:[{...rows[2],score:1}]}),/changed/);
 c.setPage(0);assert.equal(c.getSnapshot().rows[0].badges,undefined);owner.abort();assert.throws(()=>c.enrichPage(owner.signal,{complete:true,rows:enriched}),/Inactive/);
});
test('source keeps transport, worker ownership, page generation and hover work separate',()=>{
 const read=p=>fs.readFileSync(p,'utf8'),mount=read('src/canvas/tab/view/resemblance-provider.tsx'),client=read('src/lib/tensor/resemblance-worker-client.ts'),worker=read('src/lib/tensor/resemblance.worker.ts'),radar=read('src/components/ui/radar-presentation.tsx');
 assert.match(client,/new Worker\(new URL\("\.\/resemblance\.worker\.ts",import\.meta\.url\)/);assert.match(client,/this\.worker\.terminate\(\)/);assert.match(client,/signal\.addEventListener\("abort",abort/);
 assert.match(mount,/\[response\.bytes\]/);assert.match(mount,/renderedKey="";geometry=undefined/);assert.match(mount,/pageKey\(latest\)!==id/);assert.match(mount,/if\(busy\|\|failed\|\|disposed/);assert.doesNotMatch(mount,/executeTensorPlan\(/);
 assert.doesNotMatch(worker,/\bfetch\(|localStorage|indexedDB/);assert.match(worker,/focusedResultRows\(population,label,false\)/);assert.match(worker,/page\/\$\{request\.id\}/);
 assert.match(radar,/createSpiderHitIndex\(layout\.series\.map/);assert.match(radar,/onClickCapture=\{dense\?/);assert.doesNotMatch(radar,/v\.values!\.map\(/);assert.match(radar,/v\.values!\.slice\(offset,offset\+size\)/);
});
test('presentation cancellation preserves completed worker state; computation cancellation terminates it',async()=>{
 const code=ts.transpileModule(fs.readFileSync('src/lib/tensor/resemblance-worker-client.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText.replaceAll('import.meta.url',JSON.stringify('file:///maestro/resemblance-worker-client.ts'));
 let worker;class FakeWorker{constructor(){worker=this;this.sent=[];this.terminated=0;}postMessage(message,transfer){this.sent.push({message,transfer});}terminate(){this.terminated++;}}
 const exports={};new Function('exports','Worker','URL','DOMException',code)(exports,FakeWorker,URL,DOMException);
 const client=new exports.ResemblanceWorkerClient(),owner=new AbortController(),phases=[];
 const first=client.call('page',{rows:[]},owner.signal,(...p)=>phases.push(p));const id=worker.sent[0].message.id;
 worker.onmessage({data:{id,phase:'page geometry',milliseconds:2}});assert.deepEqual(phases,[['page geometry',2]]);
 worker.onmessage({data:{id,ok:true,value:{rows:[],geometry:{anchors:[],series:[]}}}});assert.deepEqual(await first,{rows:[],geometry:{anchors:[],series:[]}});
 const a=client.call('page',{rows:[]},owner.signal,()=>{}),b=client.call('child',{ref:'x'},owner.signal,()=>{});const late=worker.sent[1].message.id;
 const rejected=Promise.all([assert.rejects(a,e=>e.name==='AbortError'),assert.rejects(b,e=>e.name==='AbortError')]);owner.abort();await rejected;
 assert.equal(worker.terminated,0);assert.equal(client.alive,true);worker.onmessage({data:{id:late,ok:true,value:'stale'}});await assert.rejects(client.call('page',{rows:[]},owner.signal,()=>{}),e=>e.name==='AbortError');
 const nextOwner=new AbortController(),next=client.call('focus',{},nextOwner.signal,()=>{});const rejectedFocus=assert.rejects(next,{name:'AbortError'});nextOwner.abort();await rejectedFocus;assert.equal(worker.terminated,1);assert.equal(client.alive,false);
 await assert.rejects(client.call('page',{rows:[]},new AbortController().signal,()=>{}),/no longer available/);client.dispose();assert.equal(worker.terminated,1);
});

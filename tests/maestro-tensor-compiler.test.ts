import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Parser} from "n3";
import type {SeedTerm,SeedTriple} from "../src/lib/seed-rdf-types";
import {TensorRegistry,MUI} from "../src/lib/tensor/registry";
import {compileTensorAuthoring} from "../src/lib/tensor/compiler";
import {decodeTensorEvidence,expandFeatureTree,type TensorEvidenceProjection} from "../src/lib/tensor/evidence";
import {serializeFctQuery} from "../src/lib/fct-query-serialize";
import {ensureFctQueryIds} from "../src/lib/fct-node-identity";
import {sankeyTermKey} from "../src/lib/sankey-query-tree";
import {compileTensorExecutionPlan,materializeTensorExecutionPlan} from "../src/lib/tensor/execution-plan";
import {executeTensorPlan} from "../src/lib/tensor/executor";
import {makeSpiderGeometry} from "../src/lib/tensor/resemblance-presentation";
import {acquireSankeyDescendants} from "../src/lib/sankey-evidence";
import type {FctQueryTree,FctQueryNode} from "../src/lib/fct-query";
const manifest=JSON.parse(readFileSync("graph/manifest.json","utf8")) as Record<string,string>;
const builtin:SeedTriple[]=Object.entries(manifest).filter(([,v])=>v==="tensor").flatMap(([file])=>{
 const quads=new Parser({format:"Turtle"}).parse(readFileSync("graph/"+file,"utf8"));
 const term=(t:typeof quads[number]["object"]):SeedTerm=>t.termType==="Literal"?{termType:"Literal",value:t.value,language:t.language,datatype:{value:t.datatype.value}}:{termType:t.termType as "NamedNode"|"BlankNode",value:t.termType==="BlankNode"?`${file}:${t.value}`:t.value};
 return quads.map(q=>({subject:term(q.subject as typeof q.object),predicate:term(q.predicate),object:term(q.object)}));
});
const registry=new TensorRegistry(builtin);
const n=(id:string,name:string,attributes:Record<string,string>={},children:FctQueryNode[]=[],text?:string):FctQueryNode=>({id,name,attributes,children,...(text!==undefined?{text}:{})});
const view=n("z","view",{type:"list",limit:"2",offset:"22"});
const lit=(id:string,value:string,datatype="integer",children:FctQueryNode[]=[])=>n(id,"value",{datatype},children,value);
const uri=(id:string,value:string,children:FctQueryNode[]=[])=>lit(id,value,"uri",children);
const prop=(id:string,iri:string,children:FctQueryNode[],attrs:Record<string,string>={})=>n(id,"property",{iri,rid:id,...attrs},children);
const fixture=():FctQueryTree=>ensureFctQueryIds({name:"query",attributes:{id:"a",addr:"urn:g@https://example.org/sparql"},children:[n("b","class",{iri:"urn:University"}),prop("d","urn:school",[prop("e","urn:enrollment",[lit("f","25000"),n("aa","axis",{},[n("ab","weight",{feature:"f"},[],"5")])]),prop("g","urn:endowment",[lit("h","100"),n("ac","axis",{},[n("ad","weight",{feature:"h"},[],"5")])])]),prop("i","urn:country",[uri("j","urn:country"),n("ak","axis")]),view]});
const get=(tree:FctQueryTree,id:string):FctQueryNode=>{const walk=(xs:FctQueryNode[]):FctQueryNode|undefined=>xs.find(x=>x.id===id)??xs.map(x=>walk(x.children)).find(Boolean);return walk(tree.children)!;};
const projection:TensorEvidenceProjection={rootColumn:"tensorRoot",countColumn:"tensorCount",maxRows:10000,paths:[["d","e"],["d","g"],["i"]],columns:[{branchId:"d",column:"tensorV1"},{branchId:"e",column:"tensorV2"},{branchId:"g",column:"tensorV3"},{branchId:"i",column:"tensorV4"}]};
const U=(value:string)=>({type:"uri",value});const B=(value:string)=>({type:"bnode",value});const L=(value:string)=>({type:"literal",value,datatype:"http://www.w3.org/2001/XMLSchema#integer"});
const rawReply=(bindings:Record<string,unknown>[],count=bindings.length,scope="response1",p=projection)=>({status:200,partial:false,scope,payload:{head:{vars:[p.rootColumn,p.countColumn,...p.columns.map(c=>c.column)]},results:{bindings:bindings.map(b=>({...b,[p.countColumn]:L(String(count))}))}}});
// Convert the old independent wide fixtures to the exact path relation. This
// is a test oracle only: production never constructs the wide product.
function factorizedReply(bindings:Record<string,unknown>[],p=projection,scope="response1"){
 const columns=new Map(p.columns.map(c=>[c.branchId,c.column]));const distinct=new Map<string,Record<string,unknown>>();
 for(const row of bindings)for(const path of p.paths){const projected:Record<string,unknown>={[p.rootColumn]:row[p.rootColumn]};for(const id of path){const c=columns.get(id)!;if(row[c]!==undefined)projected[c]=row[c];}distinct.set(JSON.stringify(projected),projected);}
 return rawReply(distinct.size?[...distinct.values()]:[{}],distinct.size,scope,p);
}
const reply=(bindings:Record<string,unknown>[],p=projection)=>factorizedReply(bindings.map(b=>({tensorV4:U("urn:country"),...b})),p);

test("root prototype, soft branches, hard marker, original source and pagination are separated",()=>{
 const tree=fixture(), before=JSON.stringify(tree),plan=compileTensorAuthoring(tree,registry);
 assert.equal(JSON.stringify(tree),before);assert.equal(plan.prototype.term.type,"bnode");assert.equal(plan.prototype.term.value,"a");assert.equal(plan.prototype.sourceTerms.length,0);
 assert.deepEqual(plan.populationTree.children.map(x=>x.id),["b","d","i","z"]);assert.match(plan.populationXml,/ns\d+:country/);assert.match(plan.populationXml,/ns\d+:school/);assert.doesNotMatch(plan.populationXml,/25000|<axis\b/);assert.ok(!("executionXml" in plan));
 assert.equal(plan.prototype.axes[0].features[0].term.type,"bnode");assert.equal(plan.prototype.axes[0].features[0].children.length,2);assert.equal(plan.configurationFocusId,"a");assert.equal(plan.prototype.axes.length,2);assert.equal(plan.prototype.axes[1].features[0].provenance,"query-tree");
 const deep=structuredClone(tree);deep.children=deep.children.filter(x=>x.name!=="view");get(deep,"e").children.push({...view,attributes:{type:"list",offset:"88",limit:"10"}});
 const moved=compileTensorAuthoring(deep,registry);assert.equal(moved.configurationFocusId,"e");assert.deepEqual(moved.presentationBranches[0].children.map(b=>b.id),["e","g"]);assert.equal(moved.rankKey,plan.rankKey);assert.notEqual(moved.populationXml,plan.populationXml);assert.ok(!("executionXml" in moved));
});
test("registry functions, normalization parameters, individual weights and four penalties are compiled",()=>{
 const tree=fixture();get(tree,"e").children=get(tree,"e").children.filter(x=>x.name!=="axis");get(tree,"e").children.push(n("l","axis",{},[n("m","metric",{iri:MUI+"AbsoluteDistance"}),n("o","normalization",{iri:MUI+"LinearNormalization"},[n("p","param",{name:"scale",value:"20000"})]),n("r","weight",{feature:"f"},[],"6"),n("s","penalty",{threshold:"0.8"},[n("t","semantic",{under:"2",over:"3"}),n("u","cardinality",{under:"4",over:"5"})])]));
 const axis=compileTensorAuthoring(tree,registry).prototype.axes[0].features[0].children[0];assert.equal(axis.specification.weights.f,6);assert.equal(axis.specification.metric?.iri,MUI+"AbsoluteDistance");assert.equal(axis.specification.normalization?.metadata.scale,20000);assert.deepEqual(axis.specification.penalty,{tau:.8,semanticUnder:2,semanticOver:3,cardinalityUnder:4,cardinalityOver:5});
 assert.match(serializeFctQuery(tree),/<axis[^>]*>/);assert.match(serializeFctQuery(tree),/feature="f"/);
 get(tree,"r").attributes.feature="not-a-feature";assert.throws(()=>compileTensorAuthoring(tree,registry),/unknown or duplicate feature/);
});
test("custom LaTeX distance formulas round-trip in the metric node without becoming executable kernels",async()=>{
 const tree=fixture();
 const formula=String.raw`\frac{|a-b|}{\max(|a|,|b|)}`;
 const axis=n("al","axis",{},[
  n("am","metric",{type:"custom"},[n("an","latex",{},[],formula)]),
  n("ap","weight",{feature:"f"},[],"5")
 ]);
 get(tree,"e").children=get(tree,"e").children.filter(x=>x.name!=="axis");
 get(tree,"e").children.push(axis);
 const compiled=compileTensorAuthoring(tree,registry).prototype.axes[0].features[0].children[0];
 assert.equal(compiled.specification.customMetric,formula);
 assert.equal(compiled.specification.metric,undefined);
 const xml=serializeFctQuery(tree);
 assert.match(xml,/<metric[^>]*type="custom"[^>]*><latex[^>]*>/);
 const {parseFctAuthoringTree}=await import("../src/lib/fct-query-clone");
 const roundTrip=parseFctAuthoringTree(xml);
 const again=compileTensorAuthoring(roundTrip,registry).prototype.axes[0].features[0].children[0];
 assert.equal(again.specification.customMetric,formula);
 assert.match(serializeFctQuery(roundTrip),/max/);
 const empty=fixture();get(empty,"e").children=get(empty,"e").children.filter(x=>x.name!=="axis");
 get(empty,"e").children.push(n("al","axis",{},[n("am","metric",{type:"custom"},[n("an","latex")]),n("ao","normalization",{iri:MUI+"LinearNormalization"}),n("ap","weight",{feature:"f"},[],"5")]));
 assert.throws(()=>compileTensorAuthoring(empty,registry),/requires a LaTeX expression/);
 const oversized=fixture();get(oversized,"e").children=get(oversized,"e").children.filter(x=>x.name!=="axis");
 get(oversized,"e").children.push(n("al","axis",{},[n("am","metric",{type:"custom"},[n("an","latex",{},[],"x".repeat(4097))]),n("ao","normalization",{iri:MUI+"LinearNormalization"}),n("ap","weight",{feature:"f"},[],"5")]));
 assert.throws(()=>compileTensorAuthoring(oversized,registry),/invalid custom metric LaTeX node/);
});
test("ontological parent metric is suppressed when scored child axes exist but retained without them",()=>{
 const tree=fixture();
 get(tree,"d").children.push(n("ae","axis",{},[
  n("af","metric",{iri:MUI+"OntologicalDistance"}),
  n("ag","normalization",{iri:MUI+"ExactMatchNormalization"})
 ]));
 const parent=compileTensorAuthoring(tree,registry).prototype.axes[0];
 assert.equal(parent.specification.mode,"recursive");
 assert.equal(parent.specification.recursivePresenceOnly,undefined);
 assert.equal(parent.specification.metric,undefined);
 assert.equal(parent.features[0].children.length,2);
 const terminal=fixture();
 get(terminal,"d").children=get(terminal,"d").children.filter(child=>child.name!=="property");
 get(terminal,"d").children.push(lit("af","present"));
 get(terminal,"d").children.push(n("ae","axis",{},[n("af2","metric",{iri:MUI+"OntologicalDistance"})]));
 const single=compileTensorAuthoring(terminal,registry).prototype.axes[0];
 assert.equal(single.specification.mode,"terminal");
 assert.equal(single.specification.metric?.iri,MUI+"OntologicalDistance");
});
test("recursive Ontological Distance is presence-only unless a direct child axis carries scoring metadata",()=>{
 const tree=fixture();
 get(tree,"e").children=get(tree,"e").children.filter(child=>child.name!=="axis");
 get(tree,"g").children=get(tree,"g").children.filter(child=>child.name!=="axis");
 get(tree,"d").children.push(n("ae","axis",{},[
  n("af","metric",{iri:MUI+"OntologicalDistance"}),
  n("ag","normalization",{iri:MUI+"ExactMatchNormalization"})
 ]));
 const plan=compileTensorAuthoring(tree,registry);
 const parent=plan.prototype.axes.find(axis=>axis.branch.id==="d")!;
 assert.equal(parent.specification.recursivePresenceOnly,true);
 assert.equal(parent.specification.metric,undefined);
 assert.equal(parent.features[0].children.length,2);
 assert.match(serializeFctQuery(tree),/OntologicalDistance/);
});
test("derived numeric facets compile as Resemblance scoring relationships",async()=>{
 const tree=fixture();
 get(tree,"d").children=get(tree,"d").children.filter(child=>!["e","g"].includes(child.id));
 const derived=prop("ae","urn:maestro:derived:red",[lit("af","555")],{derive:"function",pid:"d",label:"Red",expression:"STR(?d)"});
 derived.children.push(n("ag","axis",{},[
  n("ah","metric",{iri:MUI+"AbsoluteDistance"}),
  n("ai","normalization",{iri:MUI+"LinearNormalization"},[n("aj","param",{name:"scale",value:"100"})]),
  n("ao","weight",{},[],"5")
 ]));
 get(tree,"d").children.push(derived);
 get(tree,"d").children.push(n("al","axis",{},[
  n("am","metric",{iri:MUI+"OntologicalDistance"}),
  n("an","normalization",{iri:MUI+"ExactMatchNormalization"})
 ]));
 const plan=compileTensorAuthoring(tree,registry);
 const parent=plan.prototype.axes.find(axis=>axis.branch.id==="d");
 assert.ok(parent);
 assert.equal(parent.specification.mode,"recursive");
 assert.equal(parent.specification.metric,undefined);
 assert.equal(parent.specification.recursivePresenceOnly,undefined);
 const child=parent.features[0].children.find(axis=>axis.branch.id==="ae");
 assert.ok(child,"derived facet should become a scored child axis");
 assert.equal(child.features[0].term.value,"555");
 assert.equal(child.features[0].provenance,"metric","derived output must be a scored prototype operand, not a hard query-tree filter");
 assert.equal(child.specification.metric?.iri,MUI+"AbsoluteDistance");
 assert.equal(child.specification.normalization?.metadata.scale,100);
 const {compileTensorExecutionPlan}=await import("../src/lib/tensor/execution-plan");
 const execution=compileTensorExecutionPlan(tree,registry);
 assert.ok(execution.projection.columns.some(column=>column.branchId==="ae"));
 assert.match(execution.sparql,/BIND\s*\(/);
});
test("focused Resemblance evidence projects an unscored derived facet through its exact BIND",async()=>{
 const tree=fixture();
 const derived=prop("ae","urn:maestro:derived:n3",[],{derive:"function",pid:"d",expression:"STR(?d)"});
 get(tree,"d").children.push(derived);
 const {compileTensorExecutionPlan,compileTensorFocusedEvidencePlan}=await import("../src/lib/tensor/execution-plan");
 const plan=compileTensorExecutionPlan(tree,registry);
 const parent=plan.authoring.presentationBranches.find(branch=>branch.id==="d")!;
 const derivedBranch=parent.children.find(branch=>branch.id==="ae")!;
 const focused=compileTensorFocusedEvidencePlan(plan,[parent,derivedBranch]);
 assert.ok(focused.authoring.branches.find(branch=>branch.id==="d")?.children.some(branch=>branch.id==="ae"&&branch.hardRid==="ae"));
 assert.match(focused.sparql,/BIND\s*\(/);
 assert.ok(focused.projection.columns.some(column=>column.branchId==="ae"));
});
test("invalid weight references are diagnosed before an empty prototype axis",()=>{
 const dangling=fixture();get(dangling,"ab").attributes.feature="h";
 assert.throws(()=>compileTensorAuthoring(dangling,registry),/unknown or duplicate feature h/);
 const duplicate=fixture();get(duplicate,"aa").children.push(n("ae","weight",{feature:"f"},[],"6"));
 assert.throws(()=>compileTensorAuthoring(duplicate,registry),/unknown or duplicate feature f/);
 const empty=fixture();get(empty,"aa").children=[];
 assert.deepEqual(compileTensorAuthoring(empty,registry).prototype.axes[0].features[0].children.map(a=>a.branch.id),["e","g"]);
});
test("hard nested filters retain the exact parent relationship binding",()=>{
 const tree=fixture();get(tree,"d").children.push(prop("l","urn:country",[uri("m","urn:country"),n("al","axis")]));
 const plan=compileTensorAuthoring(tree,registry);assert.equal(plan.branches[0].hardRid,"d");assert.equal(plan.branches[0].children[0].hardRid,"e");assert.match(plan.populationXml,/ns\d+:school/);assert.match(plan.populationXml,/ns\d+:country/);assert.match(plan.populationXml,/ns\d+:enrollment/);
});

test("literal-valued parent projects nested derived facets as BIND evidence and scores candidate polygons",async()=>{
 const child=(id:string,valueId:string,axisId:string,metricId:string,normalizationId:string,paramId:string,weightId:string,value:string)=>prop(id,"urn:maestro:derived:"+id,[
  lit(valueId,value,"decimal"),
  n(axisId,"axis",{},[
   n(metricId,"metric",{iri:MUI+"AbsoluteDistance"}),
   n(normalizationId,"normalization",{iri:MUI+"LinearNormalization"},[
    n(paramId,"param",{name:"scale",value:"100"})
   ]),
   n(weightId,"weight",{feature:valueId},[],"5")
  ])
 ],{derive:"function",pid:"b",expression:"STR(?b)"});
 const tree=ensureFctQueryIds({name:"query",attributes:{id:"a",addr:"urn:g@https://example.org/sparql"},children:[
  prop("b","urn:gpml:fillColor",[
   lit("c","ffe4e8","string"),
   n("d","axis",{},[
    n("e","metric",{iri:MUI+"OntologicalDistance"}),
    n("f","normalization",{iri:MUI+"ExactMatchNormalization"})
   ]),
   child("g","h","i","j","k","l","m","555"),
   child("n","o","p","q","r","s","t","508"),
   child("u","v","w","x","y","z","aa","512")
  ]),
  n("ab","view",{type:"list",limit:"10",offset:"0"})
 ]});

 const plan=compileTensorExecutionPlan(tree,registry);
 const parent=plan.authoring.prototype.axes.find(a=>a.branch.id==="b")!;
 assert.equal(parent.specification.recursiveOntologicalSuppressed,true);
 assert.equal(parent.features.some(f=>f.term.value==="ffe4e8"),true);
 const derived=plan.authoring.branches[0].children;
 assert.deepEqual(derived.map(b=>[b.id,b.derived,b.hardRid]),[["g",true,"g"],["n",true,"n"],["u",true,"u"]]);
 const columns=new Map(plan.projection.columns.map(c=>[c.branchId,c.column]));
 const term=(value:string,type="literal",datatype="http://www.w3.org/2001/XMLSchema#decimal")=>({type,value,datatype});
 const rows=derived.map((branch,index)=>{
  const row:Record<string,unknown>={[plan.projection.rootColumn]:U("urn:candidate"),[plan.projection.countColumn]:L("3"),[columns.get("b")!]:term("ffe4e8","literal","http://www.w3.org/2001/XMLSchema#string")};
  row[columns.get(branch.id)!]=term(["555","508","512"][index]);
  return row;
 });
 const response={status:200,partial:false,scope:"literal-parent-response",payload:{head:{vars:[plan.projection.rootColumn,plan.projection.countColumn,...plan.projection.columns.map(c=>c.column)]},results:{bindings:rows}}};
 const materialized=materializeTensorExecutionPlan(plan,response);
 const candidate=materialized.candidates[0];
 assert.equal(candidate.axes[0].objects[0].term.value,"ffe4e8");
 assert.deepEqual(candidate.axes[0].objects[0].axes.map(a=>a.objects[0]?.term.value),["555","508","512"]);
 assert.equal(materialized.evidence.edges.length,3);
 assert.ok(materialized.evidence.edges.every(edge=>edge.branchId==="b"));
 const result=await executeTensorPlan(materialized,registry,{});
 assert.equal(result.ranked.length,1);
 assert.equal(result.ranked[0].root.value,"urn:candidate");
  const geometry=makeSpiderGeometry(plan.authoring.prototype.axes,[{key:"urn:candidate",label:"Candidate",color:"#2563eb",trace:result.ranked[0].trace}],value=>value,plan.authoring.presentationBranches);
  for(const id of ["g","n","u"]){assert.deepEqual(geometry.anchors.map(anchor=>anchor.branchId),["b"]);
  assert.deepEqual([...new Set(geometry.series[1].vertices.map(vertex=>vertex.branchId))],["b"]);
  const childTrace=result.ranked[0].trace!.axes.find(axis=>axis.branchId==="b")!.features[0].pairs[0].child!;
  const childGeometry=makeSpiderGeometry(parent.features[0].children,[{key:"urn:candidate",label:"Candidate",color:"#2563eb",trace:childTrace}],value=>value,parent.features[0].children.map(axis=>axis.branch));
  assert.deepEqual(childGeometry.anchors.map(anchor=>anchor.branchId),["g","n","u"]);
  assert.ok(childGeometry.series[1].vertices.every(vertex=>["g","n","u"].includes(vertex.branchId)));}
});

test("unsupported semantics fail closed instead of inventing a population",()=>{
 const tree=fixture();get(tree,"d").attributes.uid="x";assert.throws(()=>compileTensorAuthoring(tree,registry),/cannot use OR/);delete get(tree,"d").attributes.uid;
 get(tree,"f").attributes.op=">";assert.throws(()=>compileTensorAuthoring(tree,registry),/non-constant|requires a direct|prototype/i);delete get(tree,"f").attributes.op;
 get(tree,"i").children[0].attributes={from:"d"};get(tree,"i").children[0].text="";assert.match(compileTensorAuthoring(tree,registry).populationXml,/from="d"/);
});
test("two real child resources remain separate even when rows have unequal cardinality; missing mandatory path fails",()=>{
 const plan=compileTensorAuthoring(fixture(),registry),r=reply([
 {tensorRoot:U("urn:A"),tensorV1:B("b1"),tensorV2:L("25000"),tensorV3:L("10")},
 {tensorRoot:U("urn:A"),tensorV1:B("b2"),tensorV2:L("5000"),tensorV3:L("100")},
 {tensorRoot:U("urn:A"),tensorV1:B("b2"),tensorV2:L("6000"),tensorV3:L("100")},
 ]);
 const evidence=decodeTensorEvidence(plan,projection,r);const candidates=expandFeatureTree(plan,evidence);
 assert.equal(candidates.length,1);const children=candidates[0].axes[0].objects;assert.equal(children.length,2);
 assert.deepEqual(children[0].axes.map(a=>a.objects.map(o=>o.term.value)),[["25000"],["10"]]);assert.deepEqual(children[1].axes.map(a=>a.objects.map(o=>o.term.value)),[["5000","6000"],["100"]]);assert.equal(children[1].witnessRows.length,3);assert.throws(()=>decodeTensorEvidence(plan,projection,reply([{tensorRoot:U("urn:B")}])),/not witnessed|not a valid correlated/);
 assert.equal(evidence.edges.length,11);assert.equal(evidence.edges.find(e=>e.branchId==="i")?.child.value,"urn:country");assert.ok(evidence.rows.some(r=>r.bindings.i?.value==="urn:country"));
 const another=decodeTensorEvidence(plan,projection,{...r,scope:"response2"});assert.notEqual(sankeyTermKey(evidence.rows[0].bindings.d),sankeyTermKey(another.rows[0].bindings.d));
});
test("complete empty, truncated, partial, duplicate, cancelled, malformed and orphan evidence",()=>{
 const plan=compileTensorAuthoring(fixture(),registry);const good={tensorRoot:U("urn:A"),tensorV1:B("b1"),tensorV2:L("12")};
 assert.deepEqual(expandFeatureTree(plan,decodeTensorEvidence(plan,projection,rawReply([{}],0))),[]);
 assert.throws(()=>decodeTensorEvidence(plan,projection,rawReply([good],2)),/row count mismatch/);
 assert.throws(()=>decodeTensorEvidence(plan,projection,{...rawReply([good]),status:206}),/incomplete/);
 assert.throws(()=>decodeTensorEvidence(plan,projection,{...rawReply([good]),partial:true}),/incomplete/);
 assert.throws(()=>decodeTensorEvidence(plan,projection,rawReply([good,good])),/duplicate/);
 assert.throws(()=>decodeTensorEvidence(plan,projection,rawReply([{tensorRoot:U("urn:A"),tensorV2:L("12")}])) ,/without its actual parent/);
 assert.throws(()=>decodeTensorEvidence(plan,projection,rawReply([{tensorRoot:L("12")}])) ,/must be a resource/);
 assert.throws(()=>decodeTensorEvidence(plan,projection,rawReply([{...good,tensorV2:L("1"),tensorV3:L("2")}])) ,/not a valid correlated relationship path/);
 assert.throws(()=>decodeTensorEvidence(plan,projection,rawReply([good])) ,/hard relationship was not witnessed/);
 const controller=new AbortController();controller.abort();assert.throws(()=>decodeTensorEvidence(plan,projection,rawReply([good]),controller.signal),/abort/i);
});
test("Sankey shared descendant acquisition retains branch identity and reports cap rather than inventing links",async()=>{
 const branches=[{id:"a",iri:"urn:p",direction:"forward" as const,label:"p",children:[{id:"b",iri:"urn:q",direction:"forward" as const,label:"q",children:[]}]}];
 const initial=new Map([["a",[{type:"uri",value:"urn:x"},{type:"uri",value:"urn:y"}]]]);
 const result=await acquireSankeyDescendants(branches,initial,{termsPerBranch:1,maxRequests:2,batchSize:1,columnBatchSize:1},async(cols,parents)=>{assert.equal(cols[0].id,"b");assert.equal(parents.length,1);return new Map([["urn:x",[{property:"urn:q",direction:"forward",values:[{type:"literal",value:"42"}]}]]]);},new AbortController().signal);
 assert.equal(result.truncated,true);assert.equal(result.edges.length,1);assert.equal(result.edges[0].branchId,"b");
});
test("exact XML round-trip retains Axis metadata; data-plane cloning and ordinary Browse do not interpret it",async()=>{
 const {parseFctAuthoringTree,snapshotFctQueryXml,cloneFctQueryTree}=await import("../src/lib/fct-query-clone");
 const {compileFctXmlToSparql}=await import("../src/lib/fct-sparql-translator");
 const tree=fixture();get(tree,"f").text=" 0025000 ";
 const xml=serializeFctQuery(tree);const exact=parseFctAuthoringTree(xml);
 assert.equal(get(exact,"f").text," 0025000 ");assert.ok(get(exact,"e").children.some(c=>c.name==="axis"));
 assert.match(serializeFctQuery(cloneFctQueryTree(exact,"exact")),/<axis\b/);
 const data=serializeFctQuery(cloneFctQueryTree(exact,"data"));assert.doesNotMatch(data,/<axis\b/);
 assert.equal(compileFctXmlToSparql(xml).query,compileFctXmlToSparql(data).query);
 const detached=snapshotFctQueryXml(xml,"data");assert.doesNotMatch(detached,/<axis\b/);assert.equal(get(parseFctAuthoringTree(detached),"f").text," 0025000 ");
});
test("SPARQL execution plan retains graph scope and hard variables, mandatory descendants, count witness and row guard",async()=>{
 const {compileTensorExecutionPlan,compileTensorExecutionPlanFromXml}=await import("../src/lib/tensor/execution-plan");
 const tree=fixture();get(tree,"d").children.push(prop("l","urn:schoolCountry",[uri("m","urn:country"),n("al","axis")]));
 const plan=compileTensorExecutionPlan(tree,registry),query=plan.sparql;
 assert.match(query,/COUNT\(\*\) AS \?tensorCount/);assert.match(query,/GRAPH ns\d+:g/);assert.equal([...query.matchAll(/\bLIMIT\s+10001\b/gi)].length,2);assert.doesNotMatch(query,/OFFSET 22|urn:exemplar|25000/);
  const school=/\?a ns\d+:school (\?d) \./.exec(query);assert.ok(school);const variable=school![1];
  assert.match(query,new RegExp(`${variable.replace("?","\\?")} ns\\d+:schoolCountry`));assert.match(query,new RegExp(`${variable.replace("?","\\?")} ns\\d+:enrollment`));assert.ok(query.includes(`${variable} AS ?tensorV1`));
 assert.ok(query.includes(`${variable} AS ?tensorV1`));
 // Both compulsory features have exact binding witnesses. schoolCountry
 // must use the same school variable as the population, not another edge.
 assert.deepEqual(plan.projection.columns,[...projection.columns.slice(0,3),{branchId:"l",column:"tensorV4"},{branchId:"i",column:"tensorV5"}]);
 
  const country=new RegExp(`${variable.replace("?","\\?")} ns\\d+:schoolCountry (\\?l) \\.`).exec(query);assert.ok(country);
 assert.ok(query.includes(`${country![1]} AS ?tensorV4`));
 assert.equal(plan.authoring.branches[0].children.find(b=>b.id==="l")?.hardRid,"l");
 assert.deepEqual(plan.authoring.prototype.axes[0].features[0].children.map(a=>a.branch.id),["e","g","l"]);
 assert.deepEqual(plan.projection.paths,[["d","e"],["d","g"],["d","l"],["i"]]);
 assert.match(query,/UNION/);
 const response=factorizedReply([{tensorRoot:U("urn:A"),tensorV1:B("school"),tensorV2:L("25000"),tensorV3:L("100"),tensorV4:U("urn:country"),tensorV5:U("urn:country")}],plan.projection);
 const evidence=decodeTensorEvidence(plan.authoring,plan.projection,response);
 const edge=evidence.edges.find(e=>e.branchId==="l");assert.equal(edge?.parent.value,"school");assert.equal(edge?.child.value,"urn:country");
 assert.equal(compileTensorExecutionPlanFromXml(serializeFctQuery(tree),registry).sparql,query);
 if(process.env.MAESTRO_TENSOR_TEST_QUERY_FILE){const {writeFileSync}=await import("node:fs");writeFileSync(process.env.MAESTRO_TENSOR_TEST_QUERY_FILE,query);}
});
test("Sheet evidence budget applies one shared N+1 bound and rejects its truncation witness",async()=>{
 const plan=compileTensorExecutionPlan(fixture(),registry,37);
 assert.equal(plan.projection.maxRows,37);
 assert.equal([...plan.sparql.matchAll(/\bLIMIT\s+38\b/gi)].length,2);
 const bindings=Array.from({length:38},(_,i)=>({tensorRoot:U("urn:over-budget:"+i),tensorV1:B("school"+i)}));
 const response=rawReply(bindings,38,"over-budget",plan.projection);
 assert.throws(()=>decodeTensorEvidence(plan.authoring,plan.projection,response),/exceeds the configured 37-row Sheet limit; truncation witness found/);
 assert.throws(()=>compileTensorExecutionPlan(fixture(),registry,0),/row limit/);
 assert.throws(()=>compileTensorExecutionPlan(fixture(),registry,50001),/row limit/);
});

test("compiled and materialized Stage 3 evidence flows into exact Stage 4 root ranking",async()=>{
 const {compileTensorExecutionPlan,materializeTensorExecutionPlan}=await import("../src/lib/tensor/execution-plan");
 const {executeTensorPlan}=await import("../src/lib/tensor/executor");
 const plan=compileTensorExecutionPlan(fixture(),registry);
 const data=reply([
  {tensorRoot:U("urn:B"),tensorV1:B("b1"),tensorV2:L("25000"),tensorV3:L("10")},
  {tensorRoot:U("urn:B"),tensorV1:B("b2"),tensorV2:L("5000"),tensorV3:L("100")},
  {tensorRoot:U("urn:A"),tensorV1:B("a1"),tensorV2:L("25000"),tensorV3:L("100")},
  {tensorRoot:U("urn:C"),tensorV1:B("c1"),tensorV2:L("0"),tensorV3:L("0")},
 ]);
 const compiled=materializeTensorExecutionPlan(plan,data);
 const r=await executeTensorPlan(compiled,registry,{});
 assert.deepEqual(r.ranked.map(c=>c.root.value),["urn:A","urn:B","urn:C"]);
 assert.equal(r.ranked[0].score,1);assert.ok(Math.abs(r.ranked[1].score-.5)<1e-12);assert.ok(Math.abs(r.ranked[2].score-(1-Math.sqrt(.5)))<1e-12);
 assert.equal(r.ranked[0].trace.axes.length,2);assert.equal(r.ranked[0].trace.axes[1].features[0].pairs[0].provenance,"query-tree");assert.ok(compiled.evidence.rows.some(row=>row.bindings.i?.value==="urn:country"));
 assert.equal(r.ranked[1].trace.axes[0].features[0].pairs.length,2);
});

test("Stage 6: complete recursive ranking is the sole source of paged Spider geometry, and a replacement mount revokes publication",async()=>{
 const {compileTensorExecutionPlan,compileTensorExecutionPlanFromXml,materializeTensorExecutionPlan}=await import("../src/lib/tensor/execution-plan");
 const {executeTensorPlan}=await import("../src/lib/tensor/executor");
 const {ProviderFurnitureChannel}=await import("../src/lib/provider-workspace-furniture");
 const {resultRows,currentRankedPage,makeSpiderGeometry,focusTensorPopulation,focusedResultRows,focusedPageGeometry}=await import("../src/lib/tensor/resemblance-presentation");
 const xml=readFileSync("tests/fixtures/tensor-resemblance-smoke.xml","utf8");
 const plan=compileTensorExecutionPlanFromXml(xml,registry);
 if(process.env.MAESTRO_STAGE6_QUERY_FILE){const {writeFileSync}=await import("node:fs");writeFileSync(process.env.MAESTRO_STAGE6_QUERY_FILE,plan.sparql);}
 // Expected factorized response for the revised named-graph fixture.
 // Blank-node labels are deterministic within this fixture only.
 const data={status:200,partial:false,scope:"stage6-fixture-response",payload:JSON.parse(readFileSync("tests/fixtures/tensor-resemblance-smoke.sparql.json","utf8"))};
 const owner=new AbortController();
 const materialized=materializeTensorExecutionPlan(plan,data,owner.signal);
 const ranking=await executeTensorPlan(materialized,registry,{signal:owner.signal});
 const rows=resultRows(ranking,uri=>uri.split(":").pop()!);
 assert.deepEqual(rows.map(r=>r.title),["A","B","C"]);
 assert.equal(rows[0].score,1);assert.ok(Math.abs(rows[1].score!-.5)<1e-12);assert.ok(Math.abs(rows[2].score!-(1-Math.sqrt(.5)))<1e-12);
 const channel=new ProviderFurnitureChannel(2);channel.attach(owner.signal);channel.publish(owner.signal,{complete:true,rows});
 const page=channel.read(owner.signal);assert.equal(page.total,3);assert.deepEqual(page.rows.map(r=>r.title),["A","B"]);
 const rootPopulation=focusTensorPopulation(plan.authoring,ranking,uri=>uri,materialized.evidence);
 assert.deepEqual(rootPopulation.branches.map(b=>b.id),["d","i"]);
 assert.equal(rootPopulation.axes.length,2); // compulsory country participates in the common aggregation
 const geometry=(p:typeof page)=>{
   assert.deepEqual(currentRankedPage(ranking,p).map(r=>r.root.value),p.rows.map(r=>r.uri));
   return focusedPageGeometry(rootPopulation,p,uri=>uri);
 };
 const first=geometry(page);assert.deepEqual(first.series.map(s=>s.key),["prototype",rows[0].uri,rows[1].uri]);
 assert.ok(!first.anchors.find(a=>a.branchId==="i")?.unscored);
 // A deliberately one-dimensional geometry has one dot, but retains both
 // actual school operands. Do not confuse this with the full structural UI.
 const scalar=makeSpiderGeometry([plan.authoring.prototype.axes[0]],[ {key:rows[1].uri,label:rows[1].title,color:rows[1].color!,trace:ranking.ranked[1].trace}],uri=>uri);
 assert.equal(scalar.series[1].vertices.length,1);assert.equal(scalar.series[1].vertices[0].values?.length,2);
 const b=first.series[2].vertices.filter(v=>v.branchId==="d");assert.equal(b.length,2);assert.equal(rows[1].badges?.length,3);assert.ok(b.every(v=>v.child&&v.term?.type==="bnode"));assert.equal(b.filter(v=>v.winner).length,1);assert.ok(b.every(v=>Math.abs(v.radius-(1-Math.sqrt(.5)))<1e-12));assert.equal(first.series[2].vertices.find(v=>v.branchId==="i")?.radius,1);
 channel.select(rows[1].uri);channel.highlight(rows[1].uri);assert.equal(channel.read(owner.signal).highlightedUri,rows[1].uri);
 channel.setPage(1);const second=channel.read(owner.signal);assert.equal(second.selectedUri,"");assert.ok(Math.abs(second.rows[0].score!-(1-Math.sqrt(.5)))<1e-12);assert.deepEqual(geometry(second).series.map(s=>s.key),["prototype",rows[2].uri]);
 const {parseFctAuthoringTree}=await import("../src/lib/fct-query-clone");
 const moved=parseFctAuthoringTree(xml);const view=moved.children.find(x=>x.name==="view")!;moved.children=moved.children.filter(x=>x!==view);get(moved,"e").children.push(view);
 const focusPlan=compileTensorExecutionPlan(moved,registry);assert.equal(focusPlan.authoring.rankKey,plan.authoring.rankKey);assert.equal(focusPlan.sparql,plan.sparql);
 const literalFocus=focusTensorPopulation(focusPlan.authoring,ranking,uri=>uri,materialized.evidence);assert.equal(literalFocus.focusId,"e");assert.equal(literalFocus.note,undefined);
 get(moved,"e").children=get(moved,"e").children.filter(x=>x!==view);get(moved,"d").children.push(view);
 const schoolPlan=compileTensorExecutionPlan(moved,registry);assert.equal(schoolPlan.authoring.rankKey,plan.authoring.rankKey);assert.equal(schoolPlan.sparql,plan.sparql);
 const local=focusTensorPopulation(schoolPlan.authoring,ranking,uri=>uri,materialized.evidence);
 const childRows=focusedResultRows(local,uri=>uri);assert.equal(childRows.length,4);assert.equal(childRows[0].score,1);assert.ok(childRows.every(r=>r.blankNode&&r.uri!==r.blankNode.label));
 channel.publish(owner.signal,{complete:true,rows:childRows});const childPage=channel.read(owner.signal);assert.equal(childPage.total,4);assert.deepEqual(focusedPageGeometry(local,childPage,uri=>uri).series.map(s=>s.key),["prototype",childRows[0].uri,childRows[1].uri]);
 assert.deepEqual(ranking.ranked.map(r=>r.root.value),rows.map(r=>r.uri));
 const next=new AbortController();owner.abort();channel.detach(owner.signal);channel.attach(next.signal);assert.throws(()=>channel.publish(owner.signal,{complete:true,rows}),/Inactive/);assert.equal(channel.read(next.signal).phase,"waiting");assert.equal(channel.read(next.signal).total,0);
 assert.throws(()=>materializeTensorExecutionPlan(plan,{...data,partial:true},next.signal),/incomplete/);
});

// The extra unscored projection must preserve the original hard population.
test("unscored resource focus acquires its exact hard binding without changing the ranking plan",async()=>{
 const {compileTensorExecutionPlan,compileTensorFocusedEvidencePlan}=await import("../src/lib/tensor/execution-plan");
 const {tensorFocusPath,unscoredResourceFocus,focusedResultRows}=await import("../src/lib/tensor/resemblance-presentation");
 const tree=fixture();tree.children=tree.children.filter(x=>x.name!=="view");get(tree,"i").children=[n("j","class",{iri:"urn:Country"}),view];
 const plan=compileTensorExecutionPlan(tree,registry);const before=JSON.stringify(plan);
 const projection=compileTensorFocusedEvidencePlan(plan,tensorFocusPath(plan.authoring));
 assert.deepEqual(projection.projection.columns,[{branchId:"i",column:"tensorV1"}]);assert.deepEqual(projection.projection.paths,[["i"]]);assert.equal(projection.authoring.branches[0].hardRid,"i");
 assert.match(projection.sparql,/ns\d+:country/);assert.match(projection.sparql,/COUNT\(\*\) AS \?tensorCount/);assert.match(projection.sparql,/ns\d+:school/);assert.equal(JSON.stringify(plan),before);
 const evidence=decodeTensorEvidence(projection.authoring,projection.projection,{status:200,partial:false,scope:"focus",payload:{head:{vars:["tensorRoot","tensorCount","tensorV1"]},results:{bindings:[{tensorCount:L("2"),tensorRoot:U("urn:A"),tensorV1:U("urn:country")},{tensorCount:L("2"),tensorRoot:U("urn:B"),tensorV1:U("urn:country")}]}}});
 const local=unscoredResourceFocus({focusId:"i",focusLabel:"country",axes:[],branches:[],entries:[],firstFeature:false,rejected:0},evidence);
 assert.deepEqual(focusedResultRows(local,x=>x).map(r=>[r.uri,r.score]),[["urn:country",undefined]]);
 assert.throws(()=>decodeTensorEvidence(projection.authoring,projection.projection,{status:206,partial:true,scope:"focus",payload:{}}),/incomplete/);
});


test("stock authored and inferred features use correlated factorized acquisition",async()=>{
 const {compileTensorExecutionPlanFromXml}=await import("../src/lib/tensor/execution-plan");
 const xml=readFileSync("tests/fixtures/tensor-query-tree-stock.xml","utf8");
 const plan=compileTensorExecutionPlanFromXml(xml,registry);
 assert.match(plan.sparql,/UNION/);assert.equal(plan.projection.columns.length,7);assert.ok(plan.projection.paths.length>1);
 const governor=plan.authoring.prototype.axes[0].features[0].children.find(a=>a.branch.id==="n")!;
 assert.equal(governor.features[0].children.find(a=>a.branch.id==="a3")?.features[0].provenance,"metric");assert.doesNotMatch(plan.sparql,/Republican_Party_/);assert.equal(plan.authoring.branches[0].children.find(a=>a.id==="n")?.children.find(a=>a.id==="a3")?.hardRid,"m");
});
test("query-tree alternatives use the ordinary bound value and do not invent a matching alternative",async()=>{
 const {compileTensorExecutionPlan,materializeTensorExecutionPlan}=await import("../src/lib/tensor/execution-plan");
 const {executeTensorPlan}=await import("../src/lib/tensor/executor");
 const tree=fixture(),country=get(tree,"i");country.children=[uri("j","urn:country"),uri("k","urn:other"),n("ak","axis")];country.children.filter(v=>v.name==="value").forEach(v=>v.attributes.uid="a");
 const plan=compileTensorExecutionPlan(tree,registry);
 const data=reply([{tensorRoot:U("urn:A"),tensorV1:B("school"),tensorV2:L("25000"),tensorV3:L("100"),tensorV4:U("urn:other")}]);
 const ranking=await executeTensorPlan(materializeTensorExecutionPlan(plan,data),registry,{});
 assert.equal(ranking.ranked[0].trace.axes.length,2);assert.equal(ranking.ranked[0].score,1);assert.match(plan.authoring.populationXml,/ns\d+:other/);
});
test("compulsory carrier keeps the original recursive child score without a new identity blend",async()=>{
 const {compileTensorExecutionPlan,materializeTensorExecutionPlan}=await import("../src/lib/tensor/execution-plan");
 const {executeTensorPlan}=await import("../src/lib/tensor/executor");
 const tree=fixture();get(tree,"d").children.unshift(uri("k","urn:school"));get(tree,"d").children.push(n("al","axis"));
 const plan=compileTensorExecutionPlan(tree,registry);
 const ranking=await executeTensorPlan(materializeTensorExecutionPlan(plan,reply([{tensorRoot:U("urn:A"),tensorV1:U("urn:school"),tensorV2:L("25000"),tensorV3:L("0")}])) ,registry,{});
 const pair=ranking.ranked[0].trace.axes[0].features[0].pairs[0];assert.equal(pair.closeness,pair.child!.score);assert.ok(Math.abs(pair.closeness!-(1-Math.sqrt(.5)))<1e-12);
});

test("factorized evidence avoids sibling products without changing candidate membership or recursive features",async()=>{
 const {compileTensorExecutionPlan,materializeTensorExecutionPlan}=await import("../src/lib/tensor/execution-plan");
 const plan=compileTensorExecutionPlan(fixture(),registry);
 assert.deepEqual(plan.projection.paths,[["d","e"],["d","g"],["i"]]);
 const root=U("urn:A"),school=B("school"),country=U("urn:country");
 const wide=Array.from({length:20},(_,i)=>Array.from({length:30},(_,j)=>({tensorRoot:root,tensorV1:school,tensorV2:L(String(i)),tensorV3:L(String(j)),tensorV4:country}))).flat();
 const response=factorizedReply(wide,plan.projection);
 assert.equal(wide.length,600);assert.equal(response.payload.results.bindings.length,51);
 const actual=materializeTensorExecutionPlan(plan,response);assert.equal(actual.candidates.length,1);
 const child=actual.candidates[0].axes[0].objects[0];assert.equal(child.term.type,"bnode");assert.equal(child.axes[0].objects.length,20);assert.equal(child.axes[1].objects.length,30);
 assert.equal(actual.candidates[0].axes.length,2);assert.ok(actual.evidence.rows.some(row=>row.bindings.i?.value==="urn:country"));
 assert.throws(()=>materializeTensorExecutionPlan(plan,{...response,payload:{...response.payload,results:{bindings:response.payload.results.bindings.slice(0,-1)}}}),/row count mismatch/);
});

test("party prototype compiles country, colour and founder birthplace as separate exact paths",async()=>{
 const {compileTensorExecutionPlanFromXml}=await import("../src/lib/tensor/execution-plan");
 const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" addr="$ALL$@https://example.org/sparql" id="a">
 <property iri="http://dbpedia.org/ontology/party" rid="o" id="b8">
 <value datatype="uri" id="b9">http://dbpedia.org/resource/Social_Credit_Party_of_Canada</value>
 <property iri="http://dbpedia.org/property/country" rid="p" id="ba"><value xml:lang="en" id="bb">Canada</value><axis id="bj"><weight feature="bb" id="bk">5</weight></axis></property>
 <property iri="http://dbpedia.org/property/colours" rid="q" id="bc"><value xml:lang="en" id="bd">Green</value><axis id="bl"><weight feature="bd" id="bm">5</weight></axis></property>
 <property iri="http://dbpedia.org/property/founder" rid="r" id="be"><property iri="http://dbpedia.org/ontology/birthPlace" rid="s" id="bf"><value datatype="string" id="bg">Kippen, Ontario, Canada</value><axis id="bn"><weight feature="bg" id="bo">5</weight></axis></property></property>
 <axis id="bh"><weight feature="b9" id="bi">5</weight></axis></property><view type="list" limit="30" offset="0" id="c"/></query>`;
 const plan=compileTensorExecutionPlanFromXml(xml,registry);
 assert.deepEqual(plan.projection.paths,[["b8","ba"],["b8","bc"],["b8","be","bf"]]);
 assert.match(plan.authoring.populationXml,/birthPlace/);assert.match(plan.authoring.populationXml,/<property\b/);
 assert.equal([...plan.sparql.matchAll(/\bLIMIT\s+10001\b/gi)].length,2);assert.match(plan.sparql,/UNION/);
 assert.doesNotMatch(plan.sparql,/Social_Credit_Party_of_Canada|Kippen, Ontario, Canada/);
});

// The original live query is unchanged; authored compulsory bindings remain.
test("candidate shape preserves anchors, view, group and hard bindings; mixed direct values compare independently",()=>{
 const tree=fixture();get(tree,"d").attributes.group="true";tree.attributes.order="yes";tree.children.unshift(n("ay","a",{href:"e"}));get(tree,"e").children.push(lit("az","10"));
 const before=JSON.stringify(tree),plan=compileTensorAuthoring(tree,registry);assert.equal(JSON.stringify(tree),before);assert.equal(plan.populationTree.attributes.order,"yes");assert.equal(get(plan.populationTree,"d").attributes.group,"true");assert.equal(get(plan.populationTree,"ay").attributes.href,"e");assert.equal(get(plan.populationTree,"az").text,"10");assert.ok(!get(plan.populationTree,"e").children.some(v=>v.id==="f"));assert.equal(plan.branches[0].children[0].hardRid,undefined);
});

 test("candidate XML itself compiles all mandatory paths from a nested view",async()=>{
 const {compileTensorExecutionPlan}=await import("../src/lib/tensor/execution-plan");
 const tree=fixture();tree.children=tree.children.filter(v=>v.name!=="view");get(tree,"d").children.push(n("z","view",{type:"text",limit:"2",offset:"22"}));
 const plan=compileTensorExecutionPlan(tree,registry);
 assert.match(plan.authoring.populationXml,/<view[^>]*type="text"/);
 assert.match(plan.sparql,/ns\d+:school/);assert.match(plan.sparql,/ns\d+:enrollment/);assert.match(plan.sparql,/ns\d+:endowment/);
 assert.doesNotMatch(plan.sparql,/25000|OFFSET 22/);
 assert.ok(plan.authoring.branches[0].hardRid);assert.ok(plan.authoring.branches[0].children.every(b=>b.hardRid));
 assert.equal((plan.sparql.match(/OPTIONAL/g)??[]).length,1); // count witness only
 });

// Exact stock scenario: no explicit weights, only the three numeric axes.
test("stock John/Idaho automatically relaxes only unconfigured property bindings",async()=>{
 const {parseFctAuthoringTree}=await import("../src/lib/fct-query-clone");
 const {compileTensorExecutionPlan}=await import("../src/lib/tensor/execution-plan");
 const tree=parseFctAuthoringTree(readFileSync("tests/fixtures/tensor-query-tree-stock.xml","utf8"));
 const clear=(nodes:FctQueryNode[]):FctQueryNode[]=>nodes.filter(n=>n.name!=="weight").map(n=>({...n,children:clear(n.children)})).filter(n=>n.name!=="axis"||n.children.length>0);
 tree.children=clear(tree.children);const governor=get(tree,"n"),view=governor.children.find(v=>v.name==="view")!;governor.children=governor.children.filter(v=>v!==view);tree.children.push(view);
 const before=serializeFctQuery(tree),plan=compileTensorExecutionPlan(tree,registry);const features:import("../src/lib/tensor/compiler").PrototypeFeature[]=[];
 const visit=(axes:readonly import("../src/lib/tensor/compiler").PrototypeAxis[])=>{for(const a of axes)for(const f of a.features){features.push(f);assert.equal(a.specification.weights[f.id],5);visit(f.children);}};visit(plan.authoring.prototype.axes);
 assert.deepEqual(features.map(f=>f.id).sort(),["a4","a6","p","q","u","v","w"].sort());
 const relaxed=["a4","p","q","w"],retained=["a6","u","v"];
 for(const f of features){const isRelaxed=relaxed.includes(f.id);assert.equal(f.provenance,isRelaxed?"metric":"query-tree");assert.equal(plan.authoring.populationXml.includes(f.term.value),!isRelaxed);assert.equal(plan.sparql.includes(f.term.value),!isRelaxed);}
 assert.deepEqual(features.filter(f=>f.provenance==="query-tree").map(f=>f.id).sort(),retained.sort());
 assert.equal(serializeFctQuery(tree),before);assert.doesNotMatch(plan.authoring.populationXml,/<axis\b|prototypical=/);
 assert.equal(plan.projection.columns.length,7);assert.equal(plan.authoring.configurationFocusId,"a");
  assert.match(plan.sparql,/JOHN/i);assert.match(plan.sparql,/Politician/);assert.match(plan.sparql,/PREFIX ns\d+: <http:\/\/schema\.org\/>/);assert.match(plan.sparql,/ns\d+:Person/);
 assert.match(plan.sparql,/birthPlace/);assert.match(plan.sparql,/governor/);assert.match(plan.sparql,/timezone/);assert.match(plan.sparql,/dstOffset/);
});

test("implicit terminal features compare alternate candidates rather than reporting a compulsory perfect match",async()=>{
 const {compileTensorExecutionPlan,materializeTensorExecutionPlan}=await import("../src/lib/tensor/execution-plan");
 const {executeTensorPlan}=await import("../src/lib/tensor/executor");
 const tree=fixture();get(tree,"i").children=get(tree,"i").children.filter(n=>n.name!=="axis");
 const plan=compileTensorExecutionPlan(tree,registry);assert.doesNotMatch(plan.authoring.populationXml,/>urn:country</);
 const response=reply([{tensorRoot:U("urn:A"),tensorV1:B("school-a"),tensorV2:L("25000"),tensorV3:L("100"),tensorV4:U("urn:country")},{tensorRoot:U("urn:B"),tensorV1:B("school-b"),tensorV2:L("25000"),tensorV3:L("100"),tensorV4:U("urn:other")}]);
 const ranking=await executeTensorPlan(materializeTensorExecutionPlan(plan,response),registry,{});
 assert.deepEqual(ranking.ranked.map(c=>c.root.value),["urn:A","urn:B"]);assert.equal(ranking.ranked[0].score,1);assert.ok(ranking.ranked[1].score<1);
 assert.equal(ranking.ranked[1].trace.axes[1].features[0].pairs[0].provenance,"metric");assert.equal(ranking.ranked[1].trace.axes[1].features[0].pairs[0].closeness,0);
});

test("axis-less inverse property relaxes direct constants without deleting references, disabled values or nested structure",()=>{
 const tree=fixture();const country=get(tree,"i");country.name="property-of";country.children=[uri("j","urn:country"),n("am","value",{from:"d"}),n("an","value",{enabled:"false",datatype:"uri"},[],"urn:disabled")];
 const before=JSON.stringify(tree),plan=compileTensorAuthoring(tree,registry);assert.equal(JSON.stringify(tree),before);const candidate=get(plan.populationTree,"i");assert.equal(candidate.name,"property-of");assert.deepEqual(candidate.children.map(n=>n.id),["am","an"]);assert.equal(plan.prototype.axes[1].features[0].provenance,"metric");
});

test("optional axis configuration overlays internal defaults; required parameters without defaults stay required", async()=>{
 const {compileAxis,polygonSpecification}=await import("../src/lib/tensor/axis-specification");
 const axis=n("b","axis",{},[n("c","metric"),n("d","normalization"),n("e","weight",{feature:"f"}),n("g","missing")]);
 const spec=compileAxis(registry,axis,["f"],false);assert.equal(spec.weights.f,5);assert.equal(spec.metric?.iri,MUI+"RDFTermIdentity");assert.equal(spec.missing.iri,MUI+"MissingZero");
 const polygon=polygonSpecification(registry,n("b","axis",{},[n("c","specification",{},[n("d","param",{name:"tau"})])]));assert.equal(polygon.specification.metadata.tau,.5);
 assert.throws(()=>compileAxis(registry,n("b","axis",{},[n("c","metric",{iri:MUI+"AbsoluteDistance"}),n("d","normalization",{iri:MUI+"LinearNormalization"},[n("e","param",{name:"scale"})])]),["f"],false),/Missing parameter scale/);
});


test("Population Source mode persists in authoring XML but ordinary execution remains identical",async()=>{
 const {parseFctAuthoringTree,snapshotFctQueryXml,cloneFctQueryTree}=await import("../src/lib/fct-query-clone");
 const {serializeFctQuery}=await import("../src/lib/fct-query-serialize");
 const {ordinaryFctExecutionTree}=await import("../src/lib/fct-execution-tree");
 const xml='<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="$ALL$@https://example.org/sparql" tensor="true"><property id="b" iri="urn:p"><value id="c" datatype="uri">urn:value</value></property><view id="d" type="list" limit="30" offset="0"/></query>';
 const tree=parseFctAuthoringTree(xml);assert.equal(tree.attributes.tensor,"true");
 assert.equal(parseFctAuthoringTree(serializeFctQuery(tree)).attributes.tensor,"true");
 assert.equal(cloneFctQueryTree(tree,"exact").attributes.tensor,"true");assert.equal(cloneFctQueryTree(tree,"data").attributes.tensor,undefined);
 assert.equal(parseFctAuthoringTree(snapshotFctQueryXml(xml,"data")).attributes.tensor,undefined);
 assert.equal(ordinaryFctExecutionTree(tree).attributes.tensor,undefined);assert.equal(tree.attributes.tensor,"true");
});

test("literal-valued parent retains recursive derived RGB child projections by canonical node ID",()=>{
 const child=(id:string,valueId:string,value:string,axisId:string,metricId:string,normalizationId:string,weightId:string)=>prop(id,"urn:gpml:fillColor",[
   lit(valueId,value,"integer"),
   n(axisId,"axis",{},[
     n(metricId,"metric",{iri:MUI+"AbsoluteDistance",version:"1.0.0"}),
     n(normalizationId,"normalization",{iri:MUI+"LinearNormalization",version:"1.0.0"},[n(normalizationId+"0","param",{name:"scale",value:"100"})]),
     n(weightId,"weight",{feature:valueId},[],"5"),
   ]),
 ],{derive:"function",pid:"b"});
 const parent=prop("b","urn:gpml:fillColor",[
   lit("c","ffe4e8","string"),
   child("d","e","555","f","g","h","i"),
   child("j","k","508","l","m","n","o"),
   child("p","q","512","r","s","t","u"),
   n("v","axis",{},[
     n("w","metric",{iri:MUI+"OntologicalDistance",version:"1.0.0"}),
     n("x","normalization",{iri:MUI+"ExactMatchNormalization",version:"1.0.0"}),
   ]),
 ]);
 const tree=ensureFctQueryIds({name:"query",attributes:{id:"a",addr:"urn:g@https://example.org/sparql"},children:[parent,view]});
 const plan=compileTensorAuthoring(tree,registry);
 const scored=plan.prototype.axes.find(axis=>axis.branch.id==="b")!;
 assert.equal(scored.specification.recursiveOntologicalSuppressed,true);
 assert.equal(scored.specification.recursivePresenceOnly,undefined);
 assert.deepEqual(scored.features[0].children.map(axis=>axis.branch.id),["d","j","p"]);
 assert.deepEqual(plan.branches[0].children.map(branch=>branch.id),["d","j","p"]);
 assert.ok(plan.branches[0].children.every(branch=>branch.derived===true));
 const populationParent=plan.populationTree.children.find(node=>node.id==="b")!;
 assert.ok(populationParent.children.some(node=>node.name==="value"&&node.text==="ffe4e8"));
 for(const id of ["d","j","p"]){
   const derived=populationParent.children.find(node=>node.id===id)!;
   assert.ok(!derived.children.some(node=>node.name==="value"),"derived prototype output must not become a candidate equality filter");
 }
});

test("literal parent candidate expands derived RGB evidence into a recursive candidate polygon",async()=>{
 const child=(id:string,valueId:string,value:string,axisId:string,metricId:string,normalizationId:string,weightId:string)=>prop(id,"urn:gpml:fillColor",[
   lit(valueId,value,"integer"),
   n(axisId,"axis",{},[
     n(metricId,"metric",{iri:MUI+"AbsoluteDistance",version:"1.0.0"}),
     n(normalizationId,"normalization",{iri:MUI+"LinearNormalization",version:"1.0.0"},[n(normalizationId+"0","param",{name:"scale",value:"100"})]),
     n(weightId,"weight",{feature:valueId},[],"5"),
   ]),
 ],{derive:"function",pid:"b"});
 const parent=prop("b","urn:gpml:fillColor",[
   lit("c","ffe4e8","string"),
   child("d","e","555","f","g","h","i"),
   child("j","k","508","l","m","n","o"),
   child("p","q","512","r","s","t","u"),
   n("v","axis",{},[
     n("w","metric",{iri:MUI+"OntologicalDistance",version:"1.0.0"}),
     n("x","normalization",{iri:MUI+"ExactMatchNormalization",version:"1.0.0"}),
   ]),
 ]);
 const shapeType=prop("z0","urn:gpml:shapeType",[
   lit("z1","RoundedRectangle","string"),
   n("z2","axis",{},[
     n("z3","metric",{iri:MUI+"LevenshteinDistance",version:"1.0.0"}),
     n("z4","normalization",{iri:MUI+"LinearNormalization",version:"1.0.0"},[n("z6","param",{name:"scale",value:"40"})]),
     n("z5","weight",{feature:"z1"},[],"5"),
   ]),
 ]);
 const tree=ensureFctQueryIds({name:"query",attributes:{id:"a",addr:"urn:g@https://example.org/sparql"},children:[shapeType,parent,view]});
 const authoring=compileTensorAuthoring(tree,registry);
 const projection:TensorEvidenceProjection={rootColumn:"root",countColumn:"count",maxRows:10000,paths:[["z0"],["b","d"],["b","j"],["b","p"]],columns:[
   {branchId:"z0",column:"shapeType"},{branchId:"b",column:"fillColor"},{branchId:"d",column:"red"},{branchId:"j",column:"green"},{branchId:"p",column:"blue"},
 ]};
 const str=(value:string)=>({type:"literal",value,datatype:"http://www.w3.org/2001/XMLSchema#string"});
 const integer=(value:string)=>({type:"literal",value,datatype:"http://www.w3.org/2001/XMLSchema#integer"});
 const rows:Record<string,unknown>[]=[
   {root:{type:"uri",value:"urn:candidate"},shapeType:str("RoundedRectangle"),fillColor:str("ffe4e8"),red:integer("500")},
   {root:{type:"uri",value:"urn:candidate"},shapeType:str("RoundedRectangle"),fillColor:str("ffe4e8"),green:integer("510")},
   {root:{type:"uri",value:"urn:candidate"},shapeType:str("RoundedRectangle"),fillColor:str("ffe4e8"),blue:integer("515")},
 ];
 const evidence=decodeTensorEvidence(authoring,projection,{status:200,partial:false,scope:"rgb-literal-parent",payload:{
   head:{vars:["root","count","shapeType","fillColor","red","green","blue"]},
   results:{bindings:rows.map(row=>({root:row.root,count:integer("3"),shapeType:row.shapeType,fillColor:row.fillColor,red:row.red,green:row.green,blue:row.blue}))},
 }});
 const candidates=expandFeatureTree(authoring,evidence);
 const parentAxis=candidates[0].axes.find(axis=>axis.branchId==="b")!;
 const parentObject=parentAxis.objects[0];
 assert.equal(parentObject.term.value,"ffe4e8");
 assert.deepEqual(parentObject.axes.map(axis=>axis.branchId),["d","j","p"]);
 assert.deepEqual(parentObject.axes.map(axis=>axis.objects[0]?.term.value),["500","510","515"]);
 const result=await executeTensorPlan({plan:{authoring},evidence,candidates,complete:true} as unknown as import("../src/lib/tensor/executor").MaterializedTensorPlan,registry,{});
 assert.equal(result.ranked.length,1);
 const geometry=makeSpiderGeometry(authoring.prototype.axes,[{key:"urn:candidate",label:"Candidate",color:"#2563eb",trace:result.ranked[0].trace}],iri=>iri,authoring.presentationBranches);
 const candidateSeries=geometry.series.find(series=>series.key==="urn:candidate")!;
 // The root polygon has exactly its two direct properties (shapeType and
 // fillColor); the three derived RGB axes belong to fillColor's child polygon.
 assert.equal(geometry.anchors.length,2,"the root has shapeType and fillColor, not the nested RGB children");
 assert.deepEqual(geometry.anchors.map(anchor=>anchor.branchId),["z0","b"]);
 assert.deepEqual([...new Set(candidateSeries.vertices.map(vertex=>vertex.branchId))].sort(),["b","z0"]);
 const childTrace=result.ranked[0].trace!.axes.find(axis=>axis.branchId==="b")!.features[0].pairs[0].child!;
 const prototypeFillColor=authoring.prototype.axes.find(axis=>axis.branch.id==="b")!;
 const childGeometry=makeSpiderGeometry(prototypeFillColor.features[0].children,[{key:"urn:candidate",label:"Candidate",color:"#2563eb",trace:childTrace}],iri=>iri,prototypeFillColor.features[0].children.map(axis=>axis.branch));
 assert.equal(childGeometry.anchors.length,3);
 assert.deepEqual([...new Set(childGeometry.series.find(series=>series.key==="urn:candidate")!.vertices.map(vertex=>vertex.branchId))].sort(),["d","j","p"]);
});

test("Tensor registry lookup expands CURIEs in the function node namespace without rewriting FCT XML",()=>{
 const tree=fixture();
 const axis=get(tree,"e").children.find(node=>node.name==="axis")!;
 axis.attributes["xmlns:t"]=MUI;
 axis.children=[n("al","metric",{iri:"t:LevenshteinDistance",version:"1.0.0"}),n("an","normalization",{iri:MUI+"LinearNormalization",version:"1.0.0"},[n("ao","param",{name:"scale",value:"10"})]),n("am","weight",{feature:"f"},[],"5")];
 const before=JSON.stringify(tree);
 const plan=compileTensorAuthoring(tree,registry);
 assert.equal(plan.prototype.axes[0].features[0].children[0].specification.metric?.iri,MUI+"LevenshteinDistance");
 assert.equal(JSON.stringify(tree),before);
 assert.match(serializeFctQuery(tree),/iri="(?:t|ns\d+):LevenshteinDistance"/);
});

test("prototype resource values and custom datatypes expand query-scoped CURIEs",async()=>{
 const {parseFctAuthoringTree}=await import("../src/lib/fct-query-clone");
 const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:ns1="http://dbpedia.org/ontology/" xmlns:ns4="http://dbpedia.org/resource/" xmlns:ns6="http://dbpedia.org/datatype/" addr="$ALL$@https://example.org/sparql" id="a">
 <property iri="ns1:party" rid="b8" id="a3"><value datatype="uri" id="a4">ns4:Republican_Party_\\(United_States\\)</value></property>
 <property iri="ns1:dstOffset" rid="b9" id="a5"><value datatype="ns6:second" id="a6">420.0</value></property>
 <view type="text" limit="30" offset="0" id="c"/></query>`;
 const plan=compileTensorAuthoring(parseFctAuthoringTree(xml),registry);
 const features=plan.prototype.axes.flatMap(axis=>axis.features);
 const party=features.find(feature=>feature.id==="a4")!;
 const offset=features.find(feature=>feature.id==="a6")!;
 assert.equal(party.term.type,"uri");
 assert.equal(party.term.value,"http://dbpedia.org/resource/Republican_Party_(United_States)");
 assert.equal(offset.term.type,"literal");
 assert.equal(offset.term.datatype,"http://dbpedia.org/datatype/second");
});

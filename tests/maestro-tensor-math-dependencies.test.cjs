'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
function load(relative,imports={}) {
  const source=fs.readFileSync(path.join(root,relative),'utf8');
  const output=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const mod={exports:{}};
  new Function('require','module','exports',output)(name=>{
    if(Object.hasOwn(imports,name))return imports[name];
    throw Error('Unmocked '+name+' from '+relative);
  },mod,mod.exports);
  return mod.exports;
}
const math=load('src/lib/tensor/math-dependencies.ts',{
  'fast-xml-parser':require('fast-xml-parser'),
  '../fct-execution-address':{requireFctExecutionAddress:addr=>{const split=addr.indexOf('@');if(split<1)throw Error('bad address');return {graph:addr.slice(0,split),endpoint:addr.slice(split+1)};}},
  '../client-personal-sparql':{personalContext:async()=>{throw Error('No personal session');},selectPersonal:async()=>{throw Error('Unexpected authenticated read');},updatePersonal:async()=>{throw Error('Unexpected authenticated write');}},
  '../constants/graphs':{GRAPH:{TENSOR:'urn:tensor'},resolveGraph:(_name,base)=>base},
  './math-constants':{MATH_NAMESPACE:'gttp://ggg.maestro.ecosys/ns/math#'}
});
const clientRegistry=load('src/lib/tensor/client-registry.ts',{
  '../constants/graphs':{GRAPH:{TENSOR:'urn:tensor'},resolveGraph:(_name,base)=>base},
  '../client-graph-seed':{readBrowserSeedTriples:async()=>[]},
  '../client-personal-sparql':{personalContext:async()=>({}),selectPersonal:async()=>[]},
  '../personal-auth':{loadPersonalAuthSession:async()=>null},
  './catalog':{TensorCatalog:class{}},
  './rdf-validation':{validateTensorRegistryRdf:async()=>{}},
  './math-constants':{MATH_NAMESPACE:math.MATH_NAMESPACE}
});
const node=(name,attributes={},children=[],text)=>({name,id:'',attributes,children,...(text===undefined?{}:{text})});
const formulaRows=()=>{
  const ns=math.MATH_NAMESPACE,rdf='http://www.w3.org/1999/02/22-rdf-syntax-ns#',xsd='http://www.w3.org/2001/XMLSchema#';
  const subject=ns+'SharedMean/1.0.0',p1=subject+'/parameter/x_1',p2=subject+'/parameter/x_2';
  const triples=[
    [rdf+'type',{type:'uri',value:ns+'FormulaDefinition'}],
    [ns+'formulaVersion',{type:'literal',value:'1.0.0'}],
    [ns+'formulaKind',{type:'literal',value:'aggregation'}],
    [ns+'latex',{type:'literal',value:'\\frac{x_1+x_2}{2}'}],
    [ns+'parameter',{type:'uri',value:p1}],
    [ns+'parameter',{type:'uri',value:p2}]
  ];
  const props=[
    [p1,ns+'parameterName',{type:'literal',value:'x_1'}],
    [p1,ns+'parameterOrder',{type:'literal',value:'1',datatype:xsd+'integer'}],
    [p1,ns+'parameterComment',{type:'literal',value:'First value'}],
    [p2,ns+'parameterName',{type:'literal',value:'x_2'}],
    [p2,ns+'parameterOrder',{type:'literal',value:'2',datatype:xsd+'integer'}],
    [p2,ns+'parameterComment',{type:'literal',value:'Second value'}]
  ];
  return triples.flatMap(([predicate,object])=>{
    if(object.type!=='uri')return [{s:{type:'uri',value:subject},p:{type:'uri',value:predicate},o:object}];
    const matches=props.filter(row=>row[0]===object.value);
    return matches.length?matches.map(([,pp,po])=>({s:{type:'uri',value:subject},p:{type:'uri',value:predicate},o:object,pp:{type:'uri',value:pp},po})):[{s:{type:'uri',value:subject},p:{type:'uri',value:predicate},o:object}];
  });
};
function xmlResult(rows) {
  const cell=(name,value)=>'<binding name="'+name+'"><'+value.type+(value.datatype?' datatype="'+value.datatype+'"':'')+'>'+String(value.value).replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</'+value.type+'></binding>';
  return '<sparql><head/><results>'+rows.map(row=>'<result>'+Object.entries(row).map(([name,value])=>cell(name,value)).join('')+'</result>').join('')+'</results></sparql>';
}
test('aux-addr is mandatory and primary query addr is never a math-registry fallback',async()=>{
  let calls=0;
  const api={executeQuery:async()=>{calls++;return ''},getWorkspaceContext:()=>({})};
  const tree={name:'query',attributes:{id:'a',addr:'https://primary.example/sparql','xmlns:math':math.MATH_NAMESPACE},children:[node('aggregation',{type:'custom'},[node('latex',{ref:'math:SharedMean',version:'1.0.0'})])]};
  await assert.rejects(math.resolveTensorMathDependencies(tree,api,new AbortController().signal,{}),/@aux-addr/);
  assert.equal(calls,0);
});
test('shared formula resolution reads only aux-addr through public SPARQL and returns inline math',async()=>{
  const aux='urn:shared-math@https://shared.example/sparql',rows=formulaRows(),calls=[];
  const api={executeQuery:async request=>{calls.push(request);return request.sparql.includes('COUNT(*)')?xmlResult([{count:{type:'literal',value:String(rows.length),datatype:'http://www.w3.org/2001/XMLSchema#integer'}}]):xmlResult(rows);},getWorkspaceContext:()=>({})};
  const source={name:'query',attributes:{id:'a',addr:'https://primary.example/sparql','aux-addr':aux,'xmlns:math':math.MATH_NAMESPACE},children:[node('axis',{},[node('aggregation',{type:'custom'},[node('latex',{ref:'math:SharedMean',version:'1.0.0'}),node('argument',{name:'x_1',node:'b',comment:'First value'}),node('argument',{name:'x_2',node:'c',comment:'Second value'})])])]};
  const resolved=await math.resolveTensorMathDependencies(source,api,new AbortController().signal,{});
  assert.equal(calls.length,2);
  assert.ok(calls.every(call=>call.addr===aux));
  const latex=resolved.children[0].children[0].children.find(child=>child.name==='latex');
  assert.equal(latex.text,'\\frac{x_1+x_2}{2}');
  assert.equal(latex.attributes.ref,undefined);
  assert.equal(latex.attributes.version,undefined);
  const definitions=math.collectReferencedMathDefinitions(source,resolved);
  assert.equal(definitions.length,1);
  assert.equal(definitions[0].kind,'aggregation');
  assert.equal(definitions[0].parameters[1].comment,'Second value');
});
test('shared definitions are imported immutably into the recipient personal Tensor graph',async()=>{
  let localRows=[];const writes=[],session={};
  const personal=load('src/lib/tensor/math-dependencies.ts',{
    'fast-xml-parser':require('fast-xml-parser'),
    '../fct-execution-address':{requireFctExecutionAddress:addr=>{const split=addr.indexOf('@');if(split<1)throw Error('bad address');return {graph:addr.slice(0,split),endpoint:addr.slice(split+1)};}},
    '../client-personal-sparql':{
      personalContext:async()=>({session,base:'urn:recipient-personal',addr:'urn:recipient-personal@https://personal.example/sparql'}),
      selectPersonal:async query=>query.includes('COUNT(*)')?[{count:{type:'literal',value:String(localRows.length)}}]:localRows,
      updatePersonal:async update=>{writes.push(update);localRows=formulaRows();}
    },
    '../constants/graphs':{GRAPH:{TENSOR:'urn:tensor'},resolveGraph:(_name,base)=>base},
    './math-constants':{MATH_NAMESPACE:'gttp://ggg.maestro.ecosys/ns/math#'}
  });
  const calls=[],api={
    executeQuery:async request=>{calls.push(request);return request.sparql.includes('COUNT(*)')?xmlResult([{count:{type:'literal',value:String(formulaRows().length),datatype:'http://www.w3.org/2001/XMLSchema#integer'}}]):xmlResult(formulaRows());},
    getWorkspaceContext:()=>({})
  };
  const source={name:'query',attributes:{id:'a',addr:'https://primary.example/sparql','aux-addr':'urn:shared@https://shared.example/sparql','xmlns:math':personal.MATH_NAMESPACE},children:[node('axis',{},[node('aggregation',{type:'custom'},[node('latex',{ref:'math:SharedMean',version:'1.0.0'}),node('argument',{name:'x_1',node:'b',comment:'First value'}),node('argument',{name:'x_2',node:'c',comment:'Second value'})])])]};
  const resolved=await personal.resolveTensorMathDependencies(source,api,new AbortController().signal,{});
  assert.equal(calls.length,2);assert.ok(calls.every(call=>call.addr===source.attributes['aux-addr']));
  assert.equal(writes.length,1);assert.match(writes[0],/GRAPH <urn:recipient-personal>/);
  assert.equal(resolved.children[0].children[0].children.find(child=>child.name==='latex').text,'\\frac{x_1+x_2}{2}');
});
test('Tensor registry excludes math definitions before SHACL and trusted-kernel decoding',()=>{
 const managed=new Set(['urn:built-in']);
 const rows=[
  {subject:{value:'urn:built-in'},predicate:{value:'urn:p'},object:{value:'urn:o'}},
  {subject:{value:'urn:ordinary-extension'},predicate:{value:'urn:p'},object:{value:'urn:o'}},
  {subject:{value:math.MATH_NAMESPACE+'Mean/1.0.0'},predicate:{value:'urn:p'},object:{value:'urn:o'}},
  {subject:{value:math.MATH_NAMESPACE+'Mean/1.0.0/parameter/x_1'},predicate:{value:'urn:p'},object:{value:'urn:o'}}
 ];
 assert.deepEqual(clientRegistry.filterTensorRegistryExtension(rows,managed),[rows[1]]);
});
test('referenced math inlining requires the declared math namespace',()=>{
  const tree={name:'query',attributes:{id:'a','xmlns:math':math.MATH_NAMESPACE},children:[node('metric',{type:'custom'},[node('latex',{ref:'math:Distance',version:'1.0.0'})])]};
  const definition={iri:math.MATH_NAMESPACE+'Distance/1.0.0',name:'Distance',version:'1.0.0',kind:'distance',latex:'v_1-v_2',parameters:[{name:'v_1',order:1,comment:'Prototype'},{name:'v_2',order:2,comment:'Candidate'}]};
  const inline=math.inlineResolvedMathDefinitions(tree,new Map([[definition.iri,definition]]));
  assert.equal(inline.children[0].children[0].text,'v_1-v_2');
  assert.equal(inline.children[0].children[0].attributes.ref,undefined);
  assert.throws(()=>math.inlineResolvedMathDefinitions({...tree,attributes:{id:'a'}},new Map([[definition.iri,definition]])),/declared math namespace/);
});

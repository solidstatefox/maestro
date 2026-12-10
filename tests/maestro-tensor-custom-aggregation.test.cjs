'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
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
const identities={isValidFctNodeId:id=>typeof id==='string'&&/^[a-z][0-9a-z]*$/.test(id)};
const spec=load('src/lib/tensor/axis-specification.ts',{
 '../fct-node-identity':identities,
 './catalog':{MUI:'gttp://ggg.maestro.ecosys/ns/ui#',validateParameters:(_d,m)=>m,validateValue:()=>{}}
});
const definition=(iri,kind)=>({iri,kind,version:'1.0.0',parameters:[],accepts:[]});
const registry={
 get(iri){const d=definition(iri,iri.endsWith('WeightedRadialRMS')?'AggregationFunction':'SpecificationFunction');if(iri.endsWith('WeightedRadialRMS')||iri.endsWith('ExponentialSpecification'))return d;throw Error('Unknown');},
 isEligible:()=>true
};
test('custom aggregation retains exact LaTeX and portable slots bound to query node IDs',()=>{
 const axis={name:'axis',attributes:{},children:[
  {name:'aggregation',attributes:{type:'custom'},children:[
   {name:'latex',attributes:{},text:'\\frac{x_1+x_2}{2}',children:[]},
   {name:'argument',attributes:{name:'x_1',node:'a1'},children:[]},
   {name:'argument',attributes:{name:'x_2',node:'b2'},children:[]}
  ]}
 ]};
 const parsed=spec.polygonSpecification(registry,axis);
 assert.equal(parsed.customAggregation.latex,'\\frac{x_1+x_2}{2}');
 assert.deepEqual(parsed.customAggregation.arguments,[{name:'x_1',nodeId:'a1'},{name:'x_2',nodeId:'b2'}]);
 assert.equal(parsed.aggregation.iri,'gttp://ggg.maestro.ecosys/ns/ui#WeightedRadialRMS');
});
test('custom aggregation rejects duplicate slots and malformed node identities',()=>{
 const make=children=>({name:'axis',attributes:{},children:[{name:'aggregation',attributes:{type:'custom'},children:[{name:'latex',attributes:{},text:'x_1',children:[]},...children]}]});
 assert.throws(()=>spec.polygonSpecification(registry,make([
  {name:'argument',attributes:{name:'x_1',node:'a1'},children:[]},
  {name:'argument',attributes:{name:'x_1',node:'b2'},children:[]}
 ])),/invalid or duplicate/);
 assert.throws(()=>spec.polygonSpecification(registry,make([
  {name:'argument',attributes:{name:'x_1',node:'not-an-id'},children:[]}
 ])),/invalid or duplicate/);
});
test('custom aggregation requires one nonempty expression and rejects unknown child nodes',()=>{
 assert.throws(()=>spec.polygonSpecification(registry,{name:'axis',attributes:{},children:[{name:'aggregation',attributes:{type:'custom'},children:[]}]}),/exactly one/);
 assert.throws(()=>spec.polygonSpecification(registry,{name:'axis',attributes:{},children:[{name:'aggregation',attributes:{type:'custom'},children:[{name:'latex',attributes:{},text:' ',children:[]}]}]}),/invalid custom aggregation/);
});

test('custom aggregation accepts a versioned math reference without inline text',()=>{
 const parsed=spec.polygonSpecification(registry,{name:'axis',attributes:{},children:[{name:'aggregation',attributes:{type:'custom'},children:[
  {name:'latex',attributes:{ref:'math:Mean',version:'1.0.0'},text:'',children:[]},
  {name:'argument',attributes:{name:'x_1',node:'a1',comment:'first'},children:[]}
 ]}]});
 assert.equal(parsed.customAggregation.reference,'math:Mean');
 assert.equal(parsed.customAggregation.version,'1.0.0');
 assert.equal(parsed.customAggregation.latex,'');
});
test('custom aggregation rejects inline text alongside a math reference',()=>{
 assert.throws(()=>spec.polygonSpecification(registry,{name:'axis',attributes:{},children:[{name:'aggregation',attributes:{type:'custom'},children:[
  {name:'latex',attributes:{ref:'math:Mean',version:'1.0.0'},text:'x_1',children:[]},
  {name:'argument',attributes:{name:'x_1',node:'a1'},children:[]}
 ]}]}),/referenced LaTeX node cannot also contain inline text/);
});

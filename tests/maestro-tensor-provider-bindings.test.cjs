'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
function load(relative,imports={}){const source=fs.readFileSync(path.join(root,relative),'utf8');const output=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;const mod={exports:{}};new Function('require','module','exports',output)(name=>{if(Object.hasOwn(imports,name))return imports[name];throw Error('Unmocked '+name);},mod,mod.exports);return mod.exports;}
test('provider resolves canonical FCT node IDs as binding identities before the worker boundary',()=>{
 const ids=['r','mo','n3','np','nq'];
 const rows=ids.map((id,index)=>({bindings:{[id]:{type:'literal',value:String((index+1)/10)}}}));
 rows.push({bindings:{r:{type:'literal',value:'not numeric'}}});
 const helper=load('src/lib/tensor/provider-aggregation-bindings.ts',{'../maestro-kinds':{snapshotMaestroKinds:()=>({})},'./evidence':{decodeTensorEvidence:()=>({rows})},'./registry':{MUI:'urn:mui#'},'./operand':{resolveTensorOperand(term){if(!/^(?:0|[1-9]\\d*)(?:\\.\\d+)?$/.test(term.value))throw Error('not numeric');return {value:Number(term.value)};}}});
 const plan={authoring:{},projection:{columns:ids.map(branchId=>({branchId}))}};
 const response={status:200,partial:false,scope:'scope',bytes:new TextEncoder().encode('{}').buffer};
 const result=helper.resolveProviderAggregationBindings(plan,response,{revision:1,definitions:[]});
 assert.deepEqual(result,ids.map((nodeId,index)=>({row:index,nodeId,value:(index+1)/10})));
 assert.equal(result.every(item=>Number.isFinite(item.value)),true);
 const protocol=fs.readFileSync(path.join(root,'src/lib/tensor/worker-protocol.ts'),'utf8');
 const worker=fs.readFileSync(path.join(root,'src/lib/tensor/resemblance.worker.ts'),'utf8');
 assert.match(protocol,/resolvedAggregationBindings:readonly \{row:number;nodeId:string;value:number\}\[\]/);
 assert.match(worker,/resolvedAggregationBindings:input\.resolvedAggregationBindings/);
 assert.match(worker,/executeTensorPlan\([\s\S]*?resolvedAggregationBindings:input\.resolvedAggregationBindings/);
});

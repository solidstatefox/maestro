'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
test('custom Added Arguments cross the worker boundary as raw RDF candidate evidence',()=>{
 const provider=fs.readFileSync(path.join(root,'src/canvas/tab/view/resemblance-provider.tsx'),'utf8');
 const protocol=fs.readFileSync(path.join(root,'src/lib/tensor/worker-protocol.ts'),'utf8');
 const worker=fs.readFileSync(path.join(root,'src/lib/tensor/resemblance.worker.ts'),'utf8');
 const executor=fs.readFileSync(path.join(root,'src/lib/tensor/executor.ts'),'utf8');
 assert.doesNotMatch(provider,/resolveProviderAggregationBindings|tensorMathBindings/);
 assert.doesNotMatch(protocol,/resolvedAggregationBindings/);
 assert.match(worker,/decodeTensorEvidence/);
 assert.match(worker,/executeTensorPlan\(\{plan:input\.plan,evidence:evidence!/);
 assert.match(executor,/rows\[rowIndex\]\?\.bindings\[argument\.nodeId\]/);
 assert.match(executor,/custom aggregation raw argument/);
});

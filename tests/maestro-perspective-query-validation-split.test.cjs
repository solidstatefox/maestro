const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const read=path=>fs.readFileSync(path,'utf8');
test('Perspective discovery waits for restored Query/History identity, not Query conformance',()=>{
 const w=read('src/canvas/utils/workspace-controller.tsx'),r=read('src/canvas/tab/view/ribbon.tsx');
 const prerequisites=w.slice(w.indexOf('const perspectivePrerequisiteError'),w.indexOf('const discoverySettled'));
 assert.match(prerequisites,/currentHistoryQueryId/);assert.doesNotMatch(prerequisites,/queryContext\.(ready|error|phase)/);
 assert.match(w,/discoverCurrentHistoryQueryProviders\(currentHistoryQueryId,queryXml,signal,operationClockId,policyApprovalRevision\)/);
 assert.match(w,/discoverViews\(classes,signal,contextual\.queryProviders/);
 assert.doesNotMatch(r,/if \(viewDiscoveryLoading\) return;[\s\S]{0,200}personalDiscovery\.discover/);
 assert.match(r,/discoverCurrentHistoryQueryProviders\(historyUri,queryXml,signal,undefined,policyApprovalRevision\)/);
});
test('full Query conformance validation remains separate from provider discovery',()=>{
 const s=read('src/lib/client-query-shacl.ts'),c=read('src/lib/app-lifecycle/query-context.ts');
 assert.match(s,/export async function prepareHistoryQueryRdf/);assert.match(s,/export async function discoverCurrentHistoryQueryProviders/);
 assert.match(s,/export async function validateCurrentHistoryQuery/);
 assert.match(c,/validateCurrentHistoryQuery\(input\.historyId,input\.queryXml,owned,input\.operationClockId,input\.approvalRevision\)/);
 assert.match(s,/if\(!report\.conforms\) return \{historyId,queryRoot:root,report,queryProviders:\[\]\}/);
});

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
 assert.match(s,/async function prepareHistoryQueryRdf/);assert.match(s,/export async function discoverCurrentHistoryQueryProviders/);
 assert.match(s,/export async function validateCurrentHistoryQuery/);
 assert.match(c,/validateCurrentHistoryQuery\(input\.historyId,input\.queryXml,owned,input\.operationClockId,input\.approvalRevision\)/);
 assert.match(s,/if\(!report\.conforms\) return \{historyId,queryRoot:root,report,queryProviders:\[\]\}/);
});

test('View Perspective does not activate conformance validation; Graph Server metadata commits to IndexedDB before remote persistence',()=>{
 const work=read('src/canvas/utils/workspace-controller.tsx');
 const pane=read('src/canvas/center/pane.tsx');
 const metadata=read('src/lib/server-metadata.ts');
 assert.match(work,/const queryContextActive = workspaceTab === "analyze" \\|\\| \\(workspaceTab === "view" && centralTab === "view-query"\\)/);
 assert.match(pane,/workspace\\.workspaceTab === "analyze" \\|\\|\\s*\\(workspace\\.workspaceTab === "view" && workspace\\.centralTab === "view-query"\\)/);
 const start=metadata.indexOf('export async function storeGraphServerMetadata');
 const end=metadata.indexOf('/** Load endpoint metadata',start);
 assert.notEqual(start,-1); assert.notEqual(end,-1);
 const store=metadata.slice(start,end);
 assert.ok(store.indexOf('maestroStorageSetPersistent') < store.indexOf('persistGraphServerMetadata'),
  'IndexedDB must commit before remote Personal Graph persistence');
});

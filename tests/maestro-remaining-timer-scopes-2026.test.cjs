const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
test('Graphs, Role values, and Configure Kinds use dispatch-driven clocks',()=>{
 const filter=read('src/canvas/left/filter-pane.tsx'), configure=read('src/canvas/left/configure-pane.tsx'), clock=read('src/lib/maestro-query-execution-clock.ts'), kinds=read('src/lib/app-lifecycle/kind-discovery.ts');
 assert.match(filter,/<ElapsedStatus label="Updating…" category="roles" clockScope="personal"/);
 assert.match(filter,/<ElapsedStatus label="Updating…" category="graphs" clockScope="graphs"/);
 assert.doesNotMatch(filter,/<ElapsedStatus label="Loading graphs" category="graphs" clockScope="graphs"/);
 assert.match(configure,/createMaestroKindDiscoveryController/);
 assert.match(configure,/operationClock=\{direction === "property" \? propertyKindController\.getClock\(\) : roleKindController\.getClock\(\)\}/);
 assert.match(configure,/controller\.execute\(key, async signal/);
 assert.match(kinds,/createMaestroOperationClock/);
 assert.match(kinds,/context\.clock\.reset\(\)/);
 assert.match(clock,/export function createMaestroOperationClock/);
});
test('pagination-triggered Results batch reload starts a fresh Results execution clock',()=>{
 const workspace=read('src/canvas/utils/workspace-controller.tsx');
 assert.match(workspace,/import \{ resetMaestroQueryExecutionScope \} from "@\/lib\/maestro-query-execution-clock"/);
 const pagination=workspace.slice(workspace.indexOf('const changeResultsPage'),workspace.indexOf('useEffect(() => {\n    if (centralTab !== "results")'));
 assert.match(pagination,/setResultsRequestCursor\([\s\S]*?resetMaestroQueryExecutionScope\("results"\)[\s\S]*?retryMaestroComponent\("results"\)/);
 assert.doesNotMatch(pagination,/resetMaestroQueryExecutionScope\("results"\)[\s\S]*?setResultsUiPage\(nextPage\)/);
});

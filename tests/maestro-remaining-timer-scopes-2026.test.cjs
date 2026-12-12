const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
test('Facet configuration, Categories tree, role values and graph lists use operation-owned clocks',()=>{
 const filter=read('src/canvas/left/filter-pane.tsx'), configure=read('src/canvas/left/configure-pane.tsx'), clock=read('src/lib/maestro-query-execution-clock.ts'), kinds=read('src/lib/app-lifecycle/kind-discovery.ts'), lanes=read('src/lib/app-lifecycle/facet-requests.ts'), personal=read('src/canvas/left/filter.tsx');
 assert.match(filter,/operationClock=\{workspace\.facetRequests\.getClock\("graphs"\) \?\? undefined\}/);
 assert.match(filter,/operationClock=\{roleWidgetStatuses\[roleNode\.id\]\?\.operationClock/);
 assert.match(filter,/operationClock=\{workspace\.categoryTreeClock/);
 assert.match(configure,/operationClock=\{workspace\.facetRequests\.getClock\(clockScope\)/);
 assert.match(configure,/operationClock=\{direction === "property" \? propertyKindController\.getClock\(\) : roleKindController\.getClock\(\)\}/);
 assert.match(kinds,/createMaestroOperationClock/);
 assert.match(lanes,/getClock\(lane: FacetLane\)/);
 assert.match(personal,/"X-Maestro-Operation-Clock": operation\.id/);
 assert.match(clock,/getPhase\(\)/);
 assert.doesNotMatch(clock,/MaestroQueryClockScope|beginMaestroQueryExecution|resetMaestroQueryExecutionScope/);
});
test('Pagination-triggered Results reload owns a fresh operation clock',()=>{
 const workspace=read('src/canvas/utils/workspace-controller.tsx'),page=read('src/canvas/tab/browse/page.tsx'),status=read('src/canvas/tab/browse/results-view.tsx');
 assert.match(workspace,/let operationClock: MaestroOperationClock \| null = null/);
 assert.match(workspace,/"X-Maestro-Operation-Clock": operationClock\.id/);
 assert.match(workspace,/resultsOperationClock,/);
 assert.match(page,/operationClock=\{workspace\.resultsOperationClock/);
 assert.match(status,/operationClock=\{operationClock\}/);
 assert.doesNotMatch(workspace,/resetMaestroQueryExecutionScope|resetMaestroQueryExecutionClocks/);
});

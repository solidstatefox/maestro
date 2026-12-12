import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createMaestroOperationClock, getMaestroOperationClock } from "../src/lib/maestro-query-execution-clock";
import { createMaestroFacetRequestController } from "../src/lib/app-lifecycle/facet-requests";

test("operation clock is independently addressable and accumulates server execution time", () => {
  const clock = createMaestroOperationClock();
  assert.equal(getMaestroOperationClock(clock.id), clock);
  assert.equal(clock.getElapsedMs(), 0);
  assert.equal(clock.getPhase(), "Queued");
  clock.start();
  assert.equal(clock.getPhase(), "Executing");
  assert.equal(clock.isRunning(), true);
  clock.complete(125);
  assert.equal(clock.isRunning(), false);
  assert.equal(clock.getPhase(), "Completed");
  assert.equal(clock.getElapsedMs(), 125);
});

test("operation clock aggregates concurrent request waves without stopping at the first completion", () => {
  const clock = createMaestroOperationClock();
  clock.start();
  clock.start();
  clock.complete(40);
  assert.equal(clock.isRunning(), true);
  clock.complete(65);
  assert.equal(clock.isRunning(), false);
  assert.equal(clock.getElapsedMs(), 65);
  clock.start();
  clock.complete(25);
  assert.equal(clock.getElapsedMs(), 90);
});

test("operation clock pause, resume, stop, and reset have explicit lifecycle semantics", () => {
  const clock = createMaestroOperationClock();
  clock.start();
  clock.pause();
  assert.equal(clock.isRunning(), false);
  const pausedElapsed = clock.getElapsedMs();
  clock.resume();
  assert.equal(clock.isRunning(), true);
  clock.stop();
  assert.equal(clock.isRunning(), false);
  assert.ok(clock.getElapsedMs() >= pausedElapsed);
  clock.reset();
  assert.equal(clock.getElapsedMs(), 0);
  assert.equal(clock.isRunning(), false);
});

test("disposed operation clocks release their registry entry and listeners", () => {
  const clock = createMaestroOperationClock();
  const id = clock.id;
  let notifications = 0;
  clock.subscribe(() => { notifications++; });
  assert.equal(getMaestroOperationClock(id), clock);
  clock.start();
  clock.dispose();
  assert.equal(getMaestroOperationClock(id), null);
  assert.equal(clock.isRunning(), false);
  const before = notifications;
  clock.start();
  assert.equal(clock.isRunning(), false);
  assert.equal(notifications, before);
});

test("FCT facet lanes replace and dispose operation-owned clocks on a new scope", () => {
  const facets = createMaestroFacetRequestController();
  facets.startActor();
  const firstController = facets.start("properties", "scope-one");
  const first = facets.getClock("properties");
  assert.ok(first);
  assert.equal(getMaestroOperationClock(first.id), first);
  first.start();
  first.complete(25);
  const secondController = facets.start("properties", "scope-two");
  const second = facets.getClock("properties");
  assert.ok(second);
  assert.notEqual(second.id, first.id);
  assert.equal(firstController.signal.aborted, true);
  assert.equal(getMaestroOperationClock(first.id), null);
  assert.equal(getMaestroOperationClock(second.id), second);
  facets.settle("properties", "scope-two");
  facets.stopActor();
  assert.equal(secondController.signal.aborted, false);
  assert.equal(getMaestroOperationClock(second.id), null);
});

test("Categories hierarchy and Personal role widgets use operation-owned clocks", () => {
  const workspace = fs.readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");
  const filter = fs.readFileSync("src/canvas/left/filter.tsx", "utf8");
  const filterPane = fs.readFileSync("src/canvas/left/filter-pane.tsx", "utf8");
  assert.match(workspace, /const operationClock = createMaestroOperationClock\(\);[\s\S]*?FacetLoader:classes-hierarchy[\s\S]*?X-Maestro-Operation-Clock/);
  assert.match(workspace, /categoryTreeClock,/);
  assert.match(filter, /const operation = createMaestroOperationClock\(\)/);
  assert.match(filter, /X-Maestro-Operation-Clock": operation\.id/);
  assert.doesNotMatch(filter, /X-Maestro-Clock-Component/);
  assert.match(filterPane, /operationClock=\{workspace\.categoryTreeClock \?\? undefined\}/);
  assert.match(filterPane, /operationClock=\{roleWidgetStatuses\[roleNode\.id\]\?\.operationClock \?\? undefined\}/);
});

test("Results, alphabet and group-values requests use separate operation clocks", () => {
  const workspace = fs.readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");
  const results = fs.readFileSync("src/canvas/tab/browse/results-view.tsx", "utf8");
  const page = fs.readFileSync("src/canvas/tab/browse/page.tsx", "utf8");
  const center = fs.readFileSync("src/canvas/center/pane.tsx", "utf8");
  assert.match(workspace, /useState<MaestroOperationClock \| null>\(null\)/);
  assert.match(workspace, /setResultsOperationClock\(operationClock\)/);
  assert.match(workspace, /resultsOperationClock,/);
  assert.match(workspace, /alphabet-counts[\s\S]*?X-Maestro-Operation-Clock/);
  assert.match(workspace, /group-values-aggregate-sparql[\s\S]*?X-Maestro-Operation-Clock/);
  assert.match(workspace, /group-values-fct[\s\S]*?X-Maestro-Operation-Clock/);
  assert.match(results, /operationClock=\{operationClock\}/);
  assert.match(page, /workspace\.resultsOperationClock/);
  assert.match(page, /workspace\.groupValuesOperationClock/);
  assert.match(center, /workspace\.alphabetOperationClock/);
});

test("Group member requests have independent clocks and render the active request timer", () => {
  const workspace = fs.readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");
  const filter = fs.readFileSync("src/canvas/left/filter.tsx", "utf8");
  const page = fs.readFileSync("src/canvas/tab/browse/page.tsx", "utf8");
  assert.match(workspace, /groupMemberRequestClocks = useRef\(new Map<string, MaestroOperationClock>\(\)\)/);
  assert.match(workspace, /const operationClock = createMaestroOperationClock\(\);[\s\S]*?groupMemberRequestClocks\.current\.set\(key, operationClock\)/);
  assert.match(workspace, /group-members-fct[\s\S]*?X-Maestro-Operation-Clock/);
  assert.match(workspace, /operationClock\.dispose\(\)/);
  assert.match(filter, /operationClock\?: MaestroOperationClock/);
  assert.match(page, /operationClock=\{members\.operationClock\}/);
});

test("Personal Status and live Status reads use operation-owned clocks", () => {
  const statusController = fs.readFileSync("src/canvas/controllers/personal-record-status.ts", "utf8");
  const statusReads = fs.readFileSync("src/lib/client-status-reads.ts", "utf8");
  const statusWrites = fs.readFileSync("src/lib/client-status-writes.ts", "utf8");
  const statusWidget = fs.readFileSync("src/canvas/left/status-widget.tsx", "utf8");
  const fct = fs.readFileSync("src/lib/fct-client.ts", "utf8");
  assert.match(statusController, /const operation = createMaestroOperationClock\(\)/);
  assert.match(statusController, /recordClientLocatedPage\([^\n]*operation\.id/);
  assert.match(statusController, /readClientRecordPage\([^\n]*operation\.id/);
  assert.match(statusController, /readClientStatusFacetCounts\(hash, controller\.signal, operation\.id\)/);
  assert.match(statusReads, /operationClockId\?: string/);
  assert.match(statusWrites, /operationClockId\?: string/);
  assert.match(statusWidget, /fctStatusFacet\(queryXml, controller\.signal, operation\.id\)/);
  assert.match(statusWidget, /operationClock=\{statuses\.operationClock\}/);
  assert.doesNotMatch(statusWidget, /clockScope="statuses"/);
  assert.match(fct, /X-Maestro-Operation-Clock":operationClockId/);
});

test("Query context SHACL validation owns and propagates its operation clock", () => {
  const context = fs.readFileSync("src/lib/app-lifecycle/query-context.ts", "utf8");
  const shacl = fs.readFileSync("src/lib/client-query-shacl.ts", "utf8");
  const workspace = fs.readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");
  const center = fs.readFileSync("src/canvas/center/pane.tsx", "utf8");
  assert.match(context, /operationClock=createMaestroOperationClock\(\)/);
  assert.match(context, /operationClockId:event\.operationClockId/);
  assert.match(context, /getClock:\(\)=>operationClock/);
  assert.match(shacl, /operationClockId\?: string/);
  assert.match(shacl, /QueryContextValidation:History[\s\S]*?operationClockId/);
  assert.match(workspace, /queryContextClock: queryContextController\.getClock\(\)/);
  assert.match(center, /operationClock=\{workspace\.queryContextClock\}/);
  assert.doesNotMatch(center, /clockScope="component:query-context"/);
});

test("Personal facet request owns and disposes its own clock", () => {
  const facets = createMaestroFacetRequestController();
  facets.startActor();
  const identity = "personal-facet-test";
  const request = facets.startPersonal(identity, "query-one");
  const stored = facets.getSnapshot().context.personal.get(identity);
  assert.ok(request.clock);
  assert.ok(stored);
  assert.equal(stored.clock, request.clock);
  assert.equal(getMaestroOperationClock(request.clock.id), request.clock);
  request.settle("ready");
  assert.equal(getMaestroOperationClock(request.clock.id), request.clock);
  request.cancel();
  assert.equal(getMaestroOperationClock(request.clock.id), null);
  facets.stopActor();
});

test("Perspective discovery and render each own a separate operation clock", () => {
  const discovery = fs.readFileSync("src/lib/app-lifecycle/view-discovery.ts", "utf8");
  const reads = fs.readFileSync("src/lib/personal-sparql-reads.ts", "utf8");
  const catalog = fs.readFileSync("src/lib/app-lifecycle/provider-catalog.ts", "utf8");
  const workspace = fs.readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");
  const ribbon = fs.readFileSync("src/canvas/tab/view/ribbon.tsx", "utf8");
  const view = fs.readFileSync("src/canvas/tab/view/view-components.tsx", "utf8");
  assert.match(discovery, /clock: MaestroOperationClock \| null/);
  assert.match(discovery, /input\.execute\(owned, input\.operationClockId\)/);
  assert.match(reads, /operationClockId\?:string/);
  assert.match(catalog, /clock:createMaestroOperationClock\(\)/);
  assert.match(catalog, /input\.execute\(signal,input\.operationClockId\)/);
  assert.match(workspace, /viewDiscoveryClock: viewDiscoveryController\.getClock\(\)/);
  assert.match(workspace, /viewRenderClock: viewRenderController\.getClock\(\)/);
  assert.match(ribbon, /operationClock=\{viewDiscoveryClock\}/);
  assert.match(view, /operationClock=\{viewRenderClock\}/);
});

test("Analyze table rendering and Record service invocations own clocks", () => {
  const workspace = fs.readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");
  const analyze = fs.readFileSync("src/canvas/tab/analyze/page.tsx", "utf8");
  const services = fs.readFileSync("src/lib/client-record-service-invocation.ts", "utf8");
  const recordPane = fs.readFileSync("src/canvas/right/pane.tsx", "utf8");
  assert.match(workspace, /const operationClock = createMaestroOperationClock\(\);[\s\S]*?operationClock\.start\(\);[\s\S]*?analysisOperationClock/);
  assert.match(workspace, /invokeClientRecordService\([\s\S]*?controller\.signal,operationClock\.id/);
  assert.match(services, /operationClockId\?:string/);
  assert.match(analyze, /operationClock=\{workspace\.analysisOperationClock\}/);
  assert.match(recordPane, /operationClock=\{result\.operationClock\}/);
});

test("Appbar endpoint, Bookmark and avatar loading indicators have operation clocks", () => {
  const workspace = fs.readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");
  const appbar = fs.readFileSync("src/canvas/top/appbar-pane.tsx", "utf8");
  const bookmark = fs.readFileSync("src/lib/app-lifecycle/bookmark-metadata.ts", "utf8");
  assert.match(workspace, /endpointCheckClock: endpointCheckClock \?\? undefined/);
  assert.match(workspace, /operationClock\?\.start\(\)/);
  assert.match(workspace, /X-Maestro-Operation-Clock/);
  assert.match(appbar, /operationClock=\{workspace\.endpointCheckClock\}/);
  assert.match(appbar, /operationClock=\{metadataSnapshot\.context\.clock \?\? undefined\}/);
  assert.match(appbar, /operationClock=\{avatarOperationClock \?\? undefined\}/);
  assert.match(appbar, /bookmarkSaveClock \?\? undefined/);
  assert.match(bookmark, /clock\?\.start\(\)/);
  assert.match(bookmark, /clock\?\.complete\(\)/);
  assert.match(bookmark, /getClock:\(\)=>snapshot\.context\.clock/);
});

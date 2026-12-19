import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = path => fs.readFileSync(path, 'utf8');

test('hydrated Browse panes retain their own Result, facet and Record lifecycles', () => {
  const boundaries=read('src/lib/app-lifecycle/skeleton-boundaries.ts');
  const pane=read('src/canvas/tab/browse/results-view.tsx');
  const controller=read('src/canvas/utils/workspace-controller.tsx');
  assert.match(boundaries,/const facets: LoadingBoundary = shell === "loading" \? "loading" : "ready"/);
  assert.match(boundaries,/const results: LoadingBoundary = shell === "loading" \? "loading" : "ready"/);
  assert.match(boundaries,/const record: LoadingBoundary = shell === "loading" \? "loading" : "ready"/);
  assert.match(pane,/<ElapsedStatus label="Locating"/);
  assert.match(pane,/!results\.length && !searchError && endpointReady && isLoading/);
  assert.match(controller,/const endpointReadyForQuery = Boolean\(queryGraphServer\)/);
  assert.doesNotMatch(controller,/graphReady: graphHealthReady/);
});

test('transport evidence enters isolated XState health actor with stale-probe guard', () => {
  const actor=read('src/lib/app-lifecycle/graph-server-health-actor.ts');
  const client=read('src/lib/client-query-cache.ts');
  const host=read('src/canvas/utils/workspace-controller.tsx');
  assert.match(actor,/setup\(\{ types:/);
  assert.match(actor,/TRANSPORT_FAILED:/);
  assert.match(actor,/PROBE_REPORTED:/);
  assert.match(actor,/lastTransportFailure\[status\.id\].*lastHttpAt\[status\.id\].*event\.startedAt/);
  assert.match(client,/MAESTRO_GRAPH_SERVER_TRANSPORT_FAILURE/);
  assert.match(client,/UND_ERR_CONNECT_TIMEOUT/);
  assert.match(host,/graphHealthVerificationRef/);
  assert.match(host,/now - previous\.at < 15_000/);
  assert.match(host,/reportGraphHealthProbe\(status, probeStartedAt\)/);
});

test('login provisions owned RDF Sinks and verifies source-file ingestion before digest commit', () => {
  const assets=read('src/lib/client-graph-seed.ts');
  const sinks=read('src/lib/ods-briefcase-client.ts');
  const route=read('src/app/proxy/api/service/route.ts');
  const authentication=read('src/canvas/controllers/authentication.ts');
  assert.match(authentication,/await provisionGraphSeedSinks\(session,attempt.signal\)/);
  assert.ok(authentication.indexOf('await provisionGraphSeedSinks(session,attempt.signal)')<authentication.indexOf('refreshAuthBootstrap(session,attempt.signal,{apply:false})'));
  for(const operation of ['briefcase.collection.create','briefcase.property.set','briefcase.property.get','briefcase.list','briefcase.resource.delete','briefcase.resource.store']) assert.ok(sinks.includes(operation),operation);
  for(const property of ['WEBDAV_RDF_GRAPH_PROPERTY','WEBDAV_RDF_SPONGER_PROPERTY','WEBDAV_RDF_SPONGER_OFF']) assert.ok(sinks.includes(property),property);
  assert.ok(sinks.includes('for(const path of await listRdfSinkResources(session,folder,signal))'));
  assert.ok(sinks.includes('path:folder+"/"+file.name,content,type:file.type'));
  assert.ok(sinks.indexOf('RdfSink:VerifyEmpty')<sinks.indexOf('await callOdsBriefcaseOperation(session,"briefcase.resource.store"'));
  assert.ok(sinks.indexOf('RdfSink:VerifyIngestion')<sinks.indexOf('property:"maestro:sha256",value:digest'));
  assert.ok(sinks.includes('RdfSink:VerifyExistingIngestion'));
  assert.doesNotMatch(sinks,/toBase64|INSERT DATA|DELETE DATA|CLEAR GRAPH/);
  assert.ok(route.includes('form.set("content", content)'));
  assert.doesNotMatch(route,/Invalid base64 Briefcase|Buffer\.from\(encoded|new Blob\(/);
  assert.ok(assets.includes('initializeBrowserGraphAssets'));
  assert.ok(assets.includes('readBrowserSeedTriples'));
  assert.doesNotMatch(assets,/updatePersonal\(|INSERT DATA|DELETE DATA|seedPersonalGraphs|preparePersonalSeed/);
});

test('History and Status avoid unchanged writes and use operation-owned clocks', () => {
  const controller=read('src/canvas/utils/workspace-controller.tsx');
  const status=read('src/canvas/controllers/personal-record-status.ts');
  const mutation=read('src/lib/client-status-writes.ts');
  assert.match(controller,/persistedHistoryStateRef/);
  assert.match(controller,/pendingHistoryStateRef/);
  assert.match(status,/locatedPageWritesRef/);
  assert.match(mutation,/writePersonalObservationOperation/);
  const proxy=read('src/app/proxy/api/sparql/route.ts');
  assert.match(proxy,/DELETE \{ GRAPH/);
  assert.match(proxy,/INSERT \{ GRAPH/);
  assert.match(status,/createMaestroOperationClock\(\)/);
  assert.match(mutation,/operationClockId/);
  assert.ok(status.includes("operationClock: operationClock ?? undefined"));
  assert.doesNotMatch(controller,/resetMaestroQueryExecutionClocks|resetMaestroQueryExecutionScope/);
});

test('Bookmark card uses real Play button and joined shadcn right controls', () => {
  const rdf=read('graph/shacl-policies/maestro-personal-perspectives.ttl');
  const view=read('src/canvas/tab/view/personal-perspectives.tsx');
  assert.match(rdf,/group flex items-start gap-2/);
  assert.match(rdf,/data-perspective-bookmark-actions-slot="true"/);
  assert.match(view,/<ButtonGroup aria-label="Bookmark actions"/);
  assert.match(view,/<Button type="button" variant="ghost" size="icon-sm"/);
  assert.match(view,/<Play className="size-4"/);
  // The card stages the exact bookmark for confirmation; clicking Trash must not delete it.
  assert.match(view,/aria-label="Delete bookmark"\s+onClick=\{event => \{ event\.stopPropagation\(\); requestRemoval\(\[slot\.id\]\); \}\}/);
  assert.doesNotMatch(view,/\bremove\(\[slot\.id\]\)/);
  assert.match(view,/const requestRemoval=\(ids:string\[\]\)=>\{if\(active&&scopeIsReady&&ids\.length\)setPendingRemoval\(\{ids:\[\.\.\.ids\],signature:pageSignature\}\);\};/);
  assert.match(view,/<ConfirmAction open=\{Boolean\(active&&scopeIsReady&&pendingRemoval\?\.signature===pageSignature\)\} onClose=\{\(\)=>setPendingRemoval\(null\)\} onConfirm=\{\(\)=>\{if\(pendingRemoval\?\.signature===pageSignature\)void remove\(pendingRemoval\.ids\);\}\}/);
  assert.match(view,/const remove = useCallback\(async \(ids: string\[\]\) => \{\s*if \(!active \|\| !scopeIsReady \|\| !ids\.length \|\| !ids\.every/);
  assert.match(view,/await deletePerspectiveEntries\(kind,ids,signal\)/);
  const confirm=read('src/components/ui/confirm-action.tsx');
  assert.match(confirm,/<AlertDialogCancel>Cancel<\/AlertDialogCancel>/);
  assert.match(confirm,/<AlertDialogAction variant="destructive" onClick=\{\(\)=>\{if\(!open\)return;onClose\(\);onConfirm\(\);\}\}/);
});

test('Browse Matches shares the Default Record cell/row styles and keeps bold match markup', () => {
  const record=read('src/canvas/right/pane.tsx');
  const matches=read('src/canvas/tab/browse/results-view.tsx');
  const styles=read('src/canvas/right/default-record-row-style.ts');
  assert.match(record,/className=\{DEFAULT_RECORD_PROPERTY_CELL\}/);
  assert.match(matches,/className=\{DEFAULT_RECORD_PROPERTY_CELL\}/);
  assert.match(matches,/className=\{DEFAULT_RECORD_VALUE_CELL\}/);
  assert.match(matches,/onNavigateMatchProperty\(match\.predicate!\)/);
  assert.match(matches,/recordMatchBoldMarkup\(match\.excerpt\)/);
  assert.match(styles,/DEFAULT_RECORD_VALUE_BUTTON/);
});

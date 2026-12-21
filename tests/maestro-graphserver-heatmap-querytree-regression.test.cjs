const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = p => fs.readFileSync(path.join(root,p),'utf8');

test('Graph status observations are private graph RDF and proxy-owned', () => {
  const store = source('src/lib/client-graph-server-status-history.ts');
  const constants = source('src/lib/graph-context.ts');
  assert.match(constants, /resolveGraph\(GRAPH\.SERVER_STATUS, base\)/);
  assert.match(store, /writePersonalObservationOperation/);
  assert.doesNotMatch(store, /updatePersonal/);
  const proxy=source('src/app/proxy/api/sparql/route.ts');
  assert.match(proxy, /recordGraphServerStatusBatch/);
  assert.match(proxy, /GRAPH.SERVER_STATUS/);
  assert.match(store, /selectPersonal\(`SELECT \?endpoint \?at \?state \?code/);
  assert.match(store, /GRAPH_SERVER_STATUS_ENDPOINT/);
  assert.doesNotMatch(store, /\/(?:proxy|api)\/api\/(?:status|graph-server-history)/);
});
test('Status history reports unsampled dates as no data and keeps per-account scope', () => {
  const store = source('src/lib/client-graph-server-status-history.ts');
  assert.match(store, /graphServerStatusGraph\(ctx\.base\)/);
  assert.match(store, /const prior = days\.get\(date\)/);
  assert.match(store, /throw new Error\("Graph-server status history exceeds/);
});
test('History and Bookmarks use the three requested shadcn heatmaps and real counts', () => {
  const heatmap = source('src/canvas/tab/view/perspective-calendar-heatmap.tsx');
  for(const id of ['CalendarHeatmap','WeekdayHeatmap','DateHeatmap']) assert.match(heatmap, new RegExp(`<${id} `));
  assert.match(heatmap, /rows\.map\(row => dateAndHour\(row\.created\)\)/);
  assert.match(heatmap, /const queryDate = useMemo\(\(\) => dateFromFctRange\(queryXml\), \[queryXml\]\)/);
  assert.match(heatmap, /useState\(queryDate \?\? latest\)/);
  assert.match(heatmap, /onCellClick=\{\(\) => filterDay\(cell\.date\)\}/);
});
test('Graph Server card selection is separate from execution-server selection', () => {
  const page = source('src/canvas/tab/view/page.tsx');
  const manager = source('src/canvas/tab/view/graph-server-manager.tsx');
  assert.match(page,/const toggleGraphCard/);
  const view = source('src/canvas/tab/view/view-components.tsx');
  assert.doesNotMatch(manager,/<article|<GraphServerStatusHistory/);
  assert.match(view,/onSelectGraphCard\?\.\(uri\)/);
  assert.match(view,/onSelectEndpoint\(/);
  assert.match(view,/selectedGraphCardUri === row.uri/);
  assert.match(view,/createPortal\(<GraphServerStatusHistory endpoint=\{row.endpoint\}/);
});
test('Query Tree uses one native button group and editor labels preserve FCT operators', () => {
  const workspace = source('src/canvas/utils/workspace-controller.tsx');
  assert.match(workspace, /<ButtonGroup className="ml-auto shrink-0 self-start"/);
  for(const label of ['from','fromView']) assert.match(workspace,new RegExp(`>${label}<\\/option>`));
  assert.match(workspace,/<option value="constant">\{queryNodeLabel\(findQueryNode\(queryTree\.children,editor\.parentId\)/);
  assert.match(workspace,/Select value=\{row\.op\}/);
  assert.match(workspace,/op:row\.op/);
  assert.match(workspace,/attributes\.exclude[\s\S]*?<CircleSlash[\s\S]*?aria-label="Excluded relationship"/);
  assert.match(workspace, /<span className={`inline-flex shrink-0 items-center gap-1 \$\{nodeIconColor\}`}>[\s\S]*?<CircleSlash className="mt-0\.5 size-4 shrink-0" aria-label="Excluded relationship"\/>/);
  assert.doesNotMatch(workspace, /<CircleSlash className="[^"]*text-destructive[^"]*" aria-label="Excluded relationship"/);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root = new URL('../src/', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
test('radial labels use shadcn LabelList geometry and one true 360-degree sweep', () => {
  const s=read('canvas/tab/view/overview.tsx');
  assert.match(s, /<RadialBar dataKey="percentage"/);
  assert.match(s, /<LabelList position="insideStart" dataKey="predicate"/);
  assert.match(s, /startAngle=\{-90\} endAngle=\{270\} innerRadius=\{30\} outerRadius=\{110\}/);
});
test('Overview is first Analyze ribbon button and not in View ribbon', () => {
  const s=read('canvas/tab/analyze/ribbon.tsx');
  assert.ok(s.indexOf('>Overview') < s.indexOf('analysisDefinitions.filter'));
  assert.match(read('canvas/tab/analyze/page.tsx'),/overviewSelected\) return <OverviewPerspective/);
  assert.doesNotMatch(read('canvas/tab/view/ribbon.tsx'),/>Overview/);
});
test('Configure edits apply immediately to authoritative FCT, no staged writes', () => {
  const s=read('canvas/utils/workspace-controller.tsx');
  assert.doesNotMatch(s,/queueConfigureFacet\(/);
  assert.match(s,/function handlePropertyCheckboxChange/);
  assert.match(s,/if \(checked\) \{\s+addProperty\(/);
  assert.match(s,/setRoleFilter\(uri, checked\)/);
});
test('Query Tree displays root classes and accepts generated text-node IDs', () => {
  const s=read('canvas/tab/browse/page.tsx');
  assert.doesNotMatch(s,/>Query root</);
  assert.match(s,/id: "query-everything"/);
  assert.match(s,/\.filter\(\(node\) => node\.name !== "class" && node\.name !== "axis"\)/);
  assert.match(read('canvas/utils/workspace-controller.tsx'),/rootClassCarrierId = queryTree.children.find\(\(node\) => node.name === "text"\)/);
});
test('Virtual shared values go through standard Record row pipeline and renderer', () => {
  const ctrl=read('canvas/utils/workspace-controller.tsx'), pane=read('canvas/right/pane.tsx');
  assert.match(ctrl,/const common = await readOverviewCommonProperties\(queryXml, controller.signal\)/);
  assert.match(ctrl,/setDescribedRecord\(sharedRows\)/);
  assert.doesNotMatch(pane,/VirtualCommonRecord/);
  assert.match(pane,/visibleProperties\.map\(/);
});

test('cleared result selection exposes the normal Record hover Code Block with every virtual-record query', () => {
  const ctrl=read('canvas/utils/workspace-controller.tsx');
  const pane=read('canvas/right/pane.tsx');
  const record=read('canvas/right/record.tsx');
  const common=read('lib/overview-common-properties.ts');
  assert.match(ctrl,/commonPopulationXml: common\.queries\.populationXml/);
  assert.match(ctrl,/commonCountSparql: common\.queries\.count/);
  assert.match(ctrl,/commonValuesSparql: common\.queries\.values/);
  assert.match(pane,/\(selectedUri \|\| recordSelectionCleared\) && <div className="inline-flex max-w-0/);
  assert.match(pane,/query=\{recordSelectionCleared \? \(recordDebug\.commonCountSparql/);
  assert.match(pane,/common-record-source-fct/);
  assert.match(pane,/common-record-population-fct/);
  assert.match(pane,/common-record-values/);
  assert.match(record,/commonPopulationXml: "", commonCountSparql: "", commonValuesSparql: ""/);
  assert.match(common,/queries:\{endpoint:queries\.endpoint,populationXml:queries\.populationXml,count:queries\.count,values:valuesQuery\}/);
});

test('Configure, Code Block, Derived Facet and presentation actions use one factory-owned outer button shell', () => {
  const factory=read('components/ui/facet-button-factory.tsx');
  const inspector=read('canvas/utils/query-inspector.tsx');
  const tray=read('components/ui/left-widget-button-tray.tsx');
  const derived=read('canvas/left/derived-facet-button.tsx');
  const presentation=read('canvas/left/facet-presentation.tsx');
  assert.match(factory,/facetTrayButtonClassName = "inline-flex size-7[^"]*rounded-md/);
  assert.match(factory,/className=\{content\s*\?/);assert.match(factory,/style=\{content \? undefined : \{width:28,height:28,minWidth:28,minHeight:28,maxWidth:28,maxHeight:28\}\}/);
  assert.match(factory,/children: ReactNode/);
  assert.match(inspector,/completeFacetButton\(facetButtonFactory\(<Code2/);
  assert.match(inspector,/headerTone \? "bg-sky-800 hover:bg-sky-700 dark:bg-sky-950 dark:hover:bg-sky-900"/);
  assert.doesNotMatch(inspector,/facetTrayButtonClassName/);
  assert.match(tray,/completeFacetButton\(facetButtonFactory\(action\.icon\)/);
  assert.doesNotMatch(tray,/facetTrayButtonClassName/);
  assert.match(derived,/completeFacetButton\(facetButtonFactory\(<Braces/);
  assert.doesNotMatch(derived,/facetTrayButtonClassName/);
  assert.match(presentation,/facetButtonFactory\(<ProviderIcon/);
  assert.doesNotMatch(presentation,/inline-flex size-7[^\n]*rounded/);
});

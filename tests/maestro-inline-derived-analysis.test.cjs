const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const src=name=>readFileSync(join(__dirname,'..',name),'utf8');
test('canonical FCT node IDs flow through both SPARQL compilers',()=>{
  const compiler=src('src/lib/fct-sparql-translator.ts');
  const scalar=src('src/lib/fct-count-sparql.ts');
  assert.match(compiler,/variable\(node\.attributes\.id \|\| `mc_s_/);
  assert.match(compiler,/from === state\.references\?\.rootId \? variable\(state\.references\.rootId\)/);
  assert.doesNotMatch(compiler,/variable\("s1"\)/);
  assert.match(scalar,/const related = `\?\$\{node\.id\}`/);
});
test('inline derivation is a real sibling BIND and retains regex/split',()=>{
  const src1=src('src/lib/fct-derived-facets.ts');
  const compiler=src('src/lib/fct-sparql-translator.ts');
  assert.match(src1,/spawnInlineDerivedFacet/);
  assert.match(src1,/derive:mode/);
  assert.match(src1,/mode:"inline"\|"function"/);
  assert.match(compiler,/\["inline","function"\]\.includes\(node\.attributes\.derive/);
  assert.match(compiler,/derive === "regex"/);
  assert.match(compiler,/derive === "split"/);
  const derivedUi=src('src/canvas/left/derived-facet-button.tsx');
  assert.match(derivedUi,/InlineDerivedFacetButton/);
  assert.match(derivedUi,/compileFctAnalysisObservations\(xml,source\.id,pageTerms,currentFormula,previewInputExpression,previewBifNames\)/);
  assert.match(derivedUi,/proxyDebugHeaders\("derived-function-sample","DerivedFunctionSample"\)/);
  assert.match(src('src/canvas/left/personal-widget-cards.tsx'),/pageTerms=\{workspace\.visibleResultsPage/);
});
test('derived preview projects the actual pipelined input rather than the raw related observation value',()=>{
  const derived=src('src/canvas/left/derived-facet-button.tsx');
  const translator=src('src/lib/fct-sparql-translator.ts');
  const helper=src('src/lib/derived-function-preview.ts');
  assert.match(derived,/derivedPipelineInputExpression\(/);
  assert.match(derived,/compileFctAnalysisObservations\(xml,source\.id,pageTerms,currentFormula,previewInputExpression,previewBifNames\)/);
  assert.match(derived,/find\(row=>Boolean\(row\.previewInput&&row\.previewOutput\)\)/);
  assert.match(derived,/input:input\.value/);
  assert.doesNotMatch(derived,/const sourceTerm=sampleRow\?\.obsValue/);
  assert.match(translator,/previewInputExpression\?:string/);
  assert.match(translator,/as:variable\("previewInput"\)/);
  assert.match(helper,/pipeline\.slice\(0, prefixLength\)\.reduce/);
});
test('restored-view wait dialog has stable minimum height while startup text changes',()=>{
  const workspace=src('src/canvas/workspace.tsx');
  assert.match(workspace,/<AlertDialogContent className="min-h-\[220px\]">/);
});

test('Numeric SHACL providers validate individual node evidence and target computed values',()=>{
  const discovery=src('src/lib/client-facet-providers.ts');
  const count=src('src/lib/fct-count-sparql.ts');
  assert.match(discovery,/nodeDatatypeEvidence/);
  assert.match(discovery,/eligibleNodes/);
  assert.match(count,/const boundValue = `\?\$\{valueNode\.id\}`/);
  assert.match(count,/FILTER \(bif:isfinitenumeric\(\$\{boundValue\}\) = 1\)/);
  assert.match(src('src/canvas/utils/workspace-controller.tsx'),/setValue\(tree, facet\.id,/);
});
test('one Analysis provider has exact view-scoped property selector and true point tooltip',()=>{
  const provider=src('graph/function-analysis/provider.ttl');
  const analysis=src('src/canvas/tab/analyze/function-analysis.tsx');
  assert.match(provider,/ma:Analysis, sh:NodeShape/);
  assert.match(provider,/ma:stylesheet/);
  assert.match(analysis,/name==="view"/);
  assert.match(analysis,/Property or role/);
  assert.match(analysis,/Heatmap/);
  assert.match(analysis,/Dot radius/);
  assert.match(analysis,/Matching Results items:/);
  assert.match(analysis,/GraphCurve/);
  assert.match(analysis,/TooltipTrigger/);
  assert.match(analysis,/foregroundCoordinator\.execute/);
  assert.match(analysis,/proxyDebugHeaders\("function-analysis-observations","AnalyzeFunctionAnalysis"\)/);
});
test('ribbon overflow is width-measured and never changes query state',()=>{
  const carousel=src('src/components/ui/responsive-ribbon-carousel.tsx');
  assert.match(carousel,/ResizeObserver/);
  assert.match(carousel,/scrollWidth>el\.clientWidth/);
  assert.match(src('src/canvas/tab/view/ribbon.tsx'),/ResponsiveRibbonCarousel/);
  assert.match(src('src/canvas/tab/analyze/ribbon.tsx'),/ResponsiveRibbonCarousel/);
});

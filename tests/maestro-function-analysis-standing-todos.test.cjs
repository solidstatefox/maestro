const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('Function Analysis uses one curve coordinate system and standard Results pagination',()=>{
 const src=read('src/canvas/tab/analyze/function-analysis.tsx');
 assert.match(src,/const \{xScale,yScale,margin\}=chart\.meta/);
 assert.match(src,/layout\.left\+layout\.x\(number\(sample\.input\)/);
 assert.match(src,/layout\.top\+layout\.y\(number\(sample\.value\)/);
 assert.match(src,/setAttribute\("viewBox"/);
 assert.match(src,/!layout&&<path/);
 assert.match(read('src/canvas/tab/analyze/page.tsx'),/\{pagePagination\}<AnalyzeFunctionAnalysis/);
});
test('no duplicated heading; plot and observations are separate accessible tabs with Base UI scroll area',()=>{
 const src=read('src/canvas/tab/analyze/function-analysis.tsx');
 assert.doesNotMatch(src,/<header>|Select a facet marked ƒ/);
 assert.match(src,/mode==="function"\?allAxes\.filter\(isDerived\):allAxes/);
 assert.match(src,/mode==="scatter"&&isDerived\(n\)/);
 assert.match(src,/<TabsContent value="observations"[\s\S]*?<ScrollArea[\s\S]*?<table/);
 assert.match(src,/const xLabel=mode==="function"\?facetLabel\(inputNode\?\?source/);
 const scroll=read('src/components/ui/base-scroll-area.tsx');
 assert.match(scroll,/@base-ui\/react\/scroll-area/);
 assert.match(scroll,/<Primitive\.Viewport[\s\S]*?<Primitive\.Content/);
 assert.match(scroll,/<ScrollBar orientation="horizontal"/);
});
test('derived editor reopens saved node, exposes string tab and previews joint scope',()=>{
 const ui=read('src/canvas/left/derived-facet-button.tsx');
 assert.match(ui,/<Pencil/);
 assert.match(ui,/editInlineDerivedFacet\(\s*tree,\s*editNode\.id/);
 assert.match(ui,/JSON\.parse\(editNode\.attributes\.functionChain\)/);
 assert.match(ui,/<TabsContent value="strings"/);
 assert.match(ui,/Source: \{sourceLabel\} \(\{source\.attributes\.iri/);
 assert.match(ui,/compileFctAnalysisObservations\(xml,source\.id,pageTerms,currentFormula,previewInputExpression,previewBifNames\)/);
 assert.match(ui,/n\.attributes\.from\|\|n\.attributes\.fromView/);
 const compiler=read('src/lib/fct-sparql-translator.ts');
 assert.match(compiler,/validateInlineFctExpression\(observation\.previewExpression,permitted,previewAllowedBifFunctions\)/);
 assert.match(compiler,/as:variable\("previewOutput"\)/);
 assert.match(read('src/components/ui/left-widget-button-tray.tsx'),/action\.id==="inline"\|\|action\.id==="edit-derived"/);
});

test('URI label formatting does not receive display captions as RDF entity types',()=>{
 const ui=read('src/canvas/left/derived-facet-button.tsx');
 const analysis=read('src/canvas/tab/analyze/function-analysis.tsx');
 assert.match(ui,/toLabel\(source\.attributes\.iri\|\|source\.id\)/);
 assert.match(ui,/toLabel\(n\.attributes\.iri\|\|n\.id\)/);
 assert.match(analysis,/n\?\.attributes\.label\|\|\(n\?toLabel\(n\.attributes\.iri\|\|n\.id\):fallback\)/);
 assert.doesNotMatch(ui,/toLabel\([^\n]*,\s*"(?:Source|Facet)"\)/);
});

const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const ts=require('typescript');const vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
test('Selected and Available trees are independently built before pagination; visual providers retain the union',()=>{
 const source=read('src/canvas/utils/workspace-controller.tsx'),pane=read('src/canvas/left/filter-pane.tsx');
 assert.match(source,/buildCategoryRoots\(selectedClassDisplayFacets\)/);assert.match(source,/buildCategoryRoots\(unselectedClassDisplayFacets\)/);assert.match(source,/paginateCategoryTree\(availableCategoryTreeRoots\)/);assert.match(source,/buildCategoryRoots\(categoryTreeItems\)/);assert.match(pane,/categoriesTreeMode \? selectedCategoryTreeRoots/);
});
test('successful Anytime responses retain full redacted upstream evidence and valid FCT rows',()=>{
 const source=read('src/lib/predicate-analytics-upstream.ts'),route=read('src/app/proxy/api/fct/route.ts');
 const module={exports:{}};const errorModule={exports:{}};const cooldownModule={exports:{}};vm.runInNewContext(ts.transpileModule(read('src/lib/upstream-error.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:errorModule,exports:errorModule.exports,Error,DOMException});
 vm.runInNewContext(ts.transpileModule(read("src/lib/endpoint-cooldown.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:cooldownModule,exports:cooldownModule.exports,Response,Headers,URL,URLSearchParams,fetch,require:id=>{if(id==="./upstream-error")return errorModule.exports;throw Error(id);}});
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module,exports:module.exports,Buffer,Response,URL,require:id=>{if(id==='./upstream-error'||id==='@/lib/upstream-error')return errorModule.exports;if(id==='./endpoint-cooldown')return cooldownModule.exports;throw Error(id);}});
 const body='line\r\n'+ 'x'.repeat(18000),response=new Response(body,{status:206,headers:{'x-sql-state':'S1TAT','set-cookie':'s=secret'}});
 const xml=module.exports.predicateUpstreamResponseXml({phase:'fct',response,body,endpoint:'https://example.org/sparql'});
 assert.match(xml,/status="206"/);assert.match(xml,/S1TAT/);assert.doesNotMatch(xml,/set-cookie|s=secret/);
 assert.equal(Buffer.from(xml.match(/<fct:body-base64[^>]*>([^<]*)</)[1],'base64').toString(),body);
 assert.match(route,/upstreamXml: partial \? predicateUpstreamResponseXml/);assert.match(route,/\$\{args.upstreamXml \?\? ""\}/);
});
test('benchmark opt-in leaves live aggregation default unchanged',()=>{
 const source=read('src/lib/fct-sparql-translator.ts'),bench=read('tools/benchmark-stock-iri-propagation.ts');
 assert.match(source,/populationFirstFacetBenchmark = false/);assert.match(source,/scopeFacetPatterns[\s\S]*?kind:"subquery"[\s\S]*?distinct:true/);assert.match(bench,/populationFirst:unpage\(compilePopulationFirstFacetBenchmark/);
});

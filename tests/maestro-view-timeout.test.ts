import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveFctRequestTimeout, readMaestroWidgetTimeouts, writeMaestroWidgetTimeouts, timeoutCategoryForSource } from '../src/lib/maestro-query-timeouts';
import { buildGraphServerRequestUrl, getSeedFctEndpoints } from '../src/lib/personal-sparql';
import { compileFctXmlToSparql } from '../src/lib/fct-sparql-translator';
import { buildSynsetQuery, SYNSET_SETTINGS } from '../src/lib/property-synset-query';
import type { FctQueryTree } from '../src/lib/fct-query';
import { readFileSync } from 'node:fs';
import { isVirtuosoAnytime, virtuosoAnytimeMessage } from '../src/lib/virtuoso-anytime';
const base = (view:string, timeout='', nested=false, rootTimeout='20000') => `<query addr="$ALL$@https://example.org/sparql" id="a" timeout="${rootTimeout}">${nested?'<property iri="urn:property" id="b">':''}<view type="${view}" ${timeout} id="c"/>${nested?'</property>':''}</query>`;
const sources = ['Analysis:properties-rank','Analysis:properties-cluster','Analysis:clusters','PropertySynset'];
const settings = readMaestroWidgetTimeouts();
function configure(properties:number,other:number) {writeMaestroWidgetTimeouts({...settings,properties,other,results:5});}
const xmlFrom = (body:string) => body.startsWith('{') ? JSON.parse(body).queryXml as string : body;

test('all analytical views override conflicting Sheet categories, both wire formats',()=>{
 configure(5,10);
 for(const [i,view] of ['properties-rank','properties-cluster','clusters','properties-synset'].entries()){
  for (const algorithm of view==='properties-rank'?['fur','structural']:view==='properties-synset'?['relation-agreement','rulealign']:['']) {
   const xml=base(view,`timeout="120000"${algorithm?` algorithm="${algorithm}"`:''}`,true);
   for(const body of [xml,JSON.stringify({queryXml:xml,bookmarkQueryXml:'untouched',fresh:true})]) {
    const resolved=resolveFctRequestTimeout(sources[i],body);
    assert.equal(resolved.timeoutMs,120000);assert.equal(resolved.body,body);
    const compiled=compileFctXmlToSparql(xmlFrom(resolved.body));
    assert.equal(compiled.timeoutMs,120000);
    const fctRoute = readFileSync('src/app/proxy/api/fct/route.ts','utf8');
    const sharedTransport = readFileSync('src/lib/server-sparql-endpoint.ts','utf8');
    assert.match(fctRoute,/endpoint, query, accept, timeoutMs, signal: requestSignal/);
    assert.ok(sharedTransport.includes("buildGraphServerRequestUrl(input.endpoint, input.urlParameterTimeoutMs, input.urlParameterOverrides)"));
   }
  }
 }
});
test('ordinary view override, Sheet and root inheritance remain distinct',()=>{
 configure(5,10);
 const xml=base('properties','',true);
 const sheet=resolveFctRequestTimeout('Properties',xml);
 assert.equal(sheet.timeoutMs,5000);assert.equal(sheet.urlParameterTimeoutMs,5000);assert.equal(compileFctXmlToSparql(sheet.body).timeoutMs,5000);
 const json=resolveFctRequestTimeout('Properties',JSON.stringify({queryXml:xml,bookmarkQueryXml:xml,view:'properties'}));
 assert.equal(JSON.parse(json.body).bookmarkQueryXml,xml);assert.equal(compileFctXmlToSparql(xmlFrom(json.body)).timeoutMs,5000);
 const explicit=base('properties',"timeout='60000'",true);
 assert.equal(resolveFctRequestTimeout('Properties',explicit).body,explicit);assert.equal(resolveFctRequestTimeout('Properties',explicit).urlParameterTimeoutMs,60000);assert.equal(compileFctXmlToSparql(explicit).timeoutMs,60000);
 configure(0,0);
 assert.equal(resolveFctRequestTimeout('Properties',xml).body,xml);assert.equal(resolveFctRequestTimeout('Properties',xml).urlParameterTimeoutMs,0);assert.equal(compileFctXmlToSparql(xml).timeoutMs,20000);
 assert.equal(resolveFctRequestTimeout('Properties',explicit).timeoutMs,60000);
});
test('invalid explicit timeout fails at compiler, is never hidden by Sheet',()=>{
 configure(5,10);
 for(const invalid of ['0','999','-1','1.5','abc','','2147483648']){
  const xml=base('properties',`timeout="${invalid}"`);
  assert.equal(resolveFctRequestTimeout('Properties',xml).body,xml);
  assert.throws(()=>compileFctXmlToSparql(xml),/FCT view timeout/);
 }
});
test('comments and unrelated attributes do not override the Sheet',()=>{
 configure(5,10);
 const xml=base('properties').replace('<view','<!-- <view timeout="120000"/> --><view');
 assert.equal(resolveFctRequestTimeout('Properties',xml).timeoutMs,5000);
});
test('provider query builder sets timeout on view and preserves root/live tree',()=>{
 const tree:FctQueryTree={name:'query',attributes:{addr:'$ALL$@https://example.org/sparql',id:'a',timeout:'20000'},children:[{name:'property',id:'b',attributes:{iri:'urn:property'},children:[{name:'view',id:'c',attributes:{type:'text'},children:[]}]}]};
 const old=JSON.stringify(tree);const xml=buildSynsetQuery(tree,'relation-agreement',SYNSET_SETTINGS);
 assert.equal(JSON.stringify(tree),old);assert.match(xml,/<query[^>]*timeout="20000"/);assert.match(xml,/<view[^>]*timeout="120000"/);assert.equal(compileFctXmlToSparql(xml).timeoutMs,120000);
 const clusters=readFileSync('src/canvas/tab/analyze/predicate-clusters.tsx','utf8');assert.match(clusters,/views\[0\]\.setAttribute\("timeout", String\(settings\.timeoutMs\)\)/);assert.doesNotMatch(clusters,/query\.setAttribute\("timeout"/);
});

test('FCT URL timeout parameters are Sheet-header-only and never inherit compiler defaults',()=>{
 const route=readFileSync('src/app/proxy/api/fct/route.ts','utf8');
 assert.match(route,/const effectiveUrlParameterTimeoutMs = hasUrlParameterTimeoutHeader \? headerUrlParameterTimeoutMs : undefined/);
 assert.doesNotMatch(route,/urlParameterTimeoutMs\?: number/);
 assert.doesNotMatch(route,/urlParameterTimeoutMs \?\? headerTimeoutMs/);
});

test('both browser transport paths resolve before dispatch, with cache separation and unchanged signal', async()=>{
 const ts=await import('typescript');
 const vm=await import('node:vm');
 const source=readFileSync('src/lib/client-query-cache.ts','utf8');
 const code=source.slice(source.indexOf('export function computeClientCacheKey('),source.indexOf('export async function getClientCachedResponse(')) + '\n' +
 source.slice(source.indexOf('async function maestroQueryFetchImpl('),source.indexOf('/** Track query requests so a live FCT change')) + '\nmodule.exports={maestroQueryFetchImpl,cachedFetchFctImpl};';
 const module={exports:{} as {maestroQueryFetchImpl:(input:string,init:RequestInit)=>Promise<Response>;cachedFetchFctImpl:(input:string,init:RequestInit)=>Promise<Response>}};
 const delivered:RequestInit[]=[];const keys:string[]=[];
 const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(compiled,{module,exports:module.exports,Headers,URL,Request,Response,AbortSignal,JSON,
   resolveFctRequestTimeout,configuredTimeoutMs:()=>{throw new Error('generic timeout applied to FCT');},
   maestroLanguageHeader:()=> 'en',readMaestroConcurrency:()=>({}),setMaestroIncompleteResults:()=>{},
   isVirtuosoAnytime,virtuosoAnytimeMessage,
   lookupCachedResponseWithDeadline:async(key:string)=>{keys.push(key);return null;},
   monitoredProxyFetch:async(_url:string,init:RequestInit)=>{delivered.push(init);return new Response('<facets><complete>no</complete></facets>',{status:206});},
 });
 configure(5,10);
 const owner=new AbortController();const endpoint='/proxy/api/fct';
 for(const wrapper of [module.exports.maestroQueryFetchImpl,module.exports.cachedFetchFctImpl]){
  for(const budget of [120000,60000]){
   const body=JSON.stringify({queryXml:base('properties-rank',`timeout="${budget}"`,true)});
   await wrapper(endpoint,{method:'POST',body,signal:owner.signal,headers:{'x-maestro-debug-source':'Analysis:properties-rank','x-maestro-query-timeout-ms':'5000'}});
   const sent=delivered.at(-1)!;assert.equal(sent.body,body);assert.equal(sent.signal,owner.signal);assert.equal(new Headers(sent.headers).get('x-maestro-query-timeout-ms'),String(budget));assert.equal(new Headers(sent.headers).get('x-maestro-url-parameter-timeout-ms'),String(budget));
  }
 }
 assert.equal(keys.length,2);assert.notEqual(keys[0],keys[1]);assert.match(keys[0],/::timeout=120000::/);assert.match(keys[1],/::timeout=60000::/);
});


test('RDF URL builders resolve Sheet timeout sources and ICU NumberFormat for both Wikidata endpoints',async()=>{
 const wikidata='https://query-next.wikidata.org/sparql';
 const scholarly='https://query-scholarly-next.wikidata.org/sparql';
 const endpoints=await getSeedFctEndpoints();
 for(const endpoint of [wikidata,scholarly]){
  const mapping=endpoints.find(item=>item.url===endpoint)?.urlParameters?.mappings.find(item=>item.variable==='timeout');
  assert.ok(mapping);
  assert.equal(mapping.source,'urn:maestro:component:sheet:timeouts');
  assert.equal(mapping.formatter,'gttp://ggg.maestro.ecosys/ns/icu#NumberFormat');
  assert.equal(mapping.sourceUnit,'http://qudt.org/vocab/unit/MilliSEC');
  assert.equal(mapping.quantityUnit,'http://qudt.org/vocab/unit/SEC');
  assert.equal(mapping.maximumFractionDigits,3);
  assert.equal('defaultValue' in mapping,false);
  const standardMapping=readFileSync('graph/graphs/wikidata-url-parameters.ttl','utf8');
  const scholarlyMapping=readFileSync('graph/graphs/wikidata-scholarly-url-parameters.ttl','utf8');
  const runtime=readFileSync('src/lib/personal-sparql.ts','utf8');
  assert.doesNotMatch(standardMapping,/schema:defaultValue/);
  assert.doesNotMatch(scholarlyMapping,/schema:defaultValue/);
  assert.doesNotMatch(runtime,/defaultValue:\s*field|mapping\.defaultValue/);
  const noSheet=await buildGraphServerRequestUrl(endpoint);
  assert.equal(noSheet.searchParams.has('timeout'),false);
  const fromSheet=await buildGraphServerRequestUrl(endpoint,45000);
  assert.equal(fromSheet.searchParams.get('timeout'),'45s');
  const fractional=await buildGraphServerRequestUrl(endpoint,1500);
  assert.equal(fractional.searchParams.get('timeout'),'1.5s');
  const zero=await buildGraphServerRequestUrl(endpoint,0);
  assert.equal(zero.searchParams.has('timeout'),false);
  const override=await buildGraphServerRequestUrl(endpoint,45000,{timeout:'12s'});
  assert.equal(override.searchParams.get('timeout'),'12s');
  const explicit=await buildGraphServerRequestUrl(endpoint,45000);
  explicit.searchParams.set('timeout','9s');
  const preserved=await buildGraphServerRequestUrl(explicit.toString(),45000);
  assert.equal(preserved.searchParams.get('timeout'),'9s');
 }
});

test('left-pane Sheet timeout categories are selected by widget request source',()=>{
 const original=readMaestroWidgetTimeouts();
 writeMaestroWidgetTimeouts({...original,categories:6,properties:7,roles:8,graphs:9,personal:10,counts:11});
 const xml=base('properties','',true);
 for(const [source,seconds] of [['facet-load FacetLoader:classes',6],['facet-load FacetLoader:properties',7],['facet-load FacetLoader:roles',8],['graph-list GraphList',9],['urn:maestro:component:left:personal PersonalWidgetQueryListener',10],['distinct-count-fct PropertyUsageCount:subject',11]] as const){
  assert.equal(timeoutCategoryForSource(source),({6:'categories',7:'properties',8:'roles',9:'graphs',10:'personal',11:'counts'} as const)[seconds]);
  assert.equal(resolveFctRequestTimeout(source,xml).timeoutMs,seconds*1000);
 }
 writeMaestroWidgetTimeouts(original);
});

test('left-pane Sheet limits cap category recovery and Subjects/Values pagination',()=>{
 const usage=readFileSync('src/canvas/left/property-usage-widget.tsx','utf8');
 const workspace=readFileSync('src/canvas/utils/workspace-controller.tsx','utf8');
 assert.match(usage,/remainingLimit\s*=\s*Math\.max\(0,\s*limit\s*-\s*pageOffset\)/);
 assert.match(usage,/setHasMore\(pageOffset\s*\+\s*visibleRows\s*<\s*limit\s*&&\s*parsed\.results\.length\s*>\s*visibleRows\)/);
 assert.match(usage,/PropertyUsageCount:\$\{direction\}/);
 assert.match(workspace,/sample:\s*"yes"[^\\n]*limit:\s*String\(leftWidgetLimits\.categories\)/);
 assert.doesNotMatch(workspace,/sample:\s*"yes"[^\\n]*limit:\s*"500"/);
});

test('URIBurner forwards Personal and Graphs Sheet timeout budgets through its Hydra Virtuoso mapping', async () => {
 const endpoints=await getSeedFctEndpoints();
 const endpoint=endpoints.find(item=>item.url==='https://linkeddata.uriburner.com/sparql');
 assert.ok(endpoint?.urlParameters,'URIBurner must expose its Virtuoso timeout mapping');
 const mapping=endpoint.urlParameters.mappings.find(item=>item.variable==='timeout');
 assert.ok(mapping);
 assert.equal(mapping.source,'urn:maestro:component:sheet:timeouts');
 assert.equal(mapping.sourceUnit,'http://qudt.org/vocab/unit/MilliSEC');
 assert.equal(mapping.quantityUnit,'http://qudt.org/vocab/unit/MilliSEC');
 const url=await buildGraphServerRequestUrl(endpoint.url,35000);
 assert.equal(url.searchParams.get('timeout'),'35000');
});

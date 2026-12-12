const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const read=p=>fs.readFileSync(p,'utf8');
function load(path,mocks={},globals={}) {
  const result=ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
  assert.equal(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const m={exports:{}};
  new Function('module','exports','require',...Object.keys(globals),result.outputText)(m,m.exports,id=>{
    if(Object.hasOwn(mocks,id))return mocks[id];throw Error('Unexpected import: '+id);
  },...Object.values(globals));
  return m.exports;
}
// DOM-like test adapter for the actual server-generated diagnostic envelope.
// It deliberately models XML line-ending normalization. The production browser
// uses DOMParser, not this fixture adapter.
const decode=s=>s.replace(/&(?:amp|lt|gt|quot|apos);/g,e=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"})[e]);
function envelopeDOM(xml) {
  const stack=[];let root;
  for(const token of xml.replace(/\r\n?/g,'\n').match(/<[^>]*>|[^<]+/g)||[]) {
    if(token.startsWith('</')) {assert.equal(stack.pop().tag,token.slice(2,-1));continue;}
    if(token.startsWith('<')) {
      const tag=token.match(/^<([^\s>]+)/)[1];
      const attrs=Object.fromEntries([...token.matchAll(/([^\s=]+)="([^"]*)"/g)].map(([,k,v])=>[k,decode(v)]));
      const node={tag,localName:tag.split(':').at(-1),nodeType:1,childNodes:[],textContent:'',getAttribute:k=>attrs[k]??null};
      if(stack.length)stack.at(-1).childNodes.push(node);else root=node;
      stack.push(node);
    }else for(const node of stack)node.textContent+=decode(token);
  }
  assert.equal(stack.length,0);
  return {documentElement:root,querySelector:()=>null};
}
const upstreamModule=load('src/lib/upstream-error.ts');
const cooldownModule=load('src/lib/endpoint-cooldown.ts',{'./upstream-error':upstreamModule});
const transport=load('src/lib/predicate-analytics-upstream.ts',{'./upstream-error':upstreamModule,'./endpoint-cooldown':cooldownModule});
const parser=load('src/canvas/utils/fct-response.ts',{
  '@/lib/upstream-error':load('src/lib/upstream-error.ts'),
  '@/lib/fct-facet-iri':{},'@/lib/maestro-client-logging':{browserLog:{debug(){},warn(){}}},
  '@/lib/fct-facet-normalization':{},'@/lib/fct-view-types':{},'@/lib/fct-query-api':{},'@/lib/uri-labels':{},'@/lib/bnode':{},
  '@/lib/fct-node-identity':load('src/lib/fct-node-identity.ts',{'../constants':load('src/constants.ts')})
},{DOMParser:class{parseFromString(xml){return envelopeDOM(xml);}}});
const endpoint='https://example.org/sparql';
const query='SELECT ?c1 WHERE { ?s ?p ?c1 FILTER(?c1 < 10) }';
for(const [status,statusText,proxyStatus] of [[405,'Not Allowed',405],[500,'Internal Server Error',500],[206,'Partial Content',206],[200,'OK',502]])test(`facet HTTP ${status}: real proxy envelope reaches error and copy path without truncation`,async()=>{
  const body='\ufeff<html>😃 & diagnostic</html>\r\n'+ 'full detail '.repeat(3000)+'\u0019\r\nEND\n';
  const response=new Response(body,{status,statusText,headers:{Allow:'GET, HEAD','X-SQL-State':'S1000','X-SQL-Message':'original SQL message','X-Exec-Milliseconds':'120','Set-Cookie':'private=hidden'}});
  const make=()=>transport.predicateAnalyticsUpstreamFailure({phase:'fct',response,body,query,endpoint,proxyStatus}).toResponse();
  const result=parser.parseFctResponse(await make().text());
  assert.equal(result.viewType,'error');assert.equal(result.incomplete,true);assert.equal(result.results.length,0);
  const diagnostic=result.error;
  assert.ok(diagnostic.startsWith(`fct: Graph server HTTP ${status} ${statusText}`));
  assert.ok(diagnostic.includes('Upstream response body:\n'+body+'\n\nSPARQL submitted by Maestro:'));
  assert.ok(diagnostic.includes(`Upstream HTTP ${status} ${statusText}`));
  assert.ok(diagnostic.includes('allow: GET, HEAD'));assert.ok(diagnostic.includes('x-sql-state: S1000'));assert.ok(diagnostic.includes('x-exec-milliseconds: 120'));assert.ok(diagnostic.includes('x-sql-message: original SQL message'));
  assert.ok(diagnostic.includes(endpoint));assert.ok(diagnostic.includes(query));assert.doesNotMatch(diagnostic,/private=hidden|set-cookie/i);
  await assert.rejects(parser.readFctResponse(make()),e=>e.message===diagnostic && parser.facetLoadErrorMessage(e,'fallback')===diagnostic);
});
test('empty body is distinguished from absent headers; legacy non-envelope errors remain unchanged',async()=>{
  const response=new Response('',{status:405,statusText:'Not Allowed'});
  const result=parser.parseFctResponse(await transport.predicateAnalyticsUpstreamFailure({phase:'fct',response,body:'',query,endpoint}).toResponse().text());
  assert.match(result.error,/Upstream response body:\n\(empty response\)/);
  const old=parser.parseFctResponse('<fct:facets xmlns:fct="urn:fct"><fct:error>local failure</fct:error></fct:facets>');
  assert.equal(old.error,'local failure');
});
test('redaction remains enforced and corrupt base64 falls back to readable diagnostic',async()=>{
  const body='Authorization: Bearer abcdefghijklmnop\nkeep this';
  const response=new Response(body,{status:405});
  const xml=await transport.predicateAnalyticsUpstreamFailure({phase:'fct',response,body,query,endpoint}).toResponse().text();
  for(const source of [xml,xml.replace(/(<fct:body-base64[^>]*>)[^<]+/, '$1!invalid!')]) {
    const message=parser.parseFctResponse(source).error;
    assert.match(message,/REDACTED/);assert.match(message,/keep this/);assert.doesNotMatch(message,/abcdefghijklmnop/);
  }
});
test('Calendar uses the shared full-response parser and Graphs exposes a copyable error instead of accepting an error as partial results',()=>{
  const date=read('src/canvas/left/personal-date-facet.tsx');
  assert.match(date,/const data = await readFctResponse\(response\)/);assert.doesNotMatch(date,/Calendar query returned HTTP.*slice/);
  const workspace=read('src/canvas/utils/workspace-controller.tsx');
  const graphs=workspace.slice(workspace.indexOf('async function loadGraphPage()'),workspace.indexOf('void loadGraphPage()'));
  assert.match(graphs,/if \(data.error\) throw new Error\(data.error\)/);assert.match(graphs,/setGraphListError\(facetLoadErrorMessage/);
  assert.ok(graphs.indexOf('if (data.error) throw')<graphs.indexOf('setGraphFacets(graphs)'));
  assert.match(read('src/canvas/left/filter-pane.tsx'),/<ErrorDetails prefix="Graphs" error=\{graphListError\}/);
  const ui=read('src/components/ui/error-details.tsx');assert.match(ui,/writeText\(fullDiagnostic\)/);assert.match(ui,/<pre[^>]+>\{fullDiagnostic\}<\/pre>/);assert.doesNotMatch(ui,/dangerouslySetInnerHTML/);
});
test('504 diagnostics include browser request and response and redact sensitive header pairs',async()=>{
 const response=new Response('<fct:facets xmlns:fct="urn:fct"><fct:error>timeout</fct:error></fct:facets>',{status:504,headers:{'X-Maestro-Failure-Origin':'upstream-transport','Set-Cookie':'hidden-cookie'}});
 await assert.rejects(parser.readFctResponse(response,{body:'<query addr="@https://example.org/sparql"/>',headers:{Authorization:'Bearer hidden-token','X-Maestro-Query-Label':'FacetLoader:properties'},startedAt:Date.now(),selection:{tab:'browse'}}),e=>{
  assert.match(e.message,/HTTP 504/);assert.match(e.message,/FacetLoader:properties/);assert.match(e.message,/durationMs/);assert.match(e.message,/example.org/);assert.doesNotMatch(e.message,/hidden-cookie|hidden-token/);return true;
 });
});

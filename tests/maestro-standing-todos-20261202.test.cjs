const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const read=p=>fs.readFileSync(p,'utf8');
function load(path,mocks={}) {const m={exports:{}};const out=ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(out.diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error).length,0);new Function('module','exports','require',out.outputText)(m,m.exports,id=>{if(Object.hasOwn(mocks,id))return mocks[id];throw Error(id);});return m.exports;}
const {facetCountProjection}=load('src/lib/facet-count-projection.ts');
const pattern='?a <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://dbpedia.org/ontology/Band> . ?a <http://dbpedia.org/ontology/genre> ?ae . ?a <http://dbpedia.org/ontology/hometown> ?ai . ?ai <http://dbpedia.org/property/burglary> ?ak . ?ai <http://dbpedia.org/property/aggravatedAssault> ?b0 . ?ai <http://dbpedia.org/property/populationTotal> ?b3 . BIND((bif:power((CEIL((?ak))), 2)) AS ?b4)';
const numeric=`PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>\nSELECT ?a_ct ?a_out_max ?a_out_min WHERE { { SELECT (COUNT(DISTINCT ?ai) AS ?a_ct) WHERE { ${pattern} } } { SELECT (MAX(?facetNumber) AS ?a_out_max) (MIN(?facetNumber) AS ?a_out_min) WHERE { { ${pattern} FILTER (bif:isfinitenumeric(?ak) = 1) BIND (?ak AS ?facetNumber) } UNION { ${pattern} FILTER (isLiteral(?ak) && !isNumeric(?ak) && REGEX(bif:trim(STR(?ak)), "^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$")) BIND (bif:number(bif:trim(STR(?ak))) AS ?facetNumber) FILTER (bif:isfinitenumeric(?facetNumber) = 1) } } } }`;
test('reported canonical count/domain contract accepted with independent population count',()=>{assert.deepEqual(facetCountProjection(numeric,true),{count:'a_ct',min:'a_out_min',max:'a_out_max'});assert.equal(facetCountProjection(numeric,false),null);const route=read('src/app/proxy/api/sparql/route.ts');assert.match(route,/\[projection\.count\]\?\.value/);assert.match(route,/\[projection\.min\]\?\.value/);assert.match(route,/\[projection\.max\]\?\.value/);assert.match(route,/querySparql\(serverUri, countQuery, queryTimeoutMs, request\.signal\)/);});
test('legacy and canonical simple count/domain contracts',()=>{assert.deepEqual(facetCountProjection('SELECT (COUNT(DISTINCT ?a) AS ?ct) WHERE {}'),{count:'ct'});assert.deepEqual(facetCountProjection('SELECT (COUNT(DISTINCT ?a) AS ?a_ct) WHERE {}'),{count:'a_ct'});assert.deepEqual(facetCountProjection('SELECT (COUNT(*) AS ?ct) (MIN(?facetLex) AS ?min) (MAX(?facetLex) AS ?max) WHERE {}',false,true),{count:'ct',min:'min',max:'max'});assert.deepEqual(facetCountProjection('SELECT (COUNT(DISTINCT ?a) AS ?a_ct) (MAX(?facetNumber) AS ?a_out_max) (MIN(?facetNumber) AS ?a_out_min) WHERE {}',true),{count:'a_ct',min:'a_out_min',max:'a_out_max'});});
test('domain contract rejects mismatched aliases, extra projections, malformed subselects, SERVICE and update operations',()=>{for(const q of [numeric.replace('AS ?a_out_min','AS ?evil'),numeric.replace('SELECT ?a_ct','SELECT ?arbitrary ?a_ct'),numeric.replace('COUNT(DISTINCT ?ai)','SUM(?ai)'),numeric.replace('MAX(?facetNumber)','MAX(?other)'),numeric+'; DELETE WHERE {?s ?p ?o}',numeric.replace(pattern,`SERVICE <https://other.example/sparql> {${pattern}}`),numeric.slice(0,-1)])assert.equal(facetCountProjection(q,true),null,q.slice(0,150));});
const upstream=load('src/lib/upstream-error.ts');const cooldown=load('src/lib/endpoint-cooldown.ts',{'./upstream-error':upstream});
test('405 Retry-After prevents dispatch for same endpoint across reads and health probes without extending expiry',async()=>{
 const endpoint='https://cooldown-test.example/sparql';let calls=0;
 const fetcher=async()=>{calls++;return new Response('nginx',{status:405,statusText:'Not Allowed',headers:{'retry-after':'900'}});};
 const firstInit={method:'POST',headers:{Authorization:'Bearer private'},body:'query=SELECT'};
 const startedAt=Date.now();const first=await fetcher(endpoint,firstInit);cooldown.recordEndpointRead(endpoint,firstInit,first,startedAt);
 assert.equal(first.status,405);const restriction=cooldown.endpointRestriction(endpoint);
 assert.ok(restriction.until>Date.now()+899000);assert.equal(cooldown.upstreamRequestDiagnostic(first).headers.authorization,undefined);
 const next=cooldown.endpointCooldownResponse(endpoint+'?timeout=1000',{method:'GET'},Date.now());
 assert.equal(next.status,429);assert.equal(calls,1);assert.equal(cooldown.upstreamRequestDiagnostic(next).dispatched,false);
 assert.equal(cooldown.endpointRestriction(endpoint).until,restriction.until);
 const health=load('src/lib/sparql-health-probe.ts',{
  './endpoint-cooldown':cooldown,
  './server-sparql-endpoint':{executeGraphServerSparql:async input=>{
    const url=new URL(input.endpoint);
    if(input.method==='GET'){url.searchParams.set('query',input.query);for(const [k,v] of Object.entries(input.queryParameters??{}))url.searchParams.set(k,v);}
    const init={method:input.method,headers:input.headers,signal:input.signal};
    const start=Date.now();const blocked=cooldown.endpointCooldownResponse(url.toString(),init,start);
    const response=blocked??await input.fetcher(url.toString(),init);
    if(!blocked)cooldown.recordEndpointRead(url.toString(),init,response,start);
    return {response,responseText:null,url:url.toString()};
  }},
  '@/lib/upstream-error':upstream,
 });
 const result=await health.probeSparqlEndpoint(endpoint,{fetcher});
 assert.equal(calls,1);assert.equal(result.attempts.length,1);assert.equal(result.status,429);
 assert.equal(cooldown.endpointRestriction(endpoint,restriction.until),undefined);
});
test('HTTP 405 without Retry-After does not block subsequent reads',async()=>{
 const endpoint='https://method-test.example/sparql';let calls=0;const fetcher=async()=>{calls++;return new Response('method',{status:405});};
 const firstInit={};const first=await fetcher(endpoint,firstInit);cooldown.recordEndpointRead(endpoint,firstInit,first,Date.now());
 const secondInit={};const blocked=cooldown.endpointCooldownResponse(endpoint,secondInit,Date.now());
 assert.equal(blocked,undefined);const second=await fetcher(endpoint,secondInit);cooldown.recordEndpointRead(endpoint,secondInit,second,Date.now());
 assert.equal(calls,2);assert.equal(cooldown.endpointRestriction(endpoint),undefined);
 assert.equal(cooldown.retryAfterDeadline('Thu, 03 Dec 2026 00:46:16 GMT',Date.parse('Thu, 03 Dec 2026 00:45:16 GMT')),Date.parse('Thu, 03 Dec 2026 00:46:16 GMT'));
});
test('null sentinel is never a Record URI focus and Results population is not filtered',()=>{const {isRecordFocus,VIRTUOSO_NULL_RECORD}=load('src/lib/record-focus.ts');assert.equal(isRecordFocus(VIRTUOSO_NULL_RECORD),false);assert.equal(isRecordFocus(VIRTUOSO_NULL_RECORD,'literal'),true);assert.equal(isRecordFocus(''),false);assert.equal(isRecordFocus('urn:resource'),true);assert.match(read('src/lib/record-graph-marshalling.ts'),/!isRecordFocus\(uri\)/);assert.match(read('src/canvas/utils/workspace-controller.tsx'),/!isRecordFocus\(selectedUri\) \|\| !endpointReadyForQuery/);assert.match(read('src/lib/fct-sparql-translator.ts'),/where: directMembership \? membership : \[\{ kind: "subquery"/);});
test('Derived Facet names and Group-by indicator contracts',()=>{const dialog=read('src/canvas/left/derived-facet-button.tsx');for(const title of ['Math','Text','SPARQL'])assert.match(dialog,new RegExp(`>${title}</TabsTrigger>`));assert.match(dialog,/if\(!name\.trim\(\)\)throw new Error\("Facet name is required\."\)/);assert.match(dialog,/disabled=\{!name\.trim\(\)\}/);assert.match(read('src/canvas/center/pane.tsx'),/<CombinedIncompleteWidgetIndicator sources=\{\[centralTab === "groups" \? "groups" : "results", "ResultsTotalCount"\]\}/);});

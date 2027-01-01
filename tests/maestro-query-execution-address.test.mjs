import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFctExecutionAddress, updateFctExecutionAddress, sparqlEditorUrl, sparqlResultsUrl } from '../src/lib/fct-execution-address.ts';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const oldAddr = 'https://example.org/old-graph@https://vec.demo.openlinksw.com/sparql';
const newEndpoint = 'https://demo.openlinksw.com/sparql';
const newGraph = 'http://demo.openlinksw.com/ods/home/acme/query/status';

test('the one execution-address utility independently updates graph and server', () => {
  assert.deepEqual(parseFctExecutionAddress(oldAddr), {graph:'https://example.org/old-graph', endpoint:'https://vec.demo.openlinksw.com/sparql'});
  assert.equal(updateFctExecutionAddress(oldAddr, { endpoint: newEndpoint }), `https://example.org/old-graph@${newEndpoint}`);
  assert.equal(updateFctExecutionAddress(oldAddr, { graph: newGraph }), `${newGraph}@https://vec.demo.openlinksw.com/sparql`);
  assert.equal(updateFctExecutionAddress(oldAddr, { graph: newGraph, endpoint: newEndpoint }), `${newGraph}@${newEndpoint}`);
  assert.equal(parseFctExecutionAddress('invalid'), null);
  assert.equal(parseFctExecutionAddress('x@https://username:pass@example.org/sparql'), null);
});

test('Code Inspector builds editor and results URLs from independent Hydra mappings', () => {
  const query='SELECT ?s WHERE { ?s ?p ?o } LIMIT 1';
  const endpointHydra = {
    url: newEndpoint,
    urlParameters: { template: `${newEndpoint}{?timeout,default-graph-uri,query}`, mappings: [
      { variable:'timeout', property:'urn:test:timeout', required:false },
      { variable:'default-graph-uri', property:'http://www.w3.org/ns/sparql-service-description#defaultGraph', required:false },
      { variable:'query', property:'gttp://ggg.maestro.ecosys/ns/maestro#sparqlQuery', required:true },
    ] },
    editorUrl: newEndpoint,
    editorUrlParameters: { template: `${newEndpoint}{?qtxt}`, mappings: [
      { variable:'qtxt', property:'gttp://ggg.maestro.ecosys/ns/maestro#sparqlQuery', required:true },
    ] },
  };
  const editor = new URL(sparqlEditorUrl(`${newGraph}@${newEndpoint}`,query,endpointHydra));
  assert.equal(editor.searchParams.get('qtxt'),query);
  assert.equal(editor.searchParams.has('query'),false);
  assert.equal(editor.searchParams.has('default-graph-uri'),false);
  const results = new URL(sparqlResultsUrl(`${newGraph}@${newEndpoint}`,query,endpointHydra));
  assert.equal(results.searchParams.get('query'),query);
  assert.equal(results.searchParams.get('default-graph-uri'),newGraph);
  assert.equal(results.searchParams.has('qtxt'),false);
  const dispatched = sparqlResultsUrl(`${newGraph}@${newEndpoint}`,query,endpointHydra,`${newEndpoint}?timeout=35s&format=json`);
  const dispatchedUrl = new URL(dispatched);
  assert.equal(dispatchedUrl.searchParams.get('timeout'),'35s');
  assert.equal(dispatchedUrl.searchParams.get('format'),'json');
  assert.equal(dispatchedUrl.searchParams.get('query'),query);
  assert.equal(sparqlEditorUrl(undefined,query,endpointHydra),null);
  assert.equal(sparqlEditorUrl(oldAddr.replace('/sparql','/not-a-sparql-editor'),query,endpointHydra),null);
});

test('all query cloners share an optional target address; the live query remains detached', () => {
  const clone=read('src/lib/fct-query-clone.ts');
  assert.match(clone,/function cloneFctQueryTree\([^)]*executionAddr\?: string/);
  assert.match(clone,/function snapshotFctQueryXml\([^)]*executionAddr\?: string/);
  assert.match(clone,/function withFctQueryExecutionAddress\(xml: string, executionAddr: string\)/);
  assert.match(clone,/"@_addr": executionAddr/);
  assert.match(clone,/if \("@_graph" in attributes\)/);
});

test('all SPARQL Code Blocks use explicit provenance, never the current Browse query', () => {
  const block=read('src/components/ui/code-block.tsx');
  const inspector=read('src/canvas/utils/query-inspector.tsx');
  assert.doesNotMatch(block,/useFctQuery|tree\.attributes\.addr/);
  assert.match(block,/sparqlEditorUrl\(executionAddr, code, sparqlHydraEndpoint/);
  assert.match(inspector,/addr: displayedExecutionAddr/);
  assert.match(inspector,/resolveGraphServerHydraMetadata\(endpoint\)/);
  assert.match(inspector,/withFctQueryExecutionAddress\(selectedCode, displayedExecutionAddr\)/);
  assert.match(inspector,/executionAddr=\{displayedExecutionAddr\}/);
  const center=read('src/canvas/center/pane.tsx');
  assert.match(center,/resolveGraphServerHydraMetadata\(endpoint\)/);
  assert.match(center,/sparqlHydraEndpoint=\{sparqlHydraEndpoint\}/);
  assert.match(center,/executionAddr=\{displayedExecutionAddr\}/);
  const directory = read('src/lib/graph-server-directory.ts');
  assert.match(directory,/rows\.find\(row => matchesEndpoint\(row\) &&\s*\(row\.urlParameters !== undefined \|\| row\.editorUrlParameters !== undefined\)\)/);
  assert.match(directory,/rows\.find\(matchesEndpoint\)/);
  assert.match(read('src/canvas/top/root-autocomplete-query-inspector.tsx'),/executionAddr=\{addr\}/);
  assert.match(read('src/canvas/workspace.tsx'),/executionAddr=\{fctQueryExecutionAddress\(bookmarkQueryDebug.xml\)\}/);
});

test('the FCT response carries the server the proxy executed against to the Results SPARQL Code Block', () => {
  const route=read('src/app/proxy/api/fct/route.ts');
  assert.match(route,/execution-addr=/);
  assert.match(route,/endpoint: executionEndpoint/);
  assert.match(route,/diagnosticExecutionAddr = updateFctExecutionAddress\(address, \{ endpoint: executionEndpoint \}\)/);
  assert.match(route,/diagnosticSparql, diagnosticExecutionAddr/);
  const parser=read('src/canvas/utils/fct-response.ts');
  assert.match(parser,/getAttribute\("execution-addr"\)/);
  const controller=read('src/canvas/utils/workspace-controller.tsx');
  assert.match(controller,/setSparqlExecutionAddr\(data.executionAddr \|\| ""\)/);
  assert.match(controller,/const failed = parseFctResponse\(rawResponse\)/);
  assert.match(controller,/setSparqlQuery\(failed.sparql \|\| ""\)/);
  assert.match(parser,/if \(error\) return \{ sparql: getText\("sparql"\), executionAddr/);
  const center=read('src/canvas/center/pane.tsx');
  assert.match(center,/executionAddr=\{querySourceFormat === "sparql" \? sparqlExecutionAddr/);
});

test('Status uses read-only ODS+remote operations while preserving provenance and proxy 401 diagnostics', () => {
  const route=read('src/app/proxy/api/fct/route.ts');
  // The legacy proxy handler is deliberately untouched so unrelated callers
  // and its 401 diagnostics have not been silently changed.
  assert.match(route,/const statusViewXml = cloneFctListStatusView\(bookmarkQueryXml\)/);
  assert.match(route,/queryPersonalSparql\(query, compiled.timeoutMs, request\)/);
  assert.match(route,/Upstream response body:/);
  assert.match(route,/SPARQL submitted by Maestro:/);
  const client=read('src/lib/fct-client.ts');
  // The final request identity routes the Status reads through the proxy
  // dispatch clock; it does not change their read-only SPARQL semantics.
  assert.match(client,/selectPersonal\(countQuery, ctx, signal, "status-facet-count",\s*"view",\s*\{tab:"shared",ribbon:"query"\}\)/);
  assert.match(client,/selectPersonal\(query, ctx, signal, "status-facet-personal",\s*"view",\s*\{tab:"shared",ribbon:"query"\}\)/);
  assert.match(client,/compileFctXmlToSparql\(fctQuery/);
  assert.match(client,/\"\/proxy\/api\/sparql\"/);
  assert.match(client,/fctListStatusClone\(liveXml, sourceAddr\)/);
  assert.match(client,/addr: sourceAddr/);
});


test('personal discovery Code Blocks use the shared Virtuoso editor Hydra mapping', () => {
  const query = 'SELECT * WHERE { GRAPH <urn:policies> { ?s ?p ?o } }';
  const endpoint = 'https://personal.example/sparql-auth';
  const metadata = { url:endpoint, editorUrl:endpoint,
    editorUrlParameters:{template:`${endpoint}{?qtxt}`,mappings:[
      {variable:'qtxt',property:'gttp://ggg.maestro.ecosys/ns/maestro#sparqlQuery',required:true},
    ]},
    urlParameters:{template:`${endpoint}{?default-graph-uri,query}`,mappings:[
      {variable:'default-graph-uri',property:'http://www.w3.org/ns/sparql-service-description#defaultGraph',required:false},
      {variable:'query',property:'gttp://ggg.maestro.ecosys/ns/maestro#sparqlQuery',required:true},
    ]},
  };
  const url = new URL(sparqlEditorUrl('urn:policies@https://personal.example/sparql-auth',query,metadata));
  assert.equal(url.pathname,'/sparql-auth');
  assert.equal(url.searchParams.get('qtxt'),query);
  assert.equal(url.searchParams.has('query'),false);
});

test('Wikidata Hydra metadata declares timeout and the shared builder resolves its Sheet source', () => {
  const main = read('graph/graphs/wikidata-url-parameters.ttl');
  const scholarly = read('graph/graphs/wikidata-scholarly-url-parameters.ttl');
  const builder = read('graph/builder/url/builder.ttl');
  const sparql = read('src/lib/personal-sparql.ts');
  for (const ttl of [main, scholarly]) {
    assert.match(ttl, /hydra:template "[^"]*\{\?timeout,default-graph-uri,query\}"/);
    assert.match(ttl, /hydra:variable "timeout"/);
    assert.match(ttl, /hydra:variable "query"/);
    assert.match(ttl, /hydra:property maestro:sparqlQuery/);
    assert.match(ttl, /maestro:urlParameterBuilder url:WikidataQueryTimeout/);
  }
  assert.match(builder, /maestro:source <urn:maestro:component:sheet:timeouts>/);
  assert.match(sparql, /buildGraphServerRequestUrl/);
  assert.match(sparql, /url\\.searchParams\\.set\\(mapping\\.variable, value\\)/);
  assert.match(read('src/lib/server-sparql-endpoint.ts'), /buildGraphServerRequestUrl\(input\.endpoint, input\.urlParameterTimeoutMs/);
});


test('Personal Facet discovery Execute Query uses the current personal graph context after a server switch', () => {
  const inspector = read('src/canvas/utils/query-inspector.tsx');
  assert.match(inspector, /const ctx = await personalContext\\(\\)/);
  assert.match(inspector, /selectPersonal\\(displayedCode,ctx,operation\\.signal,source,"view",executionScope\\)/);
  assert.doesNotMatch(inspector, /personalAddr !== displayedExecutionAddr/);
  assert.match(inspector, /Discovery tabs retain the server address from when the query was captured/);
});

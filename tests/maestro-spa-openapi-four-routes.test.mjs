import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const root=process.cwd();
const read=(name)=>readFileSync(join(root,name),'utf8');
const sha=(name)=>createHash('sha256').update(readFileSync(join(root,name))).digest('hex');
const protectedHashes={
  'fct':'965ece14499354bd5ad8281cb15918b4207d468b1fa47cbd20845b816d4c2330',
};
test('URI observations are recorded by the FCT proxy; service remains OpenAPI-only',()=>{
  assert.ok(!existsSync('src/app/proxy/api/observations/route.ts'));
  assert.ok(!existsSync('src/lib/uri-observation-service.ts'));
  assert.doesNotMatch(read('src/app/proxy/api/service/route.ts'),/recordUriObservations|processUriObservationBatch/);
  const fct = read('src/app/proxy/api/fct/route.ts');
  assert.match(fct, /recordUriObservations/);
  assert.match(fct, /recordFctUriObservations/);
  assert.match(fct, /compileFctXmlBase/);
  assert.ok(fct.includes('request.headers.get("x-maestro-language")'));
  assert.match(fct, /labelAcceptLanguage/);
});
test('/service handles only allowlisted OpenAPI operations',()=>{
  const route=read('src/app/proxy/api/service/route.ts');
  assert.match(route,/resolveOpenApiOperation/);
  assert.doesNotMatch(route,/dispatchMaestroService/);
  assert.match(route,/operation\.serviceKey/);
  assert.match(route,/pathParameters/);
  assert.doesNotMatch(route,/fetch\([^\n]*body\.url/);
});
test('URI observation collection has no browser queue or service operation',()=>{
  const browser=read('src/lib/uri-labels.ts');
  assert.doesNotMatch(browser,/observationQueue|flushUriObservations|recordUriObservations|sendBeacon/);
  assert.doesNotMatch(read('src/lib/openapi-registry.ts'),/uri-observations|recordUriObservations/);
  assert.doesNotMatch(read('src/app/proxy/api/service/route.ts'),/recordUriObservations|processUriObservationBatch/);
  assert.match(read('src/app/proxy/api/fct/route.ts'),/recordFctUriObservations/);
});
test('TLS certificate status is an OpenAPI operation on /service, not a standalone route',()=>{
  assert.equal(existsSync('src/app/proxy/api/tls-status/route.ts'),false);
  const registry=read('src/lib/openapi-registry.ts');
  const service=read('src/app/proxy/api/service/route.ts');
  const client=read('src/lib/graph-server-tls-state.ts');
  const helper=read('src/lib/graph-server-tls-status.ts');
  assert.match(registry,/operationId: "tlsStatus"/);
  assert.match(service,/operation\.operationId === "tlsStatus"/);
  assert.match(service,/checkGraphServerTlsStatus/);
  assert.match(client,/callOpenApiService[\s\S]*?"tlsStatus"/);
  assert.match(helper,/rejectUnauthorized: false/);
  assert.match(helper,/checkServerIdentity/);
  assert.match(helper,/timeout: 8000/);
});
test('three authenticated API routes remain; graph archives use the public file route',()=>{
  const target=['fct','service','sparql'].sort();
  const routes=readdirSync(join(root,'src/app/proxy/api'),{withFileTypes:true})
    .filter(entry=>entry.isDirectory()&&existsSync(join(root,'src/app/proxy/api',entry.name,'route.ts'))).map(entry=>entry.name).sort();
  assert.deepEqual(routes,target);
  assert.equal(existsSync(join(root,'src/app/graph/[...path]/route.ts')),true);
  const archiveRoute=read('src/app/graph/[...path]/route.ts');
  assert.match(archiveRoute,/GRAPH_SEED_SINKS/);
  assert.match(archiveRoute,/if-none-match/);
  assert.match(archiveRoute,/application\\/gzip/);
  assert.match(archiveRoute,/createHash\\(["']sha256["']\\)/);
  assert.match(archiveRoute,/public, no-cache, must-revalidate/);
  assert.equal(existsSync(join(root,'src/app/proxy/api/service/operations.ts')),false);
});
test('browser-side providers and OTC workflows no longer invoke Maestro RPC',()=>{
  const paths=['src/canvas/controllers/authentication.ts','src/canvas/tab/view/ribbon.tsx',
    'src/lib/client-otc-runner.ts','src/components/ai-elements/basic-chat.tsx',
    'src/canvas/utils/workspace-controller.tsx'];
  for(const path of paths){const code=read(path);assert.doesNotMatch(code,/\/proxy\/api\/forward|service\?service=maestro/,path);}
});
test('Record observation and Status RDF writes are proxy-owned typed operations',()=>{
  const client=read('src/lib/client-status-writes.ts');
  const personal=read('src/lib/client-personal-sparql.ts');
  const proxy=read('src/app/proxy/api/sparql/route.ts');
  assert.match(personal,/writePersonalObservationOperation/);
  assert.match(client,/writePersonalObservationOperation/);
  assert.doesNotMatch(client,/updatePersonal|selectPersonal|statusTransitionUpdate/);
  assert.ok(proxy.includes("body?.observationOperation"));
  assert.match(proxy,/statusTransitionUpdate/);
  assert.match(proxy,/recordLocatedPage/);
  assert.match(client,/bookmarkQueryXml|queryXml/);
});

test('SPARQL remains the same route, with bounded autocomplete priority for rank and timeout',()=>{
  const route=read('src/app/proxy/api/sparql/route.ts');
  assert.match(route,/requestClass === "autocomplete"/);
  assert.match(route,/LONG::IRI_RANK/);
  assert.match(route,/candidateLimits\[0\] > 10/);
  assert.match(route,/queryTimeoutMs \|\| 5000/);
});

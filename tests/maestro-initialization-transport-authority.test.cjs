"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const actorAuthority = require("./actor-query-authority-test-loader.cjs");
const initRun = (fn, signal = new AbortController().signal) => actorAuthority.runActorQuery("personal-initialization", signal, fn);

function compile(file, imports, globals = {}) {
  const source = readFileSync(file, "utf8");
  const js = ts.transpileModule(source, { fileName: file, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX,
  }}).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require(name) {
    assert.ok(name in imports, `Unexpected test import: ${name}`);
    return imports[name];
  }, AbortController, AbortSignal, Headers, DOMException, TextEncoder, ...globals }, { filename: file });
  return mod.exports;
}

function personalFixture(makeResponse, indexEnabled=false) {
  const session = { graphPrefix: "urn:personal", graphStore: "https://example.org/sparql-auth" };
  const ctx = { session, base: "urn:personal", addr: "urn:personal@https://example.org/sparql-auth" };
  const fetches = [];
  const observed = async () => ({ marker: "observed" });
  const view = async () => ({ marker: "view" });
  const guard=compile("src/lib/personal-update-graph-guard.ts",{"../constants":compile("src/constants.ts",{})});
  const tree=compile("src/lib/personal-graph-tree.ts",{"./rdf-iri":compile("src/lib/rdf-iri.ts",{})});
  const index=compile("src/lib/personal-graph-index.ts",{"../constants":compile("src/constants.ts",{}),"./personal-graph-tree":tree,"./personal-update-graph-guard":guard,"./constants/graphs":{GRAPH:{INDEX:"index"},resolveGraph:(_,base)=>base+"/index"}},{crypto:require("node:crypto").webcrypto,TextEncoder});
  const api = compile("src/lib/client-personal-sparql.ts", {
    "@/lib/personal-auth": { graphForPrefix: () => ctx.base, personalWriteEndpoint: () => session.graphStore, loadPersonalAuthSession: async () => session },
    "./app-lifecycle/actor-query-authority": actorAuthority,
    "./proxy-transport-observation": { observeProxyFetch: observed, observedUpstreamStatus: () => null },
    "@/lib/upstream-error": compile("src/lib/upstream-error.ts", {}),
    "@/lib/client-personal-request": { personalAuthenticatedFetch: async (active, url, init, transport) => {
      assert.equal(active, session);
      assert.equal(url, "/proxy/api/sparql");
      fetches.push({ init, transport });
      if (makeResponse) return makeResponse();
      return { ok: true, headers: new Headers(), text: async () => JSON.stringify({ results: { bindings: [] } }) };
    } },
    "@/lib/constants/graphs": { GRAPH: { STATUS: "status" }, resolveGraph: () => "urn:status" },
    "@/lib/personal-update-graph-guard": indexEnabled?guard:{ inspectPersonalUpdateGraphs: () => ({ graphs: [] }), personalUpdateLengthLimit: () => 2_000_000 },
    "@/lib/client-query-cache": { maestroQueryFetch: view },
    "./personal-sparql-health": {},
    "./personal-graph-index": index,
  });
  return { api, ctx, observed, view, fetches };
}

test("personal initialization owns explicitly abortable personal reads and writes, never a foreground view", async () => {
  const { api, ctx, observed, view, fetches } = personalFixture();
  const signal = new AbortController().signal;
  await initRun(async () => {
  await api.selectPersonal("SELECT ?s WHERE { ?s ?p ?o } LIMIT 1", ctx, signal, "client-kinds:loadMaestroKinds", "personal-initialization");
  assert.equal(fetches.at(-1).transport, observed);
  assert.equal(fetches.at(-1).init.signal, signal);
  assert.equal(JSON.parse(fetches.at(-1).init.body).personalRead, true);
  await api.updatePersonal("INSERT DATA { GRAPH <urn:g> { <urn:s> <urn:p> <urn:o> . } }", signal, undefined, "PersonalInitialization:TransportGuardTest", ctx.session, "personal-initialization");
  assert.equal(fetches.at(-1).transport, observed);
  assert.equal(JSON.parse(fetches.at(-1).init.body).personalWrite, true);
  }, signal);
  await api.selectPersonal("SELECT ?s WHERE { ?s ?p ?o } LIMIT 1", ctx, new AbortController().signal, "RegularFacet");
  assert.equal(fetches.at(-1).transport, view);
  await assert.rejects(api.selectPersonal("SELECT * WHERE {}", ctx, undefined, "client-kinds:loadMaestroKinds", "personal-initialization"), /XState cancellation signal/);
  await assert.rejects(api.selectPersonal("SELECT * WHERE {}", ctx, new AbortController().signal, "client-kinds:loadMaestroKinds", "personal-initialization"), /live XState invocation/);
  const canceled = new AbortController(); canceled.abort();
  await assert.rejects(api.selectPersonal("SELECT * WHERE {}", ctx, canceled.signal, "client-kinds:loadMaestroKinds", "personal-initialization"), { name: "AbortError" });
  assert.equal(fetches.length, 3);
});

test("every login initialization step is actor-owned, while ordinary personal reads stay foreground-gated", () => {
  const auth = readFileSync("src/canvas/controllers/authentication.ts", "utf8");
  const seed = readFileSync("src/lib/client-graph-seed.ts", "utf8");
  const sinks = readFileSync("src/lib/ods-briefcase-client.ts", "utf8");
  const bootstrap = readFileSync("src/lib/client-auth-bootstrap.ts", "utf8");
  const kinds = readFileSync("src/lib/client-kinds.ts", "utf8");
  const servers = readFileSync("src/lib/client-personal-graph-servers.ts", "utf8");
  const machines = readFileSync("src/lib/status-machine-client.ts", "utf8");
  assert.match(auth, /await provisionGraphSeedSinks\(session,attempt.signal\)/);
  assert.doesNotMatch(seed, /updatePersonal\(|INSERT DATA|DELETE DATA|seedPersonalGraphs/);
  assert.match(sinks, /selectPersonal\([\s\S]*?"personal-initialization"/);
  for (const expression of [
    /loadMaestroKinds\(attempt\.signal,"personal-initialization",\{apply:false\}\)/,
    /listPersonalGraphServers\(attempt\.signal,"personal-initialization"\)/,
  ]) assert.match(auth, expression);
  for(const source of [sinks, kinds, servers, machines])
    assert.match(source, /"personal-initialization"/, "Initialization authority is explicitly propagated");
  assert.doesNotMatch(auth, /loadClientStatusMachines\(|invalidateClientStatusMachines\(/);
  assert.match(bootstrap, /machineForTarget\(machines,target\)/);
  assert.match(bootstrap, /personalAuthenticatedFetch\(session,"\/proxy\/api\/sparql"/);
  assert.doesNotMatch(bootstrap, /maestroQueryFetch/);
  const personal = readFileSync("src/lib/client-personal-sparql.ts", "utf8");
  assert.match(personal, /authority:PersonalTransportAuthority="view"/);
  assert.match(personal, /requestSource\.includes\("graph-server-status-history"\) \? observeProxyFetch : maestroQueryFetch/);
});


test("failed seed read exposes the exact request, proxy response and upstream status without another request", async () => {
  const denial = "Personal SPARQL HTTP 401: Permission denied to https://example.org/dataspace/person/user";
  const suffix = "x".repeat(6000) + "END-OF-RESPONSE";
  const {api,ctx,fetches} = personalFixture(() => new Response(JSON.stringify({error:denial,details:suffix}),{
    status:401,statusText:"Unauthorized",headers:{"X-Maestro-Upstream-Status":"401","X-Maestro-Upstream-Source":"network","Content-Type":"application/json","WWW-Authenticate":"Digest nonce=secret-nonce","Set-Cookie":"private-cookie"}
  }));
  const query = "SELECT ?s WHERE { GRAPH <urn:personal/tensor> { ?s ?p ?o } }";
  await assert.rejects(initRun(signal=>api.selectPersonal(query,ctx,signal,"client-kinds:loadMaestroKinds","personal-initialization")),error=>{
    assert.ok(error.message.startsWith(denial));
    for(const expected of ["REQUEST","client-kinds:loadMaestroKinds","SPARQL SELECT/ASK",ctx.session.graphStore,ctx.base,query,"RESPONSE","HTTP 401 Unauthorized","X-Maestro-Upstream-Status: 401",suffix])assert.ok(error.message.includes(expected),expected);
    assert.doesNotMatch(error.message,/secret-nonce|private-cookie/);
    return true;
  });
  assert.equal(fetches.length,1);
  assert.equal(JSON.parse(fetches[0].init.body).query,query);
});

test("seed update shows the actual named graph and safely redacts echoed credentials",async()=>{
  const {api,ctx,fetches}=personalFixture(()=>new Response(JSON.stringify({error:'Permission denied; MaestroDigest private-carrier',details:'Digest username="u", nonce="private-nonce", response="private-response"',ha1:'private-ha1',cookie:'private-cookie',upstream:{endpoint:'https://example.org/sparql-auth',requestBody:'INSERT DATA { GRAPH <urn:g> { <urn:s> <urn:p> <urn:o> . } }',requestHeaders:{'Content-Type':'application/sparql-update'},status:401,responseBody:'[REDACTED]'}}),{status:401}));
  const update="INSERT DATA { GRAPH <urn:personal/tensor> { <urn:s> <urn:p> <urn:o> . } }";
  await assert.rejects(initRun(signal=>api.updatePersonal(update,signal,undefined,"PersonalInitialization:TransportGuardTest",ctx.session,"personal-initialization")),error=>{
    assert.ok(error.message.includes(update));assert.ok(error.message.includes("SPARQL UPDATE"));
    assert.ok(error.message.includes("application/sparql-update"));assert.ok(error.message.includes("[REDACTED]"));
    assert.doesNotMatch(error.message,/private-(?:carrier|nonce|response|ha1|cookie)/);return true;
  });
  assert.equal(fetches.length,1);assert.equal(JSON.parse(fetches[0].init.body).update,update);
});

test("ordinary personal errors and proxy-only errors remain distinct",async()=>{
  const denial="No valid restored personal user session.";
  const {api,ctx,fetches}=personalFixture(()=>new Response(JSON.stringify({error:denial}),{status:401}));
  const signal=new AbortController().signal;
  await assert.rejects(api.selectPersonal("SELECT * WHERE {}",ctx,signal,"OrdinaryFacet"),{message:denial});
  await assert.rejects(initRun(owned=>api.selectPersonal("SELECT * WHERE {}",ctx,owned,"client-kinds:loadMaestroKinds","personal-initialization"),signal),error=>{
    assert.ok(error.message.includes("Maestro proxy HTTP 401"));assert.doesNotMatch(error.message,/X-Maestro-Upstream-Status:/);return true;
  });
  assert.equal(fetches.length,2);
});

test("seed error is exposed in the existing account popover and inline toast avoids rendering the full SPARQL",()=>{
  const appbar=readFileSync("src/canvas/top/appbar-pane.tsx","utf8");
  const toast=readFileSync("src/components/ui/toast.tsx","utf8");
  const auth=readFileSync("src/canvas/controllers/authentication.ts","utf8");
  assert.match(appbar,/<ErrorDetails error=\{workspace\.accessCapabilities\.policyError \|\| "No initialization error details available\."\} verbatim/);
  assert.match(appbar,/onClick=\{\(\) => void handleRetryPersonalInitialization\(\)\}/);
  assert.ok(toast.includes('item.description.includes("\\n\\nREQUEST\\n")'));
  assert.match(auth,/RDF Sink provisioning:/);
});

function schedulerFixture() {
  let client = "browser";
  const scheduler=compile("src/lib/graph-server-query-scheduler.ts", {
    "./maestro-proxy-client-preferences": {currentProxyClient:()=>client,getProxyClientPreferences:()=>({lightPerServer:1,heavyPerServer:1})},
    "./proxy-query-events": {proxyQueuePositionNotifier:()=>undefined},
  });
  return {...scheduler, asClient: id=>{client=id;}};
}
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const tick=()=>new Promise(r=>setImmediate(r));

test("initialization outranks autocomplete and counts and has a bounded extra slot per browser",async()=>{
  const f=schedulerFixture(), endpoint="https://example.test/sparql-auth", normal=deferred(), first=deferred(), order=[];
  const schedule=(p,run,signal)=>f.scheduleMaestroQuery(endpoint,p,signal,run,f.weightMaestroQuery("SELECT (COUNT(*) AS ?n) WHERE {}",p));
  assert.equal(f.weightMaestroQuery("SELECT COUNT(*) WHERE {}","initialization"),"light");
  const busy=schedule("interactive",async()=>{order.push("ordinary");await normal.promise;});
  const count=schedule("count",async()=>{order.push("count");});
  const auto=schedule("autocomplete",async()=>{order.push("auto");});
  const vip=schedule("initialization",async()=>{order.push("vip1");await first.promise;});
  const vip2=schedule("initialization",async()=>{order.push("vip2");});
  const cancel=new AbortController();const never=schedule("initialization",async()=>{assert.fail("cancelled VIP dispatched");},cancel.signal);
  assert.deepEqual(order,["ordinary","vip1"]);
  cancel.abort();await assert.rejects(never,{name:"AbortError"});
  first.resolve();await Promise.all([vip,vip2]);assert.deepEqual(order,["ordinary","vip1","vip2"]);
  normal.resolve();await Promise.all([busy,count,auto]);assert.deepEqual(order,["ordinary","vip1","vip2","auto","count"]);
});

test("ordinary multi-client work cannot fill the reserved endpoint slot or exceed the hard ceiling",async()=>{
  const f=schedulerFixture(), endpoint="https://example.test/sparql-auth", release=deferred(), started=[];
  const tasks=[];for(let i=0;i<24;i++){f.asClient(`client${i}`);tasks.push(f.scheduleMaestroQuery(endpoint,"interactive",undefined,async()=>{started.push(i);await release.promise;}));}
  assert.equal(started.length,23);
  f.asClient("vip");const vip=deferred();const init=f.scheduleMaestroQuery(endpoint,"initialization",undefined,async()=>{started.push("vip");await vip.promise;});
  assert.equal(started.length,24);assert.equal(started.at(-1),"vip");
  f.asClient("second");const init2=f.scheduleMaestroQuery(endpoint,"initialization",undefined,async()=>{started.push("vip2");});
  assert.equal(started.length,24);vip.resolve();await Promise.all([init,init2]);assert.equal(started.at(-1),"vip2");
  release.resolve();await Promise.all(tasks);assert.ok(started.includes(23));
});

// FIFO shared/exclusive Web Locks model. Tests the actual production lock
// orchestration, not browser scheduling or native Web Locks implementation.
function fakeLocks() {
  const names=new Map();
  const state=name=>{if(!names.has(name))names.set(name,{held:[],pending:[]});return names.get(name);};
  function pump(s){
    while(s.pending.length){
      const job=s.pending[0];if(s.held.some(x=>x.mode==="exclusive") || (job.mode==="exclusive" && s.held.length))return;
      s.pending.shift();job.signal?.removeEventListener("abort",job.cancel);s.held.push(job);
      Promise.resolve().then(()=>job.fn({mode:job.mode})).then(job.resolve,job.reject).finally(()=>{s.held.splice(s.held.indexOf(job),1);pump(s);});
    }
  }
  return {request(name,options,fn){const s=state(name),mode=options.mode??"exclusive",signal=options.signal;
    if(signal?.aborted)return Promise.reject(signal.reason);
    if(options.ifAvailable && (s.pending.length || s.held.some(x=>x.mode==="exclusive") || (mode==="exclusive" && s.held.length)))return Promise.resolve().then(()=>fn(null));
    return new Promise((resolve,reject)=>{const job={mode,signal,fn,resolve,reject,cancel:()=>{s.pending.splice(s.pending.indexOf(job),1);reject(signal.reason);pump(s);}};signal?.addEventListener("abort",job.cancel,{once:true});s.pending.push(job);pump(s);});
  }};
}
function lockFixture(){return compile("src/lib/client-digest-session.ts",{
  "./maestro-client-logging":{browserLog:{warn(){}}},
  "./app-lifecycle/actor-query-authority":actorAuthority,"@/lib/sparql-request-attribution":{},"./digest-session-record":{},
  "./initialization-query-observation": compile("src/lib/initialization-query-observation.ts", {"./app-lifecycle/actor-query-authority":actorAuthority,"./client-query-events":{}}),
},{navigator:{locks:fakeLocks()}});}

test("initialization owns the Digest gate across multiple writes; existing request drains, queued work cannot interleave",async()=>{
  const f=lockFixture(),order=[],first=deferred(),pause=deferred();const signal=()=>new AbortController().signal;
  const active=f.withPersonalDigestRequestLock(signal(),async()=>{order.push("ordinary1");await first.promise;});
  await tick();assert.deepEqual(order,["ordinary1"]);
  const later=f.withPersonalDigestRequestLock(signal(),async()=>{order.push("ordinary2");});
  const init=initRun(s=>f.withSessionInitializationLock(s,async()=>{
    await f.withPersonalDigestRequestLock(s,async()=>{order.push("seed1");});await pause.promise;
    await f.withPersonalDigestRequestLock(s,async()=>{order.push("seed2");});
  }));
  const cancelled=new AbortController();const never=f.withPersonalDigestRequestLock(cancelled.signal,async()=>assert.fail("cancelled personal request dispatched"));const failed=assert.rejects(never,{name:"AbortError"});
  first.resolve();await active;await tick();assert.deepEqual(order,["ordinary1","seed1"]);
  cancelled.abort();await failed;pause.resolve();await Promise.all([init,later]);assert.deepEqual(order,["ordinary1","seed1","seed2","ordinary2"]);
});

test("actor priority survives derived signals, expires on cancellation or completion, and never follows debug labels",async()=>{
  const {initializationPriorityHeaders,inheritActorQueryAuthority}=actorAuthority;
  const unowned=new AbortController();assert.equal(Object.keys(initializationPriorityHeaders(unowned.signal)).length,0);
  let derived;
  await initRun(async s=>{derived=AbortSignal.any([s,unowned.signal]);inheritActorQueryAuthority(s,derived);assert.equal(initializationPriorityHeaders(derived)["x-maestro-query-priority"],"initialization");});
  assert.throws(()=>initializationPriorityHeaders(derived),{name:"AbortError"});
  const cancel=new AbortController();await assert.rejects(initRun(async s=>{cancel.abort();assert.throws(()=>initializationPriorityHeaders(s),{name:"AbortError"});},cancel.signal),{name:"AbortError"});
  const proxy=readFileSync("src/app/proxy/api/sparql/route.ts","utf8");
  assert.match(proxy,/request\.signal,"initialization",true,request/);
  assert.match(proxy,/request\.signal,priority,true,request,authorization/);
  assert.match(proxy,/request\.signal,priority,true,request,retry/);
  const client=readFileSync("src/lib/client-personal-request.ts","utf8");assert.match(client,/headers\.delete\("x-maestro-query-priority"\)/);
  assert.match(readFileSync("src/lib/client-auth-bootstrap.ts","utf8"),/inheritActorQueryAuthority\(signal,requestSignal\)/);
});

test("seed incomplete upstream response remains visible, with SQL state and actual response body",async()=>{
 const {api,ctx,fetches}=personalFixture(()=>new Response(JSON.stringify({error:"Incomplete personal SPARQL result.",incomplete:true,upstream:{endpoint:ctx.session.graphStore,method:"POST",requestBody:"query=SELECT",status:400,statusText:"Bad Request",responseHeaders:{"x-sql-state":"S1TAT"},responseBody:"S1TAT: upstream interrupted"}}),{status:502,headers:{"X-Maestro-Upstream-Status":"400","X-Maestro-Incomplete":"true","X-Maestro-Upstream-SQL-State":"S1TAT"}}));
 await assert.rejects(initRun(signal=>api.selectPersonal("SELECT * WHERE {}",ctx,signal,"client-kinds:loadMaestroKinds","personal-initialization")),err=>{
 assert.match(err.message,/HTTP 400 Bad Request/);assert.match(err.message,/S1TAT: upstream interrupted/);assert.match(err.message,/X-Maestro-Incomplete: true/);assert.match(err.message,/X-Maestro-Upstream-SQL-State: S1TAT/);return true;});
 assert.equal(fetches.length,1);
});


test("Graph Manager validation failure retains the successful response and exact query without replay",async()=>{
 const query="SELECT (COUNT(DISTINCT ?g) AS ?n) WHERE { GRAPH ?g { ?s ?p ?o . } }";
 const upstreamBody=JSON.stringify({head:{vars:["n"]},results:{bindings:[{}]}});
 const {api,ctx,fetches,view}=personalFixture(()=>new Response(JSON.stringify({results:{bindings:[{}]},upstream:{endpoint:"https://example.org/sparql-auth",method:"POST",requestBody:new URLSearchParams({query}).toString(),status:200,statusText:"OK",responseHeaders:{"content-type":"application/sparql-results+json"},responseBody:upstreamBody}}),{status:200,headers:{"X-Maestro-Upstream-Status":"200","Set-Cookie":"private-cookie"}}));
 const signal=new AbortController().signal,scope={tab:"view",ribbon:"perspectives:graph-manager"};
 await assert.rejects(api.selectPersonal(query,ctx,signal,"GraphManager","view",scope,rows=>{assert.equal(rows.length,1);throw new Error("Missing graph count witness.");}),error=>{
  for(const part of ["Missing graph count witness.",query,"UPSTREAM RESPONSE","HTTP 200 OK",upstreamBody,"X-Maestro-Upstream-Status: 200"])assert.ok(error.message.includes(part),part);
  assert.doesNotMatch(error.message,/private-cookie/);return true;
 });assert.equal(fetches.length,1);assert.equal(fetches[0].transport,view);assert.equal(fetches[0].init.headers["x-maestro-view-ribbon"],scope.ribbon);
 const proxy=readFileSync("src/app/proxy/api/sparql/route.ts","utf8");assert.match(proxy,/inventoryOperation && !seedOperation && seedParsed && \(response.ok \|\| incomplete\)/);assert.match(proxy,/\.\.\.seedParsed,incomplete,upstream/);
});
test("Graph Manager HTTP failure and incomplete response are diagnostic, never validated as complete",async()=>{
 for(const [status,incomplete] of [[403,false],[200,true]]){
  const {api,ctx,fetches}=personalFixture(()=>new Response(JSON.stringify({error:"upstream denied",incomplete,results:{bindings:[]}}),{status}));
  await assert.rejects(api.selectPersonal("SELECT * WHERE {}",ctx,new AbortController().signal,"GraphManager","view",undefined,()=>assert.fail("invalid response reached validation")),error=>{assert.match(error.message,/REQUEST/);assert.match(error.message,/RESPONSE/);return true;});assert.equal(fetches.length,1);
 }
 const {api,ctx,fetches}=personalFixture(()=>new Response(JSON.stringify({error:"cannot drop graph"}),{status:403}));
 await assert.rejects(api.updatePersonal("DROP GRAPH <urn:personal/tensor/r/a>",new AbortController().signal,undefined,"GraphManager",ctx.session,"view",undefined,true),error=>{assert.match(error.message,/DROP GRAPH <urn:personal\/tensor\/r\/a>/);assert.match(error.message,/cannot drop graph/);return true;});assert.equal(fetches.length,1);
});

 test("personal graph write maintenance uses same owner, excludes index recursion and verifies silent deletion",async()=>{
  const scope={tab:"view",ribbon:"perspectives:graph-manager"},signal=new AbortController().signal;
  let count=0;const f=personalFixture(()=>{count++;return new Response(JSON.stringify(count===4?{results:{bindings:[{n:{type:"literal",value:"0"}}]}}:{}),{status:200});},true);
  await f.api.updatePersonal("INSERT DATA { GRAPH <urn:personal/custom> { <urn:s> <urn:p> <urn:o> } }",signal,undefined,"GraphManager",f.ctx.session,"view",scope);
  assert.equal(f.fetches.length,2);assert.match(JSON.parse(f.fetches[1].init.body).update,/GRAPH <urn:personal\/index>/);assert.equal(f.fetches[1].init.signal,signal);
  await f.api.updatePersonal("DROP SILENT GRAPH <urn:personal/custom>",signal,undefined,"GraphManager",f.ctx.session,"view",scope);
  assert.equal(f.fetches.length,5);assert.match(JSON.parse(f.fetches[3].init.body).query,/GRAPH <urn:personal\/custom>/);assert.match(JSON.parse(f.fetches[4].init.body).update,/sparql-service-description#namedGraph/);
  await f.api.updatePersonal("INSERT DATA { GRAPH <urn:personal/index> { <urn:s> <urn:p> <urn:o> } }",signal,undefined,"GraphManager",f.ctx.session,"view",scope);assert.equal(f.fetches.length,6);
 });
 test("silent deletion with remaining triples never unregisters the graph",async()=>{
  let count=0;const f=personalFixture(()=>{count++;return new Response(JSON.stringify(count===2?{results:{bindings:[{n:{type:"literal",value:"3"}}]}}:{}),{status:200});},true);
  await assert.rejects(f.api.updatePersonal("DROP SILENT GRAPH <urn:personal/custom>",new AbortController().signal,undefined,"GraphManager",f.ctx.session,"view",{tab:"view",ribbon:"perspectives:graph-manager"}),/Could not verify/);assert.equal(f.fetches.length,2);
 });

test('Graph Manager personal-server ASK requires a complete boolean and exact foreground scope',async()=>{
 const scope={tab:'view',ribbon:'perspectives:graph-manager'},signal=new AbortController().signal;
 for(const value of [true,false]){const f=personalFixture(()=>new Response(JSON.stringify({boolean:value}),{status:200}));assert.equal(await f.api.askPersonal('ASK WHERE {}',f.ctx,signal,'GraphManager:PersonalServer',scope),value);assert.equal(f.fetches.length,1);const init=f.fetches[0].init;assert.equal(init.headers['x-maestro-view-ribbon'],scope.ribbon);assert.equal(init.headers['x-maestro-component-retry'],'1');assert.equal(JSON.parse(init.body).personalRead,true);}
 for(const response of [{boolean:'true'},{boolean:true,incomplete:true},{}]){const f=personalFixture(()=>new Response(JSON.stringify(response),{status:200}));await assert.rejects(f.api.askPersonal('ASK WHERE {}',f.ctx,signal,'GraphManager:PersonalServer',scope),/boolean|incomplete/);}
});

 test("browser transport shares the managed UTF-8 update limit for insertion and deletion", async()=>{
  const f=personalFixture(undefined,true),max=compile("src/constants.ts",{}).SPARQL_UPDATE_MAX_BYTES;
  for(const verb of ["INSERT","DELETE"]){
    const q=`${verb} DATA { GRAPH <urn:personal/index> { <urn:s> <urn:p> "${"é漢".repeat(42000)}" . } }`;
    await initRun(signal=>f.api.updatePersonal(q,signal,undefined,"PersonalInitialization:TransportGuardTest",f.ctx.session,"personal-initialization"));
    assert.equal(JSON.parse(f.fetches.at(-1).init.body).update,q);
    const count=f.fetches.length;
    const oversized=q.replace("é漢".repeat(42000),"漢".repeat(Math.ceil(max/3)));
    await assert.rejects(initRun(signal=>f.api.updatePersonal(oversized,signal,undefined,"PersonalInitialization:TransportGuardTest",f.ctx.session,"personal-initialization")),/UTF-8 bytes/);
    assert.equal(f.fetches.length,count);
  }
 });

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
  }, AbortController, AbortSignal, Headers, DOMException, ...globals }, { filename: file });
  return mod.exports;
}

function personalFixture(makeResponse) {
  const session = { graphPrefix: "urn:personal", graphStore: "https://example.org/sparql-auth" };
  const ctx = { session, base: "urn:personal", addr: "urn:personal@https://example.org/sparql-auth" };
  const fetches = [];
  const observed = async () => ({ marker: "observed" });
  const view = async () => ({ marker: "view" });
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
    "@/lib/personal-update-graph-guard": { inspectPersonalUpdateGraphs: () => ({ graphs: [] }), personalUpdateLengthLimit: () => 2_000_000 },
    "@/lib/client-query-cache": { maestroQueryFetch: view },
    "./personal-sparql-health": {},
  });
  return { api, ctx, observed, view, fetches };
}

test("personal initialization owns explicitly abortable graph seed reads and writes, never a foreground view", async () => {
  const { api, ctx, observed, view, fetches } = personalFixture();
  const signal = new AbortController().signal;
  await initRun(async () => {
  await api.selectPersonal("SELECT ?s WHERE { ?s ?p ?o } LIMIT 1", ctx, signal, "GraphSeed:CheckDigests", "personal-initialization");
  assert.equal(fetches.at(-1).transport, observed);
  assert.equal(fetches.at(-1).init.signal, signal);
  assert.equal(JSON.parse(fetches.at(-1).init.body).personalRead, true);
  await api.updatePersonal("INSERT DATA { GRAPH <urn:g> { <urn:s> <urn:p> <urn:o> . } }", signal, undefined, "GraphSeed:Synchronize", ctx.session, "personal-initialization");
  assert.equal(fetches.at(-1).transport, observed);
  assert.equal(JSON.parse(fetches.at(-1).init.body).personalWrite, true);
  }, signal);
  await api.selectPersonal("SELECT ?s WHERE { ?s ?p ?o } LIMIT 1", ctx, new AbortController().signal, "RegularFacet");
  assert.equal(fetches.at(-1).transport, view);
  await assert.rejects(api.selectPersonal("SELECT * WHERE {}", ctx, undefined, "GraphSeed:CheckDigests", "personal-initialization"), /XState cancellation signal/);
  await assert.rejects(api.selectPersonal("SELECT * WHERE {}", ctx, new AbortController().signal, "GraphSeed:CheckDigests", "personal-initialization"), /live XState invocation/);
  const canceled = new AbortController(); canceled.abort();
  await assert.rejects(api.selectPersonal("SELECT * WHERE {}", ctx, canceled.signal, "GraphSeed:CheckDigests", "personal-initialization"), { name: "AbortError" });
  assert.equal(fetches.length, 3);
});

test("every login initialization step is actor-owned, while ordinary personal reads stay foreground-gated", () => {
  const auth = readFileSync("src/canvas/controllers/authentication.ts", "utf8");
  const seed = readFileSync("src/lib/client-graph-seed.ts", "utf8");
  const bootstrap = readFileSync("src/lib/client-auth-bootstrap.ts", "utf8");
  const kinds = readFileSync("src/lib/client-kinds.ts", "utf8");
  const servers = readFileSync("src/lib/client-personal-graph-servers.ts", "utf8");
  const machines = readFileSync("src/lib/status-machine-client.ts", "utf8");
  assert.match(auth, /seedPersonalGraphs\(attempt\.signal,plan,bindings\)/);
  for (const expression of [
    /loadMaestroKinds\(attempt\.signal,"personal-initialization"\)/,
    /listPersonalGraphServers\(attempt\.signal,"personal-initialization"\)/,
  ]) assert.match(auth, expression);
  for(const source of [seed, kinds, servers, machines])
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
  await assert.rejects(initRun(signal=>api.selectPersonal(query,ctx,signal,"GraphSeed:CheckDigests","personal-initialization")),error=>{
    assert.ok(error.message.startsWith(denial));
    for(const expected of ["REQUEST","GraphSeed:CheckDigests","SPARQL SELECT/ASK",ctx.session.graphStore,ctx.base,query,"RESPONSE","HTTP 401 Unauthorized","X-Maestro-Upstream-Status: 401",suffix])assert.ok(error.message.includes(expected),expected);
    assert.doesNotMatch(error.message,/secret-nonce|private-cookie/);
    return true;
  });
  assert.equal(fetches.length,1);
  assert.equal(JSON.parse(fetches[0].init.body).query,query);
});

test("seed update shows the actual named graph and safely redacts echoed credentials",async()=>{
  const {api,ctx,fetches}=personalFixture(()=>new Response(JSON.stringify({error:'Permission denied; MaestroDigest private-carrier',details:'Digest username="u", nonce="private-nonce", response="private-response"',ha1:'private-ha1',cookie:'private-cookie',upstream:{endpoint:'https://example.org/sparql-auth',requestBody:'INSERT DATA { GRAPH <urn:g> { <urn:s> <urn:p> <urn:o> . } }',requestHeaders:{'Content-Type':'application/sparql-update'},status:401,responseBody:'[REDACTED]'}}),{status:401}));
  const update="INSERT DATA { GRAPH <urn:personal/tensor> { <urn:s> <urn:p> <urn:o> . } }";
  await assert.rejects(initRun(signal=>api.updatePersonal(update,signal,undefined,"GraphSeed:Synchronize",ctx.session,"personal-initialization")),error=>{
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
  await assert.rejects(initRun(owned=>api.selectPersonal("SELECT * WHERE {}",ctx,owned,"GraphSeed:CheckDigests","personal-initialization"),signal),error=>{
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
  assert.match(auth,/Graph seed: \$\{error instanceof Error\?error.message:String\(error\)\}/);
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
 await assert.rejects(initRun(signal=>api.selectPersonal("SELECT * WHERE {}",ctx,signal,"GraphSeed:ReadDefinitions","personal-initialization")),err=>{
 assert.match(err.message,/HTTP 400 Bad Request/);assert.match(err.message,/S1TAT: upstream interrupted/);assert.match(err.message,/X-Maestro-Incomplete: true/);assert.match(err.message,/X-Maestro-Upstream-SQL-State: S1TAT/);return true;});
 assert.equal(fetches.length,1);
});

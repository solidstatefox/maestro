const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const read=x=>fs.readFileSync(x,'utf8');

test('retry keeps the existing Digest carrier; only explicit session change can disconnect it',()=>{
  const src=read('src/canvas/controllers/authentication.ts');
  const retry=src.slice(src.indexOf('handleRetryPersonalInitialization:'),src.indexOf('type AuthenticationLifecycleDependencies'));
  assert.match(retry,/personalInitialization\.run\(`retry/);
  assert.doesNotMatch(retry,/disconnectDigestSession\(|setAuthSession\(null\)|resetMaestroKinds\(/);
  const lifecycle=src.slice(src.indexOf('export function useAuthenticationSessionLifecycle'));
  assert.match(lifecycle,/controller\.deferStop\(\)/);
  assert.match(lifecycle,/active\.matches\("running"\).*active\.context\.request\?\.purpose==="restore"/);
  assert.doesNotMatch(lifecycle,/unsubscribe\(\);controller\.stop\(\);disconnectDigestSession\(\)/);
});

test('the invoking XState actor restores local cache before RDF Sink provisioning and policy reconciliation',()=>{
  const src=read('src/canvas/controllers/authentication.ts');
  assert.ok(src.indexOf('provisionGraphSeedSinks(session,attempt.signal)')<src.indexOf('const refreshedKinds=await loadMaestroKinds('));
  assert.ok(src.indexOf('seedState.failedSinks.find(sink=>sink.archive==="shacl/policies.tar.gz")')<src.indexOf('const refreshedKinds=await loadMaestroKinds('));
  assert.doesNotMatch(src,/invalidateClientStatusMachines\(|loadClientStatusMachines\(/);
  assert.ok(src.indexOf('hydrateAuthBootstrap(session,saved.snapshot.bindings')<src.indexOf('deps.setPersonalPoliciesReady(true)'));
  assert.ok(src.indexOf('deps.setPersonalPoliciesReady(true)')>src.indexOf('const refreshedKinds=await loadMaestroKinds('));
  assert.ok(src.indexOf('await commitSessionSnapshot')<src.indexOf('markAuthBootstrapVerified(session)'));
  assert.ok(src.indexOf('markAuthBootstrapVerified(session)')<src.indexOf('deps.setPersonalPoliciesReady(true)'));
  assert.match(src,/if\(closeLoginDialog\)deps\.setLoginDialogOpen\(false\)/);
  assert.match(src,/digestRows\(completeBindings\)/);
  assert.match(src,/saved\.snapshot\?\.listDigests/);
  assert.match(src,/provisionGraphSeedSinks\(session,attempt.signal\)/);
  assert.match(src,/SHACL policies seed provisioning failed/);
  assert.doesNotMatch(src,/preparePersonalSeed|seedPersonalGraphs|checkOpenApiSeedManifest/);
  const bootstrap=read('src/lib/client-auth-bootstrap.ts');
  for(const target of ['Resource','Provider','ClassPolicy','CurationProvider']) assert.match(bootstrap,new RegExp(target));
  assert.match(bootstrap,/machineForTarget\(machines,target\)/);
  assert.match(bootstrap,/hydrateAuthBootstrap\(session,parsed.results.bindings\)/);
  const access=read('src/canvas/diagnostics/use-maestro-access.ts');
  assert.doesNotMatch(access,/loadClientStatusMachines\(/);
  assert.match(access,/initializationSnapshot\.context/);
  assert.match(read('src/lib/app-lifecycle/personal-initialization-machine.ts'),/fromPromise\(/);
  assert.ok(!fs.existsSync('src/lib/personal-initialization.ts'));
});

test('React observations are post-commit and cancellation still remains explicit',()=>{
  const src=read('src/canvas/diagnostics/use-maestro-operations.ts');
  assert.match(src,/useEffect\(\(\) => \{\s*controller\.send\(\{ type: "GRAPH_OBSERVED"/);
  assert.match(src,/useLayoutEffect\(\(\) => \{\s*controller\.start\(\)/);
  assert.match(read('src/canvas/utils/workspace-controller.tsx'),/operations\.controller\.send\(\{ type: "GLOBAL_CANCEL" \}\)/);
});

test('new TypeScript modules parse',()=>{
  for(const path of ['src/lib/app-lifecycle/personal-initialization-machine.ts','src/canvas/controllers/authentication.ts',
    'src/canvas/diagnostics/use-maestro-access.ts','src/lib/app-lifecycle/access.ts','src/canvas/utils/workspace-controller.tsx',
    'src/canvas/top/appbar-pane.tsx']){
    const code=read(path);const ast=ts.createSourceFile(path,code,ts.ScriptTarget.Latest,true,path.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
    assert.equal(ast.parseDiagnostics.length,0,`${path}: ${ast.parseDiagnostics.map(x=>x.messageText).join(', ')}`);
  }
});

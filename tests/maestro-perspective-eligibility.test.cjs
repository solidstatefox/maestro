const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const ts=require('typescript');
const exportsObject={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/app-lifecycle/perspective-eligibility.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsObject});
const {emptyPerspectiveEligibility,reconcilePerspectiveEligibility:reconcile,perspectiveImplementationKey:key,perspectiveDiscoveryScope}=exportsObject;
const p={uri:'urn:p',label:'P',template:'urn:t',stylesheet:'<x/>',matchedClass:'urn:class'},q={...p,uri:'urn:q'};
const ids=r=>Array.from(r.items,p=>p.uri);const input=(overrides={})=>({scope:'query/session/policy/history',authorizedContext:true,current:true,phase:'ready',items:[p,q],...overrides});
test('only confirmed contextual discovery publishes ribbon providers',()=>{let state=emptyPerspectiveEligibility();state=reconcile(state,input({phase:'loading'}));assert.deepEqual(ids(state),[]);state=reconcile(state,input());assert.deepEqual(ids(state),['urn:p','urn:q']);});
test('same authority rediscovery preserves button order and the executable identity',()=>{let state=reconcile(emptyPerspectiveEligibility(),input());state=reconcile(state,input({current:false,phase:'loading',items:[]}));assert.deepEqual(ids(state),['urn:p','urn:q']);state=reconcile(state,input({items:[q,{...p,label:'New',matchedClass:'urn:new'}]}));assert.deepEqual(ids(state),['urn:p','urn:q']);assert.equal(key(p),key(state.items[0]));assert.notEqual(key(p),key({...p,stylesheet:'<different/>'}));});
test('partial positive discovery keeps confirmed successes and removes unconfirmed providers',()=>{let state=reconcile(emptyPerspectiveEligibility(),input());state=reconcile(state,input({phase:'partial',items:[q]}));assert.deepEqual(ids(state),['urn:q']);state=reconcile(state,input({phase:'failed',items:[]}));assert.deepEqual(ids(state),[]);});
test('different scope, lost authorization and definitive negative results cannot carry over eligibility',()=>{const state=reconcile(emptyPerspectiveEligibility(),input());assert.deepEqual(ids(reconcile(state,input({scope:'different',phase:'loading'}))),[]);assert.deepEqual(ids(reconcile(state,input({authorizedContext:false}))),[]);assert.deepEqual(ids(reconcile(state,input({items:[]}))),[]);assert.equal(perspectiveDiscoveryScope(JSON.stringify(['scope','evidence'])),'scope');assert.equal(perspectiveDiscoveryScope('invalid'),'');});
test('ribbon and host use the authoritative projection and separate facet updates',()=>{const w=fs.readFileSync('src/canvas/utils/workspace-controller.tsx','utf8');assert.match(w,/const ribbonViews = discoveredViews/);assert.match(w,/selectEligiblePerspectives\(viewActorSnapshot,perspectiveScope\)/);assert.doesNotMatch(w,/retainedSelectedViewRef/);assert.match(w,/recordPerspectiveOffers = perspectiveActive \? discoveredViews/);const h=fs.readFileSync('src/components/ui/maestro-provider-host.tsx','utf8');assert.match(h,/updateProviderFacetValues\(lease,facetValues\)/);assert.doesNotMatch(h,/\}, \[providerUri[^\n]*, facetValues,/);});

// Inspect the real Pick contract, not a duplicate interface or an any cast.
test('Record pane exposes the typed passive Perspective offers through its workspace contract',()=>{
  const source=path=>ts.createSourceFile(path,fs.readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true);
  const interfaces=source('src/canvas/controllers/workspace-interfaces.ts');
  const declaration=interfaces.statements.find(node=>ts.isTypeAliasDeclaration(node)&&node.name.text==='RecordPaneWorkspace');
  assert.ok(declaration&&ts.isTypeReferenceNode(declaration.type));
  assert.equal(declaration.type.typeName.getText(interfaces),'Pick');
  const [owner,keys]=declaration.type.typeArguments;
  assert.equal(owner.getText(interfaces),'WorkspaceController');
  assert.ok(ts.isUnionTypeNode(keys));
  assert.ok(keys.types.some(node=>ts.isLiteralTypeNode(node)&&ts.isStringLiteral(node.literal)&&node.literal.text==='recordPerspectiveOffers'));
  const controller=fs.readFileSync('src/canvas/utils/workspace-controller.tsx','utf8');
  assert.match(controller,/\bribbonViews,\s*recordPerspectiveOffers,/);
  const adapter=fs.readFileSync('src/canvas/controllers/record-session-controller.tsx','utf8');
  assert.match(adapter,/const workspace: RecordPaneWorkspace = \{\s*\.\.\.browse,/);
});
test('execution capability changes invalidate the admitted implementation identity',()=>{
 assert.notEqual(key(p),key({...p,execution:'provider-host'}));
});

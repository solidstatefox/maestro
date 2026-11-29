import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {decodeProviderFurniture, FURNITURE_NS, ProviderFurnitureChannel, validateProviderResults} from "../src/lib/provider-workspace-furniture";
const rows = [0,1,2,3,4].map(i=>({uri:`urn:result:${i}`,title:`Result ${i}`,score:1-i/4,color:"#123abc"}));
const read=(name:string)=>readFileSync(name,"utf8");
test("ordinary layout is unchanged; unsupported furniture is not silently substituted",()=>{
  assert.equal(decodeProviderFurniture("","",""),undefined);
  assert.equal(decodeProviderFurniture(FURNITURE_NS+"ThreePaneLayout",FURNITURE_NS+"ResultsPane",FURNITURE_NS+"ProviderPane"),"results-and-provider");
  assert.throws(()=>decodeProviderFurniture(FURNITURE_NS+"ThreePaneLayout","",""));
});
test("complete ordered population is projected, never reranked or truncated by publication",()=>{
  const channel=new ProviderFurnitureChannel(2), mount=new AbortController();
  channel.attach(mount.signal);
  const pages:string[][]=[];
  const unsubscribe=channel.watch(mount.signal,p=>pages.push(p.rows.map(r=>r.uri)));
  channel.publish(mount.signal,{complete:true,rows});
  assert.equal(channel.getSnapshot().total,5);
  assert.deepEqual(channel.getSnapshot().rows,rows.slice(0,2));
  channel.setPage(1); assert.deepEqual(channel.getSnapshot().rows,rows.slice(2,4));
  channel.setPage(99); assert.deepEqual(channel.getSnapshot().rows,rows.slice(4));
  channel.setPageSize(3); assert.deepEqual(channel.getSnapshot().rows,rows.slice(0,3));
  assert.equal(channel.getSnapshot().page,0);
  assert.equal(pages.length,5); unsubscribe(); channel.setPage(1); assert.equal(pages.length,5);
});
test("two-way selection and highlight are page scoped and do not modify published rows",()=>{
  const channel=new ProviderFurnitureChannel(2), mount=new AbortController();channel.attach(mount.signal);channel.publish(mount.signal,{complete:true,rows});
  channel.select(rows[0].uri);channel.highlight(rows[1].uri);
  assert.equal(channel.getSnapshot().selectedUri,rows[0].uri);assert.equal(channel.getSnapshot().highlightedUri,rows[1].uri);
  channel.select(rows[2].uri);assert.equal(channel.getSnapshot().selectedUri,rows[0].uri);
  channel.setPage(1);assert.equal(channel.getSnapshot().selectedUri,"");assert.equal(channel.getSnapshot().highlightedUri,"");
  assert.deepEqual(channel.getSnapshot().rows,rows.slice(2,4));
});
test("partial data, duplicates, invalid score and unsafe presentation metadata cannot publish",()=>{
  assert.throws(()=>validateProviderResults({complete:false,rows}));
  assert.throws(()=>validateProviderResults({complete:true,rows:[rows[0],rows[0]]}));
  for (const score of [NaN,Infinity,-1,1.01]) assert.throws(()=>validateProviderResults({complete:true,rows:[{...rows[0],score}]}));
  assert.throws(()=>validateProviderResults({complete:true,rows:[{...rows[0],color:"url(https://example.org)"}]}));
  const snapshot=validateProviderResults({complete:true,rows});assert.ok(Object.isFrozen(snapshot)&&Object.isFrozen(snapshot[0]));
  assert.equal(validateProviderResults({complete:true,rows:[]}).length,0);
});
test("old mount, aborted mount, detached mount and replacement channel are isolated",()=>{
  const channel=new ProviderFurnitureChannel(2), a=new AbortController(), b=new AbortController();
  channel.attach(a.signal);channel.publish(a.signal,{complete:true,rows});
  let oldCalls=0;channel.watch(a.signal,()=>oldCalls++);
  channel.attach(b.signal);assert.equal(channel.getSnapshot().phase,"waiting");
  assert.throws(()=>channel.publish(a.signal,{complete:true,rows}),/Inactive/);
  channel.detach(a.signal);channel.publish(b.signal,{complete:true,rows:rows.slice(0,1)});
  assert.equal(oldCalls,1);assert.equal(channel.getSnapshot().total,1);
  b.abort();assert.throws(()=>channel.read(b.signal),/Inactive/);channel.detach(b.signal);assert.equal(channel.getSnapshot().total,0);
  assert.throws(()=>channel.publish(b.signal,{complete:true,rows}),/Inactive/);
});
test("explicit failure differs from an empty completed population",()=>{
  const channel=new ProviderFurnitureChannel(2), mount=new AbortController();channel.attach(mount.signal);
  channel.publish(mount.signal,{complete:true,rows:[]});assert.equal(channel.getSnapshot().phase,"ready");
  channel.fail(mount.signal,"incomplete upstream evidence");assert.equal(channel.getSnapshot().phase,"failed");assert.equal(channel.getSnapshot().error,"incomplete upstream evidence");
});
test("workspace uses a single panel group and current approved discovery, not a separate provider state machine",()=>{
  const workspace=read("src/canvas/workspace.tsx"),controller=read("src/canvas/utils/workspace-controller.tsx"),panes=read("src/canvas/tab/view/provider-workspace-panes.tsx"),host=read("src/components/ui/maestro-provider-host.tsx"),bridge=read("src/lib/maestro-provider-dom.ts");
  assert.equal((workspace.match(/<ResizablePanelGroup\b/g)||[]).length,1);
  assert.match(controller,/providerFurnitureKey: freshSelectedView\?\.furniture && !operations\.snapshot\.query\.globallyCancelled && perspectivePageReady && personalStoreReady/);
  assert.match(controller,/genericPerspectiveActive = perspectiveActive && Boolean\(selectedView && !selectedView\.furniture/);
  assert.match(workspace,/<ProviderResultsPane key=\{providerFurnitureKey\}/);assert.match(workspace,/<ProviderPresentationPane key=\{providerFurnitureKey\}/);
  assert.match(workspace,/if \(!browseLayoutActive\) return;/);
  assert.match(panes,/<BrowseResults results=\{rows\}/);assert.match(panes,/<BrowseQueryTreeCanvas workspace=\{workspace\} presentation=/);assert.match(panes,/<ResultsPageNavigation/);assert.match(panes,/<PerspectiveProviderRuntime/);
  assert.doesNotMatch(panes,/setResults\(|setResultsUiPage\(|setSelectedUri\(|setWorkspaceTab\(|createMachine\(/);
  assert.match(host,/registerProviderFurniture\(controller\.signal,\s*furniture,\s*navigateQueryNode,\s*\{\s*queryXml,\s*hostUrn:\s*componentUrn,\s*memo:\s*workspaceMemo,\s*highlightNode:\s*highlightQueryNode,\s*bindResource:\s*bindQueryNodeResource\s*\}\s*\)/);
  assert.match(bridge,/requireFurniture\(signal\)\.channel\.publish\(signal, results\)/);
  assert.match(bridge,/mountScopes\.delete\(signal\)/);
});


test("an invalid republication cannot leave a previous complete result visible",()=>{
  const channel=new ProviderFurnitureChannel(2), mount=new AbortController();channel.attach(mount.signal);
  channel.publish(mount.signal,{complete:true,rows});
  assert.throws(()=>channel.publish(mount.signal,{complete:false,rows}));
  assert.equal(channel.getSnapshot().phase,"failed");assert.equal(channel.getSnapshot().total,0);
});

test("subscriber failures are isolated and use the injected logging sink",()=>{
  const errors:unknown[]=[];const channel=new ProviderFurnitureChannel(2,error=>errors.push(error)), mount=new AbortController();channel.attach(mount.signal);
  channel.watch(mount.signal,p=>{if(p.phase==="ready")throw Error("subscriber error");});
  let total=0;channel.watch(mount.signal,p=>{total=p.total;});
  channel.publish(mount.signal,{complete:true,rows});assert.equal(total,5);assert.equal(errors.length,1);
});

"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const vm=require("node:vm");
const read=name=>fs.readFileSync(name,"utf8");
const source=read("src/lib/app-lifecycle/restored-view-entry.ts");
const compiled=ts.transpileModule(source, { fileName:"restored-view-entry.ts", compilerOptions:{ target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS } }).outputText;
const sandbox={exports:{}};
vm.runInNewContext(compiled,sandbox);
const decide=overrides=>JSON.parse(JSON.stringify(sandbox.exports.decideRestoredViewEntry({
  tab:"view",authRestored:true,accessRestoring:false,personalSessionPresent:false,
  personalReady:false,personalInitializing:false,personalPolicyStage:"unavailable",queryReady:true,queryFailed:false,
  cancelled:false,selectedAnalysisUri:"",analysisBuiltIn:true,analysisEligible:false,...overrides,
})));

test("no login: redirected from View to Browse, never held by a spinner",()=>{
 const result=decide({});
 assert.equal(result.status,"browse");assert.equal(result.mode,"connect");assert.match(result.reason,/no authenticated session/);
});
test("pending authentication blocks initial admission",()=>{
 assert.equal(decide({authRestored:false}).status,"browse");
 assert.equal(decide({accessRestoring:true}).status,"browse");
 assert.equal(decide({tab:"browse",authRestored:false}).status,"admit");
});
test("signed-in but seeding or verifying: actionable Browse fallback",()=>{
 for(const stage of ["seeding","verifying"]){
   const value=decide({personalSessionPresent:true,personalInitializing:true,personalPolicyStage:stage});
   assert.equal(value.status,"browse"); assert.equal(value.mode,"wait"); assert.match(value.reason,/still initializing/);
 }
});
test("initialization failure and failed provider eligibility fail closed",()=>{
 assert.match(decide({personalSessionPresent:true,personalPolicyStage:"failed"}).reason,/failed/);
 assert.equal(decide({tab:"analyze",selectedAnalysisUri:"urn:personal",analysisBuiltIn:false,
   personalSessionPresent:true,personalReady:true,personalPolicyStage:"ready",
   analysisEligible:false}).status,"browse");
});
test("public native Analyze works without personal login; graph and Cancel still gate",()=>{
 assert.equal(decide({tab:"analyze",selectedAnalysisUri:"gttp://ggg.maestro.ecosys/analyze/table",analysisBuiltIn:true}).status,"admit");
 assert.equal(decide({tab:"analyze",queryReady:false}).status,"browse");
 assert.equal(decide({tab:"analyze",cancelled:true}).status,"browse");
 assert.equal(decide({tab:"view",personalReady:true,personalSessionPresent:true,personalPolicyStage:"ready"}).status,"admit");
});
test("denied entry clears rejected zone fields, preserving ordinary Browse state",()=>{
 const saved={workspaceTab:"analyze",viewPanel:"providers",selectedViewUri:"urn:view",viewProvider:"policies",selectedAnalysisUri:"urn:analysis",analyzeHistogram:true,centralTab:"view-query",querySourceFormat:"analysis-sparql",selectedUri:"urn:record",propertiesPage:3,graphText:"urn:graph",searchDraft:"John"};
 const result=sandbox.exports.browseFallbackUiState(saved);
 assert.equal(result.workspaceTab,"browse");assert.equal(result.viewPanel,"trail");assert.equal(result.viewProvider,null);
 assert.equal(result.selectedViewUri,"");assert.equal(result.selectedAnalysisUri,"");assert.equal(result.analyzeHistogram,false);
 assert.equal(result.centralTab,"results");assert.equal(result.querySourceFormat,"xml");
 for(const key of ["selectedUri","propertiesPage","graphText","searchDraft"])assert.equal(result[key],saved[key]);
 assert.equal(saved.workspaceTab,"analyze");assert.equal(saved.selectedAnalysisUri,"urn:analysis");
});
test("initial admission precedes URL navigation; countdown retains one live pane group and standard alert footer",()=>{
 const shell=read("src/canvas/workspace.tsx");
 const controller=read("src/canvas/utils/workspace-controller.tsx");
 assert.doesNotMatch(shell,/RestoredViewWaitPage|Preparing Analyze|waitingForSelectedView|pausedSideShell|Restoring saved pane layout/);
 assert.equal(fs.existsSync("src/canvas/restored-view-wait-page.tsx"),false);
 assert.equal((shell.match(/<ResizablePanelGroup\b/g)||[]).length,1);
 assert.doesNotMatch(controller,/arrivalRequestedTabRef|arrivalViewCheckedRef|arrivedViewUrlRef|decodedTabFromUrl|status === "pending"/);
 assert.match(controller,/const initialUiState = admitSavedUiState\(readShareableUiState\(arrivalSearchRef\.current \?\? undefined\), initialXml\)/);
 assert.match(controller,/restoreQueryAndUiState\(initialXml, initialUiState/);
 assert.match(controller,/restoredViewWaitController\.send\(\{ type: "BEGIN", target: restored, reason: decision\.reason, mode: decision\.mode \}\)/);
 assert.match(controller,/return browseFallbackUiState\(restored\)/);
 assert.match(controller,/arrivalSearchRef\.current = null/);
 assert.match(shell, /<AlertDialogFooter[^>]*>\s*<AlertDialogCancel disabled=\{workspace\.restoredViewWaiting\}>Browse<\/AlertDialogCancel>\s*\{workspace\.restoredViewWaitMode === "connect" \? <AlertDialogAction onClick=\{workspace\.connectForRestoredView\}>Connect<\/AlertDialogAction>\s*: workspace\.restoredViewWaitMode === "wait" && <AlertDialogAction className="[^"]*" disabled=\{workspace\.restoredViewWaiting\} onClick=\{workspace\.waitForRestoredView\}>[\s\S]*?<\/AlertDialogAction>\}/);
 assert.doesNotMatch(shell,/originalUrl|Copy original URL/);
});
test("startup recheck selects only the retained ribbon; Browse teardown discards the intent",()=>{
 const controller=read("src/canvas/utils/workspace-controller.tsx"),shell=read("src/canvas/workspace.tsx"),machine=read("src/lib/app-lifecycle/restored-view-wait.ts");
 const expiry=controller.slice(controller.indexOf("  // At each countdown tick use the current"),controller.indexOf("  const classPhase ="));
 assert.match(expiry,/pending.matches\("checking"\)/);
 assert.match(expiry,/selectMaestroExecution\(operations.controller.getSnapshot\(\)/);
 assert.match(expiry,/const access = accessController.getSnapshot\(\)/);
 assert.match(expiry,/decideRestoredViewStartup\(/);
 assert.match(expiry,/queryReady: execution.canExecuteQuery && execution.queryPhase === "ready" && current.matches\("foreground"\)/);
 assert.match(expiry,/restoreSavedRibbon\(target\)/);
 assert.doesNotMatch(expiry,/restoreQueryAndUiState|replaceQueryTree|window\.location|reload\(|refresh\(|resumeMaestroPage/);
 assert.match(controller,/if \(restoredViewWait.context.target\) return;\s*const url = new URL\(buildCurrentShareUrl\(\)\)/);
 assert.match(controller,/dismissRestoredViewFallback = \(\) => restoredViewWaitController.send\(\{ type: "DISMISS" \}\)/);
 assert.match(shell,/if \(!open && !workspace.loginDialogOpen && !workspace.restoredViewWaiting\) workspace.dismissRestoredViewFallback\(\)/);
 assert.match(shell,/disabled=\{workspace.restoredViewWaiting\} onClick=\{workspace.waitForRestoredView\}/);
 assert.match(machine,/RESTORED_VIEW_WAIT_SECONDS = 10/);
 assert.match(machine,/RESTORED_VIEW_WAIT_TICK_MS = 1000/);
 assert.match(machine,/after: \{ \[RESTORED_VIEW_WAIT_TICK_MS\]/);
 assert.match(machine,/offer: \{ on: \{[\s\S]*?DISMISS: \{ target: "idle", actions: assign\(empty\) \}/);
 assert.doesNotMatch(machine,/setInterval|setTimeout|fetch\(|window\.|localStorage/);
 const entry=read("src/lib/app-lifecycle/restored-view-entry.ts");
 assert.match(entry,/export function decideRestoredViewStartup/);
 assert.match(entry,/export function decideRestoredViewEntry[\s\S]*?!input.analysisEligible/);
 // Restoration checks the requested destination, not the currently displayed
 // ribbon. Startup admission does not grant foreground provider execution.
 assert.match(controller,/analysisEligible: sameQuery && workspaceTab === "analyze" && analysisDefinitions\.some\(item => item\.uri === analysisUri\)/);
 assert.match(expiry,/analysisEligible: false/);
 assert.match(controller,/analysisUris: analysisDefinitions\.map\(item=>item\.uri\)/);
 const authority=read("src/lib/app-lifecycle/query-view-ownership.ts");
 assert.match(authority,/personal && e\.analysisUris\.includes\(selection\.selectedAnalysisUri\) \? phase\("analysis", e\.sessionKey\) : phase\("waiting"\)/);
 assert.match(controller,/analyzeDiscoveryController.observe\(\{active:workspaceTab === "analyze"/);
});
test("signed-out Browse does not repeatedly dispatch navigation",()=>{
 const source=read("src/canvas/utils/workspace-controller.tsx");
 const start=source.indexOf('if (!authRestoreComplete || authSession || personalStoreReady) return;');
 const effect=source.slice(start,source.indexOf('const bookmarkQueryKey',start));
 assert.match(effect,/if \(selection\.tab === "browse"/);
 assert.equal((effect.match(/queryViewController\.select\(/g)||[]).length,1);
 assert.doesNotMatch(effect,/setWorkspaceTab|setViewProvider/);
});
test("changed files parse as TypeScript / TSX",()=>{
 for(const f of ["src/lib/app-lifecycle/restored-view-entry.ts","src/lib/app-lifecycle/restored-view-wait.ts","tests/maestro-restored-view-wait.test.ts","src/canvas/utils/workspace-controller.tsx","src/canvas/workspace.tsx","src/canvas/utils/query-controller.ts","src/lib/app-lifecycle/query-view-ownership.ts"]){
   const sf=ts.createSourceFile(f,read(f),ts.ScriptTarget.ES2022,true,f.endsWith(".tsx")?ts.ScriptKind.TSX:ts.ScriptKind.TS);
   assert.deepEqual(sf.parseDiagnostics.map(e=>ts.flattenDiagnosticMessageText(e.messageText,"\n")),[]);
 }
});

test("only real startup activity permits waiting; terminal prerequisites never offer another timer",()=>{
 assert.equal(decide({personalInitializing:true}).mode,"wait");
 assert.equal(decide({authRestored:false}).mode,"wait");
 assert.equal(decide({personalSessionPresent:true,personalPolicyStage:"seeding"}).mode,"blocked");
 assert.equal(decide({personalSessionPresent:true,personalPolicyStage:"failed"}).mode,"blocked");
 assert.equal(decide({cancelled:true}).mode,"blocked");
 assert.equal(decide({tab:"analyze",queryReady:false,queryFailed:true}).mode,"blocked");
 assert.equal(decide({tab:"analyze",queryReady:false}).mode,"wait");
 assert.equal(decide({tab:"analyze",queryReady:true}).status,"admit");
});
test("Connect uses existing login dialog, retains intent and rechecks on actual actor transitions",()=>{
 const owner=read("src/canvas/utils/workspace-controller.tsx"),shell=read("src/canvas/workspace.tsx");
 assert.match(owner,/const connectForRestoredView = \(\) => \{\s*const pending = restoredViewWaitController.getSnapshot\(\);\s*if \(pending.matches\("offer"\) && pending.context.mode === "connect"\) setLoginDialogOpen\(true\);/);
 assert.match(owner,/personalInitializing: personalInitialization.getSnapshot\(\).matches\("running"\)/);
 assert.match(owner,/if \(loginDialogOpen \|\| !urlStateInitialized\) return;/);
 assert.match(owner,/personalInitializationSnapshot, operations.snapshot, viewActorSnapshot, loginDialogOpen\]/);
 assert.match(owner,/restoredViewWaitController.send\(\{ type: "OBSERVED", target, decision \}\)/);
 assert.match(shell,/open=\{Boolean\(workspace.restoredViewFallback\) && !workspace.loginDialogOpen\}/);
});


test("every second requests fresh actor evidence; unsuccessful intermediate polls preserve the countdown",()=>{
 const machine=read("src/lib/app-lifecycle/restored-view-wait.ts");
 assert.match(machine,/after: \{ \[RESTORED_VIEW_WAIT_TICK_MS\]: \{\s*target: "checking", actions: assign\(\(\{ context \}\) => \(\{ remaining: Math.max\(0, context.remaining - 1\) \}\)\)/);
 assert.match(machine,/context.remaining > 0 && event.decision.status === "browse" && event.decision.mode === "wait",\s*target: "counting"/);
 assert.match(machine,/context.target === event.target && event.decision.status === "admit",\s*target: "idle"/);
 assert.doesNotMatch(machine,/setInterval|setTimeout/);
});
test("saved destination paths use ribbon labels and retained intent, never the temporary Browse selection",()=>{
 const path=sandbox.exports.restoredViewDestinationPath;
 const labels={"urn:bookmarks":"Bookmarks","urn:history":"History","urn:table":"Table","urn:external":"My custom view"};
 const label=uri=>labels[uri];
 for(const [target,expected] of [
   [null,""], [{workspaceTab:"browse"},"Browse"],
   [{workspaceTab:"view",viewPanel:"perspectives",selectedViewUri:"urn:bookmarks"},"View > Perspectives > Bookmarks"],
   [{workspaceTab:"view",viewPanel:"trail",selectedViewUri:"urn:history"},"View > Perspectives > History"],
   [{workspaceTab:"view",viewPanel:"trail"},"View > Trail"],
   [{workspaceTab:"view",viewPanel:"providers",viewProvider:"facet-widgets",selectedViewUri:"urn:bookmarks"},"View > Providers > Facets"],
   [{workspaceTab:"view",viewPanel:"providers",viewProvider:"analysis-providers"},"View > Providers > Analysis"],
   [{workspaceTab:"analyze",selectedAnalysisUri:"urn:table"},"Analyze > Analytics > Table"],
   [{workspaceTab:"analyze",selectedAnalysisUri:"urn:table",analyzeHistogram:true},"Analyze > Analytics > Histogram"],
   [{workspaceTab:"view",selectedViewUri:"urn:external"},"View > Perspectives > My custom view"],
   [{workspaceTab:"view",selectedViewUri:"urn:unknown"},"View > Perspectives > Perspective"],
   [{workspaceTab:"view",selectedViewUri:"urn:unknown",selectedViewLabel:"Saved RDF label"},"View > Perspectives > Saved RDF label"],
   [{workspaceTab:"view",selectedViewUri:"urn:external",selectedViewLabel:"Original ribbon caption"},"View > Perspectives > Original ribbon caption"],
   [{workspaceTab:"analyze",selectedAnalysisUri:"urn:unknown",selectedAnalysisLabel:"Spider & Similarity"},"Analyze > Analytics > Spider & Similarity"],
   [{workspaceTab:"analyze",selectedAnalysisUri:"urn:unknown",selectedAnalysisLabel:"urn:unknown"},"Analyze > Analytics > Analysis"],
   [{workspaceTab:"view",selectedViewUri:"",selectedViewLabel:"stale label"},"View > Perspectives"],
 ]) assert.equal(path(target,label),expected);
 const owner=read("src/canvas/utils/workspace-controller.tsx"),shell=read("src/canvas/workspace.tsx");
 assert.match(owner,/restoredViewDestination: restoredViewDestinationPath\(restoredViewWait.context.target,/);
 assert.match(owner,/personalPerspectiveFromUri\(uri\);\s*if \(personal\) return personal === "bookmarks" \? "Bookmarks" : "History"/);
 assert.match(owner,/return viewRibbonLabel\(uri\) \|\| analysisRibbonLabel\(uri\)/);
 assert.match(shell,/Workspace initializing\. Destination will open when ready\./);
 assert.match(shell,/<strong>Destination:<\/strong>/);
 assert.match(shell,/If you choose Browse, you can navigate there manually/);
});


test("URL ribbon captions round trip with their URI, including encoding, History copy and clearing",()=>{
 const compiled=ts.transpileModule(read("src/canvas/utils/query-controller.ts"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const query={exports:{},URLSearchParams,require:id=>id==="@/lib/app-lifecycle/restored-view-entry"?sandbox.exports:{}};
 vm.runInNewContext(compiled,query);
 const {readShareableUiState,copyRibbonUrlParams}=query.exports;
 const params=new URLSearchParams({tab:"1",ribbonTab:"1",ribbonButton:"urn:provider:123",ribbonButtonLabel:"Café & Results + 子"});
 const saved=readShareableUiState(params.toString());
 assert.equal(saved.selectedViewUri,"urn:provider:123");assert.equal(saved.selectedViewLabel,"Café & Results + 子");
 assert.equal(sandbox.exports.restoredViewDestinationPath(saved,()=>{throw Error("saved label must not require discovery");}),"View > Perspectives > Café & Results + 子");
 const copied=new URLSearchParams({ribbonButton:"urn:old",ribbonButtonLabel:"Old"});copyRibbonUrlParams(params,copied);
 assert.equal(copied.get("ribbonButtonLabel"),"Café & Results + 子");assert.equal(copied.get("ribbonButton"),"urn:provider:123");
 copyRibbonUrlParams(new URLSearchParams({tab:"0",ribbonButton:""}),copied);assert.equal(copied.has("ribbonButtonLabel"),false);
 params.set("ribbonButton","");assert.equal(readShareableUiState(params.toString()).selectedViewLabel,"");
 params.set("ribbonButton","invalid URI");assert.equal(readShareableUiState(params.toString()).selectedViewLabel,"");
 params.set("ribbonButton","urn:provider:123");params.delete("ribbonButtonLabel");params.set("state",JSON.stringify({selectedViewUri:"urn:other",selectedViewLabel:"Wrong label"}));assert.equal(readShareableUiState(params.toString()).selectedViewLabel,"");
 const analysis=new URLSearchParams({tab:"2",ribbonButton:"",state:JSON.stringify({selectedAnalysisUri:"urn:analysis",selectedAnalysisLabel:"Custom Analysis"})});
 assert.equal(readShareableUiState(analysis.toString()).selectedAnalysisLabel,"Custom Analysis");
 assert.equal(sandbox.exports.restoredViewDestinationPath(readShareableUiState(analysis.toString()),()=>undefined),"Analyze > Analytics > Custom Analysis");
});
test("canonical URL writer and same-owner metadata update retain labels without discovery or authorization",()=>{
 const owner=read("src/canvas/utils/workspace-controller.tsx"),authority=read("src/lib/app-lifecycle/query-view-ownership.ts");
 assert.match(owner,/params.set\("ribbonButtonLabel", ribbonButtonLabel\)/);
 assert.match(owner,/else params.delete\("ribbonButtonLabel"\)/);
 assert.match(owner,/selectedAnalysisLabel: savedRibbonLabel\(selectedAnalysisLabel, selectedAnalysisUri\)/);
 assert.match(owner,/restoredViewSelection.selectedViewLabel = savedRibbonLabel\(restored.selectedViewLabel, restoredViewSelection.selectedViewUri\)/);
 assert.match(owner,/restoredViewSelection.selectedAnalysisLabel = savedRibbonLabel\(restored.selectedAnalysisLabel, restoredViewSelection.selectedAnalysisUri\)/);
 assert.match(owner,/selectedViewUri, selectedViewLabel, viewProvider, selectedAnalysisUri, selectedAnalysisLabel, analyzeHistogram/);
 assert.match(owner,/return discoveredViews.find\(item => item.uri === uri\)\?\.label/);
 assert.match(owner,/return analysisDefinitions.find\(item => item.uri === uri\)\?\.label/);
 assert.match(owner,/uri === prior.selectedViewUri \? prior.selectedViewLabel : ""/);
 assert.match(owner,/uri === prior.selectedAnalysisUri \? prior.selectedAnalysisLabel : ""/);
 const ownerFunction=authority.slice(authority.indexOf("export function maestroQueryViewOwner"),authority.indexOf("export function maestroQueryScopeKey"));
 assert.doesNotMatch(ownerFunction,/Label/);
 assert.match(authority,/context.owner.key === maestroQueryViewOwner\(event.selection\).key,\s*actions: assign/);
 const alert=owner.slice(owner.indexOf("restoredViewDestination: restoredViewDestinationPath"),owner.indexOf("restoredViewWaitMode: restoredViewWait.context.mode"));
 assert.doesNotMatch(alert,/fetch|discoverViews\(|discoverAnalyses\(|knownUriLabel/);
});

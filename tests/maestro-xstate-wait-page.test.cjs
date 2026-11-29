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
 assert.match(shell,/<AlertDialogFooter[^>]*>\s*\{workspace\.restoredViewWaitMode === "connect" \? <AlertDialogAction[^>]*onClick=\{workspace\.connectForRestoredView\}>Connect<\/AlertDialogAction>\s*: workspace\.restoredViewWaitMode === "wait" && <AlertDialogAction[^>]*onClick=\{workspace\.waitForRestoredView\}[\s\S]*?<AlertDialogCancel[^>]*>Browse<\/AlertDialogCancel>/);
 assert.doesNotMatch(shell,/originalUrl|Copy original URL/);
});
test("startup recheck selects only the retained ribbon; Browse teardown discards the intent",()=>{
 const controller=read("src/canvas/utils/workspace-controller.tsx"),shell=read("src/canvas/workspace.tsx"),machine=read("src/lib/app-lifecycle/restored-view-wait.ts");
 const expiry=controller.slice(controller.indexOf("  // At expiry use the current"),controller.indexOf("  const classPhase ="));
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
 assert.match(controller,/analysisEligible: analysisDefinitions.some\(item => item.uri === selectedAnalysisUri\)/);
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
 for(const f of ["src/lib/app-lifecycle/restored-view-entry.ts","src/lib/app-lifecycle/restored-view-wait.ts","tests/maestro-restored-view-wait.test.ts","src/canvas/utils/workspace-controller.tsx","src/canvas/workspace.tsx"]){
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

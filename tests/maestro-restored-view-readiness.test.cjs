"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const read = name => fs.readFileSync(path.join(root, name), "utf8");

test("foreground worker is invoked only by an explicit admitted state",()=>{
 const source=read("src/lib/app-lifecycle/query-view-ownership.ts"),ui=read("src/canvas/utils/workspace-controller.tsx");
 assert.match(source,/initial: "waiting"/);assert.match(source,/EVIDENCE_OBSERVED:/);
 assert.match(source,/discovery: \{ on: \{ EXECUTE: \{ actions:/);
 assert.match(source,/foreground: \{\s*invoke: \{ id: "view-operations", src: "operations" \}/);
 assert.doesNotMatch(source,/SET_READY|setReady\(/);assert.doesNotMatch(ui,/viewReadiness|queryViewController\.setReady/);
 assert.match(ui,/queryViewController\.observeEvidence\(foregroundOwner.key, viewActorSnapshot.context.generation, foregroundEvidence\)/);
 assert.match(ui,/const providerAxisEditorEnabled = foregroundCapabilities.axis/);
});
test("initial URL admission preserves the saved destination for a deferred readiness check",()=>{
  const owner=read("src/canvas/utils/workspace-controller.tsx");
  const shell=read("src/canvas/workspace.tsx");
  assert.doesNotMatch(owner,/arrivalViewCheckedRef|arrivalRequestedTabRef|arrivedViewUrlRef/);
  assert.match(owner,/const decision = decideRestoredViewEntry\(/);
  assert.match(owner,/const access = accessController\.getSnapshot\(\)/);
  assert.match(owner,/personalReady: selectMaestroCapabilities\(access\)\.canUsePersonalStore/);
  assert.match(owner,/restoredViewWaitController\.send\(\{ type: "BEGIN", target: restored, reason: decision\.reason, mode: decision\.mode \}\)/);
  assert.match(owner,/return browseFallbackUiState\(restored\)/);
  assert.match(shell,/<AlertDialog open=\{Boolean\(workspace\.restoredViewFallback\) && !workspace\.loginDialogOpen\}/);
 assert.match(shell, /<AlertDialogFooter[^>]*>\s*<AlertDialogCancel disabled=\{workspace\.restoredViewWaiting\}>Browse<\/AlertDialogCancel>\s*\{workspace\.restoredViewWaitMode === "connect" \? <AlertDialogAction onClick=\{workspace\.connectForRestoredView\}>Connect<\/AlertDialogAction>\s*: workspace\.restoredViewWaitMode === "wait" && <AlertDialogAction className="[^"]*" disabled=\{workspace\.restoredViewWaiting\} onClick=\{workspace\.waitForRestoredView\}>[\s\S]*?<\/AlertDialogAction>\}/);
  assert.doesNotMatch(shell,/RestoredViewWaitPage|pausedSideShell|waitingForSelectedView|Copy original URL/);
  assert.match(shell,/<LeftCanvasPanel workspace=\{workspace\} \/>/);
  assert.match(shell,/<RightCanvasPanel workspace=\{workspace\} \/>/);
});
test("scoped FCT provider queries are not incorrectly marked Browse",()=>{
  const client=read("src/lib/fct-client.ts");
  const population=read("src/lib/overview-population.ts");
  assert.match(client,/export async function fctProjectPage[\s\S]*?scope: MaestroQueryScope/);
  assert.match(client,/"x-maestro-view-tab": scope\.tab, "x-maestro-view-ribbon": scope\.ribbon/);
  assert.match(population,/fctRead\(cloneOverviewPopulationQuery\(queryXml\), signal, \{ tab: "analyze", ribbon: NODE_ANALYTICS_ANALYSIS_URI \}\)/);
});
test("Shared query and Record work do not depend on the presentation tab",()=>{
  const source=read("src/canvas/utils/workspace-controller.tsx");
  const gates=source.match(/workspaceTab !== "browse" \|\| !viewActorSnapshot\.matches\("foreground"\)/g)??[];
  assert.equal(gates.length,0);
  assert.match(source,/queryViewController\.observeScope\("shared", sharedScopeKey, sharedExecutionReady\)/);
  assert.match(source,/queryViewController\.observeScope\("record", recordScopeKey, sharedExecutionReady\)/);
  assert.match(source,/const endpointReady = endpointReadyForQuery && canExecuteMaestroQuery && sharedExecutionReady/);
  assert.match(source,/if \(!foregroundCapabilities.analysis\)/);
  assert.doesNotMatch(source,/abortOffstageMaestroQueries|viewQueueSelectionRef/);
});
test("all modified source files parse as TypeScript/TSX",()=>{
 for(const file of [
  "src/canvas/workspace.tsx", "src/canvas/utils/workspace-controller.tsx",
  "src/lib/app-lifecycle/query-view-ownership.ts",
  "src/lib/fct-client.ts","src/lib/overview-population.ts",
 ]){
  const src=ts.createSourceFile(file,read(file),ts.ScriptTarget.ES2022,true,file.endsWith("tsx")?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  assert.deepEqual(src.parseDiagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,"\n")),[],file);
 }
});

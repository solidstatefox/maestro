import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => readFileSync(resolve(root,name), 'utf8');
test('API proxy surface is limited to three reviewed routes; graph archives use the public file route', () => {
  const scan = (dir) => readdirSync(resolve(root,dir),{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?scan(`${dir}/${entry.name}`):entry.name==='route.ts'?[`${dir}/${entry.name}`]:[]);
  assert.deepEqual(scan('src/app').sort(), ['src/app/graph/[...path]/route.ts','src/app/proxy/api/fct/route.ts','src/app/proxy/api/service/route.ts','src/app/proxy/api/sparql/route.ts'].sort());
  assert.equal(existsSync(resolve(root,'src/app/proxy/api/graph-seed/route.ts')),false,'the retired authenticated graph archive proxy must not return');
});
test('Service transport resolves only registered OpenAPI operation IDs', () => {
  const route=read('src/app/proxy/api/service/route.ts');
  const registry=read('src/lib/openapi-registry.ts');
  assert.match(route,/resolveOpenApiOperation/);
  assert.match(route,/Unknown OpenAPI operation/);
  assert.match(route,/Cross-origin service operation is not allowed/);
  assert.doesNotMatch(route,/dispatchMaestroService/);
  assert.match(registry,/openapi:"3\.1\.0"/);
  for (const name of ['iteracompute','commons','rank','prefixcc','zazuko','openlibrary'])
    assert.match(registry,new RegExp(`\\b${name}\\s*:`));
  assert.doesNotMatch(registry,/auth:\s*\{|graph-seed:\s*\{|record-status:\s*\{/);
});
test('Archived root query tree appears as the live Everything/text/value stack', () => {
  const page=read('src/canvas/tab/browse/page.tsx'), controller=read('src/canvas/utils/workspace-controller.tsx');
  assert.doesNotMatch(page,/>Query root<|<strong className="font-semibold">Query root<\/strong>/);
  assert.match(page,/renderQueryNode\(\{[\s\S]*?id: "query-everything"/);
  assert.match(page,/\.filter\(\(node\) => node\.name !== "class" && node\.name !== "axis"\)/);
  assert.match(controller,/const rootClassesOnThisNode = node\.id === rootClassCarrierId \? rootClassNodes/);
  // Root-stack deletion now shares the referential-integrity guard used by
  // other Query Tree deletion paths; do not regress to raw deleteNode calls.
  assert.match(controller,/if \(isRootCarrierRow\) \{\s*if \(rootTextOrValue\) updateSearchText\(""\);\s*else if \(topInlineStatus\) guardedDeleteQueryNode\(topInlineStatus\.id\);\s*else if \(topInlineClass\) guardedDeleteQueryNode\(topInlineClass\.id\)/);
  assert.match(controller,/function guardedDeleteQueryNode\(nodeId:string\):boolean \{[\s\S]*?error instanceof FctNodeInUseError/);
  assert.match(controller,/setBlockedReferenceDeletion\(\{nodeId:error.nodeId,dependents:error.dependents,hrefLabels,expectedQueryXml:queryXml\}\)/);
  assert.match(controller, /const resolved = getTransportedQueryTreePath\(ref\.anchorId, ref\.targetId\)/);
  assert.match(controller, /blockedReferenceDeletion\?\.hrefLabels\[ref\.anchorId\]/);
  assert.match(controller,/<AlertDialogTitle>Cannot delete a node that is in use<\/AlertDialogTitle>/);
});
test('IteraCompute key stays in IndexedDB, not URL, FCT query or server registry', () => {
  const client=read('src/lib/iteracompute-credential.ts');
  const sheet=read('src/canvas/sheet/settings-pane.tsx');
  const transport=read('src/app/proxy/api/service/route.ts');
  const otc=read('src/lib/client-otc-runner.ts');
  assert.match(client,/maestroStorageSet\(ITERACOMPUTE_KEY_STORAGE, key\)/);
  assert.doesNotMatch(client,/(?:localStorage|window\.location|URLSearchParams)/);
  assert.match(sheet,/htmlFor="maestro-iteracompute-key"/);
  assert.match(transport,/const secret = suppliedKey/);
  assert.doesNotMatch(transport,/process\.env\.ITERACOMPUTE_API_KEY|operation\.secretEnv/);
  assert.match(transport,/request\.headers\.get\("x-maestro-iteracompute-key"\)/);
  assert.match(otc,/callOpenAiChatCompletions\(payload,signal\)/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("authenticated graph seed synchronization is owned by its dedicated client module", () => {
  const sync = readFileSync("src/lib/client-graph-seed-sync.ts", "utf8");
  const legacy = readFileSync("src/lib/ods-briefcase-client.ts", "utf8");
  const auth = readFileSync("src/canvas/controllers/authentication.ts", "utf8");
  assert.match(auth, /from "@\/lib\/client-graph-seed-sync"/);
  assert.match(sync, /export async function provisionGraphSeedSinks\(/);
  assert.doesNotMatch(legacy, /provisionGraphSeedSinks|GraphSeedProvisioningResult|GraphSeed:ClearGraph/);
  assert.match(sync, /clientRdfInsertBatches\(targetGraph,graphTriples\)/);
  assert.match(sync, /waitForGraphTripleCount\(session,targetGraph,signal,"GraphSeed:VerifyIngestion",false\)/);
});

test("graph seed synchronization preserves the existing status event contract", () => {
  const sync = readFileSync("src/lib/client-graph-seed-sync.ts", "utf8");
  assert.match(sync, /maestro:ods-briefcase-status/);
  assert.match(sync, /reportGraphSeedSyncStatus\("checking"\)/);
  assert.match(sync, /reportGraphSeedSyncStatus\("ready"\)/);
  assert.match(sync, /reportGraphSeedSyncStatus\("failed"/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { GRAPH_SEED_SINKS, resolveGraph } from "../src/constants";
import { buildGraphSeedArchives } from "../src/lib/graph-seed-archive";
import { gunzipSync } from "node:zlib";

test("the graph manifest produces seven deterministic, graph-isolated archives", async () => {
  const prefix = "https://example.test/ods/home/user";
  const base = prefix + "/query";
  const first = await buildGraphSeedArchives(prefix);
  const second = await buildGraphSeedArchives(prefix);
  assert.deepEqual(Object.keys(first).sort(), GRAPH_SEED_SINKS.map(item => item.graph).sort());
  for (const sink of GRAPH_SEED_SINKS) {
    const archive = first[sink.graph];
    assert.ok(archive.sourceFileCount > 0, sink.graph);
    assert.ok(archive.quadCount > 0, sink.graph);
    assert.match(archive.digest, /^sha256:[a-f0-9]{64}$/);
    assert.equal(archive.digest, second[sink.graph].digest);
    assert.deepEqual(archive.bytes, second[sink.graph].bytes);
    const nquads = gunzipSync(archive.bytes).toString("utf8");
    const expectedGraph = resolveGraph(sink.graph, base);
    const lines = nquads.trim().split("\n");
    assert.ok(lines.length > 0, sink.graph);
    assert.ok(lines.every(line => line.endsWith(`<${expectedGraph}> .`)), `${sink.graph} archive must contain only its target named graph`);
  }
});

import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { GRAPH_SEED_SINKS } from "../src/constants";

function unpackTar(bytes: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let offset = 0;
  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512);
    if (header.every(byte => byte === 0)) break;
    const end = header.indexOf(0, 0);
    const name = header.subarray(0, end < 0 ? 100 : end).toString("utf8");
    const sizeText = header.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim();
    const size = sizeText ? Number.parseInt(sizeText, 8) : 0;
    assert.ok(Number.isSafeInteger(size) && size >= 0, "valid USTAR entry size");
    offset += 512;
    assert.ok(offset + size <= bytes.length, "complete USTAR entry content");
    assert.ok(!files.has(name), "no duplicate archive member names");
    files.set(name, Buffer.from(bytes.subarray(offset, offset + size)));
    offset += Math.ceil(size / 512) * 512;
  }
  return files;
}

test("Python-generated graph archives are deterministic, digest-verified, and byte-identical to source RDF", async () => {
  const manifest = JSON.parse(await readFile(resolve("graph/manifest.json"), "utf8")) as Record<string, string>;
  const digestManifest = JSON.parse(await readFile(resolve("graph/digests.json"), "utf8")) as {
    version: number;
    archives: Record<string, { graph: string; file: string; digest: string; sourceFileCount: number; compressedBytes: number }>;
    manifestDigest: string;
  };
  assert.equal(digestManifest.version, 1);
  assert.match(digestManifest.manifestDigest, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(digestManifest.archives).sort(), GRAPH_SEED_SINKS.map(item => item.archive).sort());

  for (const sink of GRAPH_SEED_SINKS) {
    const bytes = await readFile(resolve("graph", sink.archive));
    const record = digestManifest.archives[sink.archive];
    const actualDigest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
    assert.equal(record.graph, sink.graph);
    assert.equal(record.file, sink.archive);
    assert.equal(record.digest, actualDigest);
    assert.equal(record.compressedBytes, bytes.byteLength);

    const extracted = unpackTar(gunzipSync(bytes));
    const expectedNames = Object.keys(manifest).filter(name => manifest[name] === sink.graph).sort();
    assert.deepEqual([...extracted.keys()].sort(), expectedNames, sink.graph);
    assert.equal(record.sourceFileCount, expectedNames.length);
    for (const name of expectedNames) {
      assert.deepEqual(extracted.get(name), await readFile(resolve("graph", name)), sink.graph + ": " + name);
    }
  }
});

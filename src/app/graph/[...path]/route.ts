import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { GRAPH_SEED_SINKS, GRAPH_SEED_DIGEST_HEADER, GRAPH_SEED_ETAG_PREFIX } from "@/constants";

type ArchiveRecord = {
  graph: string;
  file: string;
  digest: string;
  sourceFileCount: number;
  compressedBytes: number;
  uncompressedBytes: number;
};
type DigestManifest = { version: number; archives: Record<string, ArchiveRecord> };

function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (!header) return false;
  return header.split(",").some(value => {
    const candidate = value.trim();
    return candidate === "*" || candidate.replace(/^W\//, "") === etag;
  });
}

/** Public, same-origin file delivery for deterministic build-generated graph archives.
 * The browser HTTP cache revalidates ETags; unchanged archives return 304 without a body. */
export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  try {
    const { path } = await context.params;
    const requestedPath = Array.isArray(path) ? path.join("/") : "";
    const sink = GRAPH_SEED_SINKS.find(item => item.archive === requestedPath);
    if (!sink)
      return NextResponse.json({ error: "Unknown graph archive path." }, { status: 404, headers: { "Cache-Control": "no-store" } });

    const graphDirectory = resolve(process.cwd(), "graph");
    const manifest = JSON.parse(await readFile(resolve(graphDirectory, "digests.json"), "utf8")) as DigestManifest;
    const archive = manifest.archives?.[sink.archive];
    if (manifest.version !== 1 || !archive || archive.graph !== sink.graph || archive.file !== sink.archive ||
        !/^sha256:[a-f0-9]{64}$/.test(archive.digest))
      throw new Error("The build-generated graph digest entry is missing or invalid for " + sink.graph + ".");

    const etag = '"' + GRAPH_SEED_ETAG_PREFIX + archive.digest.slice("sha256:".length) + '"';
    if (matchesIfNoneMatch(request.headers.get("if-none-match"), etag))
      return new Response(null, { status: 304, headers: {
        ETag: etag,
        [GRAPH_SEED_DIGEST_HEADER]: archive.digest,
        "Cache-Control": "public, no-cache, must-revalidate",
        Vary: "If-None-Match",
      } });

    const bytes = await readFile(resolve(graphDirectory, sink.archive));
    const actualDigest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
    if (bytes.byteLength !== archive.compressedBytes || actualDigest !== archive.digest)
      throw new Error("The build-generated graph archive does not match graph/digests.json for " + sink.graph + ".");

    return new Response(new Uint8Array(bytes), { status: 200, headers: {
      ETag: etag,
      [GRAPH_SEED_DIGEST_HEADER]: archive.digest,
      "Cache-Control": "public, no-cache, must-revalidate",
      "Content-Type": "application/gzip",
      "Content-Disposition": 'attachment; filename="' + sink.archive.split("/").pop() + '"',
      "Content-Length": String(bytes.byteLength),
      Vary: "If-None-Match",
    } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Could not serve the graph archive.",
    }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

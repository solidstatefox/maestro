import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { NextResponse } from "next/server";
import { restoredDigestRecord } from "@/lib/digest-auth";
import { digestEndpoint } from "@/lib/digest-session-record";
import { GRAPH_SEED_SINKS, GRAPH_SEED_DIGEST_HEADER, GRAPH_SEED_ETAG_PREFIX } from "@/constants";
import { proxyLog } from "@/lib/maestro-logger";

type ArchiveRecord = {
  graph: string;
  file: string;
  digest: string;
  sourceFileCount: number;
  compressedBytes: number;
  uncompressedBytes: number;
};
type DigestManifest = { version: number; archives: Record<string, ArchiveRecord> };

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).origin === new URL(request.url).origin; }
  catch { return false; }
}

/** Serve build-generated archives from graph/; no compression or RDF parsing occurs per request. */
export async function GET(request: Request): Promise<Response> {
  if (!sameOrigin(request))
    return NextResponse.json({ error: "Cross-origin graph seed requests are not allowed." }, { status: 403 });

  const record = restoredDigestRecord(request);
  if (!record)
    return NextResponse.json({ error: "A valid personal Digest session is required." }, { status: 401 });

  try {
    digestEndpoint(record);
    const requestedGraph = new URL(request.url).searchParams.get("graph");
    const sink = GRAPH_SEED_SINKS.find(item => item.graph === requestedGraph);
    if (!sink)
      return NextResponse.json({ error: "A valid managed graph key is required." }, { status: 400 });

    const graphDirectory = resolve(process.cwd(), "graph");
    const manifest = JSON.parse(await readFile(resolve(graphDirectory, "digests.json"), "utf8")) as DigestManifest;
    const archive = manifest.archives?.[sink.archive];
    if (manifest.version !== 1 || !archive || archive.graph !== sink.graph || archive.file !== sink.archive ||
        !/^sha256:[a-f0-9]{64}$/.test(archive.digest))
      throw new Error("The build-generated graph digest entry is missing or invalid for " + sink.graph + ".");

    const bytes = await readFile(resolve(graphDirectory, sink.archive));
    const actualDigest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
    if (actualDigest !== archive.digest || bytes.byteLength !== archive.compressedBytes)
      throw new Error("The build-generated graph archive failed integrity validation for " + sink.graph + ".");

    const etag = '"' + GRAPH_SEED_ETAG_PREFIX + archive.digest.slice("sha256:".length) + '"';
    const validator = request.headers.get("if-none-match");
    if (validator && (validator.length > 1024 ||
        validator.split(",").some(tag => tag.trim() !== "*" && !/^"sha256-[0-9a-f]{64}"$/.test(tag.trim()))))
      return NextResponse.json({ error: "Invalid graph seed digest validator." }, { status: 400 });

    const headers = {
      ETag: etag,
      [GRAPH_SEED_DIGEST_HEADER]: archive.digest,
      "Cache-Control": "private, no-store",
      Vary: "If-None-Match",
    };
    if (validator?.split(",").some(tag => tag.trim() === etag || tag.trim() === "*"))
      return new Response(null, { status: 304, headers });

    proxyLog("info", "graph.seed.archive.ready", {
      graph: sink.graph, digest: archive.digest, sourceFileCount: archive.sourceFileCount,
      uncompressedBytes: archive.uncompressedBytes, compressedBytes: archive.compressedBytes,
    });
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "application/gzip",
        "Content-Disposition": 'attachment; filename="' + sink.archive + '"',
        "Content-Length": String(bytes.byteLength),
      },
    });
  } catch (error) {
    proxyLog("error", "graph.seed.archive.failed", {
      errorName: error instanceof Error ? error.name : "UnknownError",
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Could not load the prebuilt graph seed archive.",
    }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

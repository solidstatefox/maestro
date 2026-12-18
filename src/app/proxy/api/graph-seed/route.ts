import { NextResponse } from "next/server";
import { restoredDigestRecord } from "@/lib/digest-auth";
import { digestEndpoint } from "@/lib/digest-session-record";
import { buildGraphSeedArchives } from "@/lib/graph-seed-archive";
import { GRAPH_SEED_SINKS, GRAPH_SEED_DIGEST_HEADER, GRAPH_SEED_ETAG_PREFIX } from "@/constants";
import { proxyLog } from "@/lib/maestro-logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).origin === new URL(request.url).origin; }
  catch { return false; }
}

/** Deliver one of the seven authenticated, independently versioned RDF Sink archives. */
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

    const archives = await buildGraphSeedArchives(record.graphPrefix);
    const archive = archives[sink.graph];
    const etag = `"${GRAPH_SEED_ETAG_PREFIX}${archive.digest.slice("sha256:".length)}"`;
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
      quadCount: archive.quadCount, uncompressedBytes: archive.uncompressedBytes,
      compressedBytes: archive.bytes.byteLength,
    });
    return new Response(new Uint8Array(archive.bytes), {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${sink.archive}"`,
        "Content-Length": String(archive.bytes.byteLength),
        "X-Maestro-Graph-Quad-Count": String(archive.quadCount),
      },
    });
  } catch (error) {
    proxyLog("error", "graph.seed.archive.failed", {
      errorName: error instanceof Error ? error.name : "UnknownError",
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Could not build graph seed archive.",
    }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

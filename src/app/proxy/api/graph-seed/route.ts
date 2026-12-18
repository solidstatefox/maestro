import { NextResponse } from "next/server";
import { restoredDigestRecord } from "@/lib/digest-auth";
import { digestEndpoint } from "@/lib/digest-session-record";
import { buildGraphSeedArchive } from "@/lib/graph-seed-archive";
import { proxyLog } from "@/lib/maestro-logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).origin === new URL(request.url).origin; }
  catch { return false; }
}

/** One authenticated graph artifact, validated by the SHA-256 of its exact gzip bytes. */
export async function GET(request: Request): Promise<Response> {
  if (!sameOrigin(request))
    return NextResponse.json({ error: "Cross-origin graph seed requests are not allowed." }, { status: 403 });

  const record = restoredDigestRecord(request);
  if (!record)
    return NextResponse.json({ error: "A valid personal Digest session is required." }, { status: 401 });

  try {
    // Validate the stored SPARQL identity before using its graph prefix.
    digestEndpoint(record);
    const archive = await buildGraphSeedArchive(record.graphPrefix);
    const etag = `"sha256-${archive.digest.slice("sha256:".length)}"`;
    const validator = request.headers.get("if-none-match");
    if (validator && (validator.length > 1024 ||
        validator.split(",").some(tag => tag.trim() !== "*" && !/^"sha256-[0-9a-f]{64}"$/.test(tag.trim()))))
      return NextResponse.json({ error: "Invalid graph seed digest validator." }, { status: 400 });

    const headers = {
      ETag: etag,
      "X-Maestro-Graph-Digest": archive.digest,
      "Cache-Control": "private, no-store",
      Vary: "If-None-Match",
    };
    if (validator?.split(",").some(tag => tag.trim() === etag || tag.trim() === "*"))
      return new Response(null, { status: 304, headers });

    proxyLog("info", "graph.seed.archive.ready", {
      digest: archive.digest, sourceFileCount: archive.sourceFileCount,
      quadCount: archive.quadCount, uncompressedBytes: archive.uncompressedBytes,
      compressedBytes: archive.bytes.byteLength,
    });
    return new Response(new Uint8Array(archive.bytes), {
      status: 200,
      headers: {
        ...headers,
        "Content-Type": "application/gzip",
        "Content-Disposition": 'attachment; filename="maestro-graph.nq.gz"',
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

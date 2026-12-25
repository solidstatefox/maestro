import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { GRAPH_SEED_SINKS, GRAPH_SEED_ETAG_PREFIX, graphSeedArchiveName } from "@/constants";

type ArchiveRecord = {
  graph: string;
  file: string;
  digest: string;
  sourceFileCount: number;
  compressedBytes: number;
  uncompressedBytes: number;
};
type DigestManifest = { version: number; archives: Record<string, ArchiveRecord> };

function isNotModified(request: Request, etag: string, lastModified: string): boolean {
  // If-None-Match takes precedence over If-Modified-Since under HTTP semantics.
  // The browser forbids application code from setting If-None-Match directly.
  // Seed synchronization therefore supplies its persisted validator through
  // this same-origin application header; ordinary browser revalidation remains supported.
  const ifNoneMatch = request.headers.get("x-maestro-if-none-match") ?? request.headers.get("if-none-match");
  if (ifNoneMatch !== null) {
    return ifNoneMatch.split(",").some(value => {
      const candidate = value.trim();
      return candidate === "*" || candidate.replace(/^W\//, "") === etag;
    });
  }
  const ifModifiedSince = request.headers.get("if-modified-since");
  if (!ifModifiedSince) return false;
  const since = Date.parse(ifModifiedSince);
  const modified = Date.parse(lastModified);
  return Number.isFinite(since) && Number.isFinite(modified) &&
    Math.floor(modified / 1000) <= Math.floor(since / 1000);
}

/** Public same-origin delivery for deterministic build-generated graph files.
 * Both manifest and archives use stable URLs and standard HTTP ETag revalidation. */
export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  try {
    const { path } = await context.params;
    const requestedPath = Array.isArray(path) ? path.join("/") : "";
    const graphDirectory = resolve(process.cwd(), "graph");
    const manifestPath = resolve(graphDirectory, "digests.json");
    const [manifestBytes, manifestInfo] = await Promise.all([readFile(manifestPath), stat(manifestPath)]);
    const manifestLastModified = manifestInfo.mtime.toUTCString();
    const manifest = JSON.parse(manifestBytes.toString("utf8")) as DigestManifest;

    // The small manifest is revalidated on startup. Browsers retain its body
    // and ETag, so an unchanged build returns 304 rather than retransmitting it.
    if (requestedPath === "manifest.json") {
      const manifestEtag = '"sha256-' + createHash("sha256").update(manifestBytes).digest("hex") + '"';
      const headers = {
        ETag: manifestEtag,
        "Cache-Control": "public, no-cache, must-revalidate",
        "Last-Modified": manifestLastModified,
        "Content-Type": "application/json; charset=utf-8",
      };
      if (isNotModified(request, manifestEtag, manifestLastModified))
        return new Response(null, { status: 304, headers });
      return new Response(new Uint8Array(manifestBytes), {
        status: 200, headers: { ...headers, "Content-Length": String(manifestBytes.byteLength) },
      });
    }

    const sink = GRAPH_SEED_SINKS.find(item => graphSeedArchiveName(item.graph) === requestedPath);
    if (!sink)
      return NextResponse.json({ error: "Unknown graph archive path." }, { status: 404, headers: { "Cache-Control": "no-store" } });

    const archiveName = graphSeedArchiveName(sink.graph);
    const archive = manifest.archives?.[archiveName];
    if (manifest.version !== 1 || !archive || archive.graph !== sink.graph || archive.file !== archiveName ||
        !/^sha256:[a-f0-9]{64}$/.test(archive.digest))
      throw new Error("The build-generated graph digest entry is missing or invalid for " + sink.graph + ".");

    const archivePath = resolve(graphDirectory, archiveName);
    const [bytes, archiveInfo] = await Promise.all([readFile(archivePath), stat(archivePath)]);
    const archiveLastModified = archiveInfo.mtime.toUTCString();
    const actualDigest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
    if (bytes.byteLength !== archive.compressedBytes || actualDigest !== archive.digest)
      throw new Error("The build-generated graph archive does not match graph/digests.json for " + sink.graph + ".");

    // A strong ETag must describe the current representation, not merely a
    // possibly stale manifest entry. Verify the file before honoring a 304.
    const etag = '"' + GRAPH_SEED_ETAG_PREFIX + actualDigest.slice("sha256:".length) + '"';
    const cacheControl = "public, no-cache, must-revalidate";
    if (isNotModified(request, etag, archiveLastModified))
      return new Response(null, { status: 304, headers: {
        ETag: etag,
        "Last-Modified": archiveLastModified,
        "Cache-Control": cacheControl,
      } });

    return new Response(new Uint8Array(bytes), { status: 200, headers: {
      ETag: etag,
      "Last-Modified": archiveLastModified,
      "Cache-Control": cacheControl,
      "Content-Type": "application/gzip",
      "Content-Disposition": 'attachment; filename="' + archiveName.split("/").pop() + '"',
      "Content-Length": String(bytes.byteLength),
    } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Could not serve the graph archive.",
    }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

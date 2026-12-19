import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { GRAPH, GRAPH_SEED_SINKS, GRAPH_SEED_RUNTIME_DIRECTORY, resolveGraph, type GraphKey, type GraphSeedGraphKey } from "@/constants";
import { graphForPrefix } from "@/lib/personal-auth";
import { canParseRdfExtension, parseRdfDocument } from "@/lib/rdf-to-sparql";

type RdfTerm = { termType: string; value: string; language?: string; datatype?: { value: string } };
type RdfTriple = { subject: RdfTerm; predicate: RdfTerm; object: RdfTerm };
export type GraphSeedArchive = { bytes: Buffer; digest: string; sourceFileCount: number; quadCount: number; uncompressedBytes: number };
export type GraphSeedArchives = Record<GraphSeedGraphKey, GraphSeedArchive>;

const graphDirectory = () => resolve(process.cwd(), "graph");
const manifestPath = () => resolve(graphDirectory(), "manifest.json");
const RDF_EXTENSION = /\.(?:ttl|nt|n3|trig|nq|n4|rdf|rdfs|owl|xml)$/i;

function readGraphManifest(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("graph/manifest.json must map RDF filenames to destination graphs.");
  const result: Record<string, string> = {};
  for (const [filename, rawGraph] of Object.entries(value as Record<string, unknown>)) {
    if (!/^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/.test(filename) ||
        filename.split("/").some(part => part === "." || part === "..") ||
        filename === "manifest.json" || !RDF_EXTENSION.test(filename))
      throw new Error(`Invalid RDF filename in graph/manifest.json: ${filename}`);
    if (typeof rawGraph !== "string" || !rawGraph.trim())
      throw new Error(`Graph for ${filename} must be a non-empty string.`);
    result[filename] = rawGraph.trim().replace(/\\:/g, ":");
  }
  return result;
}

function destinationGraph(raw: string, base: string): string {
  if (/^[a-z][a-z0-9+.-]*:[^\s<>"{}|^\x60\\]+$/i.test(raw)) return raw;
  if (!Object.values(GRAPH).includes(raw as GraphKey))
    throw new Error(`Unknown graph registry key in manifest: ${raw}`);
  return resolveGraph(raw as GraphKey, base);
}

function sinkKey(raw: string): GraphSeedGraphKey {
  if (!GRAPH_SEED_SINKS.some(sink => sink.graph === raw))
    throw new Error(`Graph manifest destination is not one of the seven managed RDF Sink graphs: ${raw}`);
  return raw as GraphSeedGraphKey;
}

function termKey(term: RdfTerm): string {
  return [term.termType, term.value, term.language ?? "", term.datatype?.value ?? ""].join("\u0000");
}

function canonicalArchive(nquads: string, sourceFileCount: number, quadCount: number): GraphSeedArchive {
  const canonicalNQuads = nquads.split("\n").filter(Boolean).sort().join("\n") + (nquads.trim() ? "\n" : "");
  const bytes = gzipSync(Buffer.from(canonicalNQuads, "utf8"), { level: 9 });
  // Normalize RFC 1952 timestamp and OS fields so the artifact hash is stable across hosts.
  bytes.writeUInt32LE(0, 4);
  bytes[9] = 255;
  const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  return { bytes, digest, sourceFileCount, quadCount, uncompressedBytes: Buffer.byteLength(canonicalNQuads) };
}

/** Build seven deterministic N-Quads gzip artifacts, one per managed graph. */
async function buildGraphSeedArchivesUncached(graphPrefix: string): Promise<GraphSeedArchives> {
  const root = graphDirectory();
  const manifest = readGraphManifest(JSON.parse(await readFile(manifestPath(), "utf8")));
  const base = graphForPrefix(graphPrefix);
  const files = Object.keys(manifest).filter(file => RDF_EXTENSION.test(file)).sort();
  if (!files.length) throw new Error("graph/manifest.json contains no RDF seed documents.");

  const { Writer, DataFactory } = await import("n3");
  const writers = new Map<GraphSeedGraphKey, { writer: InstanceType<typeof Writer>; sourceFileCount: number; quadCount: number }>();
  for (const sink of GRAPH_SEED_SINKS)
    writers.set(sink.graph, { writer: new Writer({ format: "N-Quads" }), sourceFileCount: 0, quadCount: 0 });

  for (const file of files) {
    const graphKey = sinkKey(manifest[file]);
    const extension = file.slice(file.lastIndexOf(".")).toLowerCase();
    if (!canParseRdfExtension(extension)) throw new Error(`No RDF parser is available for graph seed file ${file}.`);
    const content = await readFile(resolve(root, file), "utf8");
    const parsed = await parseRdfDocument(content, extension, `https://maestro.invalid/graph/${file}`);
    const graph = DataFactory.namedNode(destinationGraph(manifest[file], base));
    const blankNodePrefix = createHash("sha256").update(file).digest("hex").slice(0, 16);
    const remap = (term: RdfTerm) => term.termType === "BlankNode"
      ? DataFactory.blankNode(`${blankNodePrefix}_${term.value}`) : term;
    const quads = (parsed as RdfTriple[]).map(triple => ({
      subject: remap(triple.subject), predicate: remap(triple.predicate),
      object: remap(triple.object), graph,
    })).sort((a, b) => {
      const left = [termKey(a.subject), termKey(a.predicate), termKey(a.object)].join("\u0001");
      const right = [termKey(b.subject), termKey(b.predicate), termKey(b.object)].join("\u0001");
      return left < right ? -1 : left > right ? 1 : 0;
    });
    const target = writers.get(graphKey)!;
    target.sourceFileCount++;
    for (const quad of quads) {
      target.writer.addQuad({
        subject: quad.subject as never, predicate: quad.predicate as never,
        object: quad.object as never, graph: quad.graph,
      } as never);
      target.quadCount++;
    }
  }

  const result = {} as GraphSeedArchives;
  for (const sink of GRAPH_SEED_SINKS) {
    const target = writers.get(sink.graph)!;
    if (!target.sourceFileCount) throw new Error(`No RDF seed documents are mapped to ${sink.graph}.`);
    const nquads = await new Promise<string>((resolveText, reject) => {
      target.writer.end((error, value) => error ? reject(error) : resolveText(value ?? ""));
    });
    result[sink.graph] = canonicalArchive(nquads, target.sourceFileCount, target.quadCount);
  }

  // Vercel Function instances expose /tmp as writable, ephemeral scratch space.
  // Namespace by authenticated graph prefix; cold instances rebuild these files.
  const graphPrefixDigest = createHash("sha256").update(graphPrefix).digest("hex");
  const runtimeDirectory = resolve(GRAPH_SEED_RUNTIME_DIRECTORY, graphPrefixDigest);
  await mkdir(runtimeDirectory, { recursive: true });
  const digests: Record<string, string> = {};
  const artifacts: Record<string, {
    graph: GraphSeedGraphKey; file: string; digest: string;
    sourceFileCount: number; quadCount: number; compressedBytes: number; uncompressedBytes: number;
  }> = {};
  for (const sink of GRAPH_SEED_SINKS) {
    const item = result[sink.graph];
    await writeFile(resolve(runtimeDirectory, sink.archive), item.bytes);
    digests[sink.archive] = item.digest;
    artifacts[sink.archive] = {
      graph: sink.graph, file: sink.archive, digest: item.digest,
      sourceFileCount: item.sourceFileCount, quadCount: item.quadCount,
      compressedBytes: item.bytes.byteLength, uncompressedBytes: item.uncompressedBytes,
    };
  }
  const digestManifest = { version: 1, graphPrefixDigest, digests };
  await writeFile(resolve(runtimeDirectory, "digests.json"),
    JSON.stringify(digestManifest, null, 2) + "\n", "utf8");
  const runtimeManifest = { ...digestManifest, artifacts };
  const manifestDigest = createHash("sha256").update(JSON.stringify(runtimeManifest)).digest("hex");
  await writeFile(resolve(runtimeDirectory, "manifest.json"),
    JSON.stringify({ ...runtimeManifest, manifestDigest: "sha256:" + manifestDigest }, null, 2) + "\n", "utf8");
  return result;
}

/** Reuse immutable per-deployment archive sets across requests in one Function instance. */
const graphSeedArchiveBuilds = new Map<string, Promise<GraphSeedArchives>>();
export function buildGraphSeedArchives(graphPrefix: string): Promise<GraphSeedArchives> {
  const cached = graphSeedArchiveBuilds.get(graphPrefix);
  if (cached) return cached;
  const pending = buildGraphSeedArchivesUncached(graphPrefix);
  graphSeedArchiveBuilds.set(graphPrefix, pending);
  if (graphSeedArchiveBuilds.size > 4) {
    const oldest = graphSeedArchiveBuilds.keys().next().value;
    if (oldest && oldest !== graphPrefix) graphSeedArchiveBuilds.delete(oldest);
  }
  void pending.catch(() => {
    if (graphSeedArchiveBuilds.get(graphPrefix) === pending) graphSeedArchiveBuilds.delete(graphPrefix);
  });
  return pending;
}
/** Backwards-compatible aggregate artifact for callers not yet migrated to per-graph delivery. */
export async function buildGraphSeedArchive(graphPrefix: string): Promise<GraphSeedArchive> {
  const archives = await buildGraphSeedArchives(graphPrefix);
  const chunks = GRAPH_SEED_SINKS.map(sink => archives[sink.graph].bytes);
  const { gunzipSync } = await import("node:zlib");
  const nquads = chunks.map(bytes => gunzipSync(bytes).toString("utf8")).join("");
  return canonicalArchive(nquads, GRAPH_SEED_SINKS.reduce((sum, sink) => sum + archives[sink.graph].sourceFileCount, 0),
    GRAPH_SEED_SINKS.reduce((sum, sink) => sum + archives[sink.graph].quadCount, 0));
}

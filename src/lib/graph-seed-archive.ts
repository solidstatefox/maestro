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

function tarOctal(value: number, length: number): Buffer {
  return Buffer.from(value.toString(8).padStart(length - 1, "0") + "\0", "ascii");
}

/** A deterministic USTAR archive. Paths are retained so the browser can flatten
 * them without losing distinct resources that share a basename. */
function tarEntry(path: string, content: Buffer): Buffer {
  const name = Buffer.from(path, "utf8");
  if (name.length > 100) throw new Error(`Graph seed path exceeds USTAR filename limit: ${path}`);
  const header = Buffer.alloc(512, 0);
  name.copy(header, 0);
  tarOctal(0o644, 8).copy(header, 100);
  tarOctal(0, 8).copy(header, 108);
  tarOctal(0, 8).copy(header, 116);
  tarOctal(content.byteLength, 12).copy(header, 124);
  tarOctal(0, 12).copy(header, 136);
  header.fill(0x20, 148, 156);
  header[156] = 0x30;
  Buffer.from("ustar\0", "ascii").copy(header, 257);
  Buffer.from("00", "ascii").copy(header, 263);
  Buffer.from("maestro", "ascii").copy(header, 265);
  Buffer.from("maestro", "ascii").copy(header, 297);
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  tarOctal(checksum, 8).copy(header, 148);
  const padding = (512 - content.byteLength % 512) % 512;
  return Buffer.concat([header, content, Buffer.alloc(padding)]);
}

function graphTarGzip(entries: Array<{path:string;content:Buffer}>): {bytes:Buffer;uncompressedBytes:number} {
  const tar = Buffer.concat([...entries.map(entry => tarEntry(entry.path, entry.content)), Buffer.alloc(1024)]);
  const bytes = gzipSync(tar, {level:9,mtime:0});
  bytes.writeUInt32LE(0, 4);
  bytes[9] = 255;
  return {bytes,uncompressedBytes:tar.byteLength};
}

/** Build seven deterministic graph-directory tar.gz artifacts. */
async function buildGraphSeedArchivesUncached(graphPrefix: string): Promise<GraphSeedArchives> {
  const root = graphDirectory();
  const manifest = readGraphManifest(JSON.parse(await readFile(manifestPath(), "utf8")));
  const base = graphForPrefix(graphPrefix);
  const files = Object.keys(manifest).sort();
  if (!files.length) throw new Error("graph/manifest.json contains no RDF seed documents.");

  const entries = new Map<GraphSeedGraphKey, Array<{path:string;content:Buffer}>>();
  const quadCounts = new Map<GraphSeedGraphKey, number>();
  for (const sink of GRAPH_SEED_SINKS) { entries.set(sink.graph, []); quadCounts.set(sink.graph, 0); }
  for (const file of files) {
    const graphKey = sinkKey(manifest[file]);
    const extension = file.slice(file.lastIndexOf(".")).toLowerCase();
    if (!canParseRdfExtension(extension)) throw new Error(`No RDF parser is available for graph seed file ${file}.`);
    const content = await readFile(resolve(root, file));
    const parsed = await parseRdfDocument(content.toString("utf8"), extension, `https://maestro.invalid/graph/${file}`);
    const expectedGraph = destinationGraph(manifest[file], base);
    if (!expectedGraph) throw new Error("Could not resolve destination graph.");
    entries.get(graphKey)!.push({path:file,content});
    quadCounts.set(graphKey, quadCounts.get(graphKey)! + (parsed as RdfTriple[]).length);
  }

  const result = {} as GraphSeedArchives;
  for (const sink of GRAPH_SEED_SINKS) {
    const sourceFiles = entries.get(sink.graph)!;
    if (!sourceFiles.length) throw new Error(`No RDF seed documents are mapped to ${sink.graph}.`);
    const archive = graphTarGzip(sourceFiles);
    result[sink.graph] = {
      bytes:archive.bytes,
      digest:`sha256:${createHash("sha256").update(archive.bytes).digest("hex")}`,
      sourceFileCount:sourceFiles.length,
      quadCount:quadCounts.get(sink.graph)!,
      uncompressedBytes:archive.uncompressedBytes,
    };
  }

  const graphPrefixDigest = createHash("sha256").update(graphPrefix).digest("hex");
  const runtimeDirectory = resolve(GRAPH_SEED_RUNTIME_DIRECTORY, graphPrefixDigest);
  await mkdir(runtimeDirectory, {recursive:true});
  const digests:Record<string,string> = {};
  const artifacts:Record<string,{graph:GraphSeedGraphKey;file:string;digest:string;sourceFileCount:number;quadCount:number;compressedBytes:number;uncompressedBytes:number}> = {};
  for (const sink of GRAPH_SEED_SINKS) {
    const item = result[sink.graph];
    await writeFile(resolve(runtimeDirectory,sink.archive),item.bytes);
    digests[sink.archive] = item.digest;
    artifacts[sink.archive] = {graph:sink.graph,file:sink.archive,digest:item.digest,
      sourceFileCount:item.sourceFileCount,quadCount:item.quadCount,
      compressedBytes:item.bytes.byteLength,uncompressedBytes:item.uncompressedBytes};
  }
  const digestManifest = {version:1,graphPrefixDigest,digests};
  await writeFile(resolve(runtimeDirectory,"digests.json"),JSON.stringify(digestManifest,null,2)+"\n","utf8");
  const runtimeManifest = {...digestManifest,artifacts};
  const manifestDigest = createHash("sha256").update(JSON.stringify(runtimeManifest)).digest("hex");
  await writeFile(resolve(runtimeDirectory,"manifest.json"),JSON.stringify({...runtimeManifest,manifestDigest:"sha256:"+manifestDigest},null,2)+"\n","utf8");
  return result;
}

const graphSeedArchiveBuilds = new Map<string,Promise<GraphSeedArchives>>();
export function buildGraphSeedArchives(graphPrefix:string):Promise<GraphSeedArchives>{
  const cached=graphSeedArchiveBuilds.get(graphPrefix);
  if(cached)return cached;
  const pending=buildGraphSeedArchivesUncached(graphPrefix);
  graphSeedArchiveBuilds.set(graphPrefix,pending);
  if(graphSeedArchiveBuilds.size>4){const oldest=graphSeedArchiveBuilds.keys().next().value;if(oldest&&oldest!==graphPrefix)graphSeedArchiveBuilds.delete(oldest);}
  void pending.catch(()=>{if(graphSeedArchiveBuilds.get(graphPrefix)===pending)graphSeedArchiveBuilds.delete(graphPrefix);});
  return pending;
}

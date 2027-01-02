"use client";
// TODO(MAESTRO-POLICY-OUTLIER-KINDS): Revisit Kinds-specific discovery separately; preserve its login/bootstrap pattern semantics.
import { GRAPH, resolveGraph } from "@/constants";
/**
 * Shapes-driven Kinds discovery at login deliberately uses ordinary SPARQL.
 * There is no FCT <query>/<view> (and hence no browsed virtual data graph or
 * focus node) to apply Kinds to at this stage. The W3C SHACL UI discussion of
 * shapes-only/query-UI initialization remains open:
 * https://github.com/w3c/data-shapes/issues/609
 *
 * Consequently, do NOT run SHACL validation/rendering here. Discover all
 * mui:KindProvider declarations from the personal policies graph, deserialize
 * their mui:pattern literals once into Maestro's native TypeScript Kind model,
 * and apply the patterns to the active FCT query only later.
 */
import { personalContext, selectPersonal, type PersonalTransportAuthority } from "@/lib/client-personal-sparql";
import { hydrateMaestroKinds, clearMaestroKinds } from "@/lib/maestro-kinds";
import { createSparqlBuilder } from "@/lib/sparql-builder";

const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const iri = (value: string) => `<${value.replace(/[<>"{}|^`\\\s]/g, "")}>`;

let loadedEntries: {id:string;pattern:string}[] = [];
let loadedVerified=false;
export function currentSessionKinds(){return loadedVerified?loadedEntries:[];}
export function restoreSessionKinds(addr:string,base:string,entries:{id:string;pattern:string}[],verified=true):void{
  loadedEntries=entries;loadedVerified=verified;
  if(verified)hydrateMaestroKinds(entries);else clearMaestroKinds();
}
let generation = 0;
const inFlight = new Map<string, Promise<{id:string;pattern:string}[]>>();

export async function loadMaestroKinds(signal?: AbortSignal, authority: PersonalTransportAuthority = "view", options:{apply?:boolean}={}): Promise<{id:string;pattern:string}[]> {
  if (authority === "personal-initialization" && !signal) throw new Error("Kinds initialization requires its XState signal.");
  const ctx = await personalContext();
  const key = JSON.stringify([ctx.addr,ctx.base]);
  // Always re-read the authoritative provider list during seeding. The
  // saved session snapshot is a comparison baseline, never freshness proof.
  const existing = inFlight.get(key);
  if (existing) return existing;
  const currentGeneration = generation;
  const task = (async () => {
    // Deliberately NOT limited to a hardcoded Kinds provider IRI: new
    // registered mui:KindProvider resources participate without a build step.
    // OPTIONAL retains provider-declared text/blank Kinds without regexes.
    const query = createSparqlBuilder().buildQuery({
      kind:"select",
      distinct:true,
      projections:["?provider","?kind","?pattern"],
      where:["GRAPH "+iri(resolveGraph(GRAPH.SHACL_POLICIES, ctx.base))+" {\n"+
        "?provider "+iri(RDF_TYPE)+" "+iri(MUI+"KindProvider")+" ;\n"+
        "          "+iri(MUI+"widget")+" ?kind .\n"+
        "?kind "+iri(RDF_TYPE)+" "+iri(MUI+"Kind")+" .\n"+
        "OPTIONAL { ?kind "+iri(MUI+"pattern")+" ?pattern . }\n"+
        "}"],
      orderBy:["?provider","?kind","?pattern"],
    });
    const rows = await selectPersonal(query, ctx, signal,"client-kinds:loadMaestroKinds",authority,{tab:"personal",ribbon:"session"});
    if (signal?.aborted || currentGeneration !== generation) return [];
    const entries = rows.flatMap((row) => {
      if (row.provider?.type !== "uri" || row.kind?.type !== "uri") return [];
      const kindUri = row.kind.value;
      const pattern = row.pattern?.value;
      if (!kindUri || typeof pattern !== "string" || row.pattern?.type !== "literal") return [];
      const kindId = kindUri.slice(Math.max(kindUri.lastIndexOf("/"), kindUri.lastIndexOf("#")) + 1);
      return [{ id: kindId, pattern }];
    });
    if(options.apply!==false)restoreSessionKinds(ctx.addr,ctx.base,entries);
    return entries;
  })();
  inFlight.set(key, task);
  try { return await task; }
  finally { if (inFlight.get(key) === task) inFlight.delete(key); }
}

export function resetMaestroKinds(): void {
  generation++;
  loadedEntries=[];
  loadedVerified=false;
  inFlight.clear();
  clearMaestroKinds();
}
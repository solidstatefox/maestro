import { GRAPH, resolveGraph } from "@/constants";
import { askPersonal, personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { initializeMaestroStorage, maestroStorageGetPersistent } from "@/lib/maestro-storage";
import { flattenGraphServerDirectory, readGraphServerDirectory, updateGraphServerUrlParameters } from "@/lib/graph-server-directory";
import { readBrowserSeedTriples } from "@/lib/client-graph-seed";
import type { MaestroQueryScope } from "@/lib/app-lifecycle/query-view-ownership";

const SCHEMA = "https://schema.org/";
const HYDRA = "http://www.w3.org/ns/hydra/core#";
const LEGACY_STORAGE_PREFIX = "graph-server-url-parameters:v1:";
export type GraphServerUrlParameterMapping = {
  variable: string;
  property: string;
  required: boolean;
  defaultValue: string;
};
export type GraphServerUrlParameterTemplate = {
  endpoint: string;
  template: string;
  mappings: GraphServerUrlParameterMapping[];
};
export type GraphServerUrlParameterSettings = GraphServerUrlParameterTemplate & {
  values: Record<string, string>;
};

async function readLegacyGraphServerUrlParameterValues(endpoint: string): Promise<Record<string, string>> {
  const raw = await maestroStorageGetPersistent(LEGACY_STORAGE_PREFIX + endpoint.trim());
  if (!raw) return {};
  try {
    const value = JSON.parse(raw) as { endpoint?: string; values?: Record<string, string> };
    return value.endpoint === endpoint && value.values && typeof value.values === "object" && !Array.isArray(value.values)
      ? Object.fromEntries(Object.entries(value.values).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
      : {};
  } catch { return {}; }
}

function iri(value: string): string {
  if (!/^https?:\/\//i.test(value)) throw new Error("Invalid graph-server endpoint URL.");
  return "<" + value.replace(/[<>\\]/g, "") + ">";
}

function templateFromSeed(endpoint: string, triples: Awaited<ReturnType<typeof readBrowserSeedTriples>>): GraphServerUrlParameterTemplate | null {
  const server = triples.find(row => row.predicate.value === SCHEMA + "url" && row.object.value === endpoint)?.subject.value;
  if (!server) return null;
  const templateNode = triples.find(row => row.subject.value === server && row.predicate.value === HYDRA + "search")?.object.value;
  if (!templateNode) return null;
  const template = triples.find(row => row.subject.value === templateNode && row.predicate.value === HYDRA + "template")?.object.value;
  if (typeof template !== "string" || template.split("{?")[0] !== endpoint) return null;
  const mappings = triples.filter(row => row.subject.value === templateNode && row.predicate.value === HYDRA + "mapping")
    .map(row => {
      const node = row.object.value;
      const field = (predicate: string) => triples.find(item => item.subject.value === node && item.predicate.value === predicate)?.object;
      return {
        variable: field(HYDRA + "variable")?.value ?? "",
        property: field(HYDRA + "property")?.value ?? "",
        required: ["true", "1"].includes(field(HYDRA + "required")?.value ?? ""),
        defaultValue: field(SCHEMA + "defaultValue")?.value ?? "",
      };
    }).filter(row => /^[A-Za-z][A-Za-z0-9._~-]*$/.test(row.variable) && /^[A-Za-z][A-Za-z0-9+.-]*:/.test(row.property));
  return mappings.length ? { endpoint, template, mappings } : null;
}

/** Discover parameters from the selected graph-server Resource in the personal Graphs graph.
 * ASK is deliberately first: endpoints without Hydra metadata remain invisible to the UI.
 */
export async function loadGraphServerUrlParameterTemplate(
  endpoint: string, signal: AbortSignal, scope: MaestroQueryScope,
): Promise<GraphServerUrlParameterTemplate | null> {
  // Built-in endpoint metadata is shipped as immutable RDF seed data, so
  // Configure works before authentication and before personal graph sync.
  const seeded = templateFromSeed(endpoint, await readBrowserSeedTriples(GRAPH.GRAPHS, signal));
  if (seeded) {
    const current = await readGraphServerUrlParameterSettings(endpoint);
    const legacyValues: Record<string, string> = current ? {} : await readLegacyGraphServerUrlParameterValues(endpoint);
    await updateGraphServerUrlParameters(endpoint, {
      template: seeded.template, mappings: seeded.mappings,
      values: Object.fromEntries(seeded.mappings.map(mapping => [mapping.variable,
        current?.values?.[mapping.variable] ?? legacyValues[mapping.variable] ?? mapping.defaultValue])),
    });
    return seeded;
  }
  const ctx = await personalContext();
  const graph = resolveGraph(GRAPH.GRAPHS, ctx.base);
  const server = "?server";
  const queryBody = `GRAPH <${graph}> { ${server} <${SCHEMA}url> ${iri(endpoint)} ; <${HYDRA}search> ?iriTemplate . ?iriTemplate <${HYDRA}template> ?template ; <${HYDRA}mapping> ?mapping . ?mapping <${HYDRA}variable> ?variable ; <${HYDRA}property> ?property . }`;
  const ask = await askPersonal("ASK WHERE { " + queryBody + " }", ctx, signal, "GraphServerUrlParameters:ASK", scope);
  if (!ask) return null;
  const selectQuery = `SELECT ?template ?variable ?property ?required ?defaultValue WHERE { GRAPH <${graph}> { ?server <${SCHEMA}url> ${iri(endpoint)} ; <${HYDRA}search> ?iriTemplate . ?iriTemplate <${HYDRA}template> ?template ; <${HYDRA}mapping> ?mapping . ?mapping <${HYDRA}variable> ?variable ; <${HYDRA}property> ?property . OPTIONAL { ?mapping <${HYDRA}required> ?required } OPTIONAL { ?mapping <${SCHEMA}defaultValue> ?defaultValue } } }`;
  const rows = await selectPersonal(selectQuery, ctx, signal, "GraphServerUrlParameters:Read", "view", scope);
  const template = rows[0]?.template?.value;
  if (typeof template !== "string" || template.split("{?")[0] !== endpoint) return null;
  const mappings = rows.map(row => ({
    variable: row.variable?.value ?? "",
    property: row.property?.value ?? "",
    required: row.required?.value === "true" || row.required?.value === "1",
    defaultValue: row.defaultValue?.value ?? "",
  })).filter(row => /^[A-Za-z][A-Za-z0-9._~-]*$/.test(row.variable) && /^[A-Za-z][A-Za-z0-9+.-]*:/.test(row.property));
  if (!mappings.length) return null;
  const current = await readGraphServerUrlParameterSettings(endpoint);
  const legacyValues: Record<string, string> = current ? {} : await readLegacyGraphServerUrlParameterValues(endpoint);
  await updateGraphServerUrlParameters(endpoint, {
    template, mappings,
    values: Object.fromEntries(mappings.map(mapping => [mapping.variable,
      current?.values?.[mapping.variable] ?? legacyValues[mapping.variable] ?? mapping.defaultValue])),
  });
  return { endpoint, template, mappings };
}

export async function readGraphServerUrlParameterSettings(endpoint: string): Promise<GraphServerUrlParameterSettings | null> {
  await initializeMaestroStorage();
  const entry = flattenGraphServerDirectory(readGraphServerDirectory()).find(item => item.url === endpoint);
  const value = entry?.urlParameters;
  return value?.mappings.length ? { endpoint, template: value.template, mappings: value.mappings, values: value.values } : null;
}
export async function writeGraphServerUrlParameterSettings(value: GraphServerUrlParameterSettings): Promise<void> {
  const saved = await updateGraphServerUrlParameters(value.endpoint, {
    template: value.template, mappings: value.mappings, values: value.values,
  });
  if (!saved) throw new Error("This graph server is not present in the IndexedDB graph-server directory.");
}

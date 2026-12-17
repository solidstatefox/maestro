import { GRAPH, resolveGraph } from "@/constants";
import { askPersonal, personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { maestroStorageGetPersistent, maestroStorageSetPersistent } from "@/lib/maestro-storage";
import type { MaestroQueryScope } from "@/lib/app-lifecycle/query-view-ownership";

const SCHEMA = "https://schema.org/";
const HYDRA = "http://www.w3.org/ns/hydra/core#";
const STORAGE_PREFIX = "graph-server-url-parameters:v1:";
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
export const graphServerUrlParameterStorageKey = (endpoint: string) => STORAGE_PREFIX + endpoint.trim();

function iri(value: string): string {
  if (!/^https?:\/\//i.test(value)) throw new Error("Invalid graph-server endpoint URL.");
  return "<" + value.replace(/[<>\\]/g, "") + ">";
}

/** Discover parameters from the selected graph-server Resource in the personal Graphs graph.
 * ASK is deliberately first: endpoints without Hydra metadata remain invisible to the UI.
 */
export async function loadGraphServerUrlParameterTemplate(
  endpoint: string, signal: AbortSignal, scope: MaestroQueryScope,
): Promise<GraphServerUrlParameterTemplate | null> {
  const ctx = await personalContext();
  const graph = resolveGraph(GRAPH.GRAPHS, ctx.base);
  const server = "?server";
  const queryBody = `GRAPH <${graph}> { ${server} <${SCHEMA}url> ${iri(endpoint)} ; <${HYDRA}search> ?iriTemplate . ?iriTemplate <${HYDRA}template> ?template ; <${HYDRA}mapping> ?mapping . ?mapping <${HYDRA}variable> ?variable ; <${HYDRA}property> ?property . }`;
  const ask = await askPersonal("ASK WHERE { " + queryBody + " }", ctx, signal, "GraphServerUrlParameters:ASK", scope);
  if (!ask) return null;
  const selectQuery = `SELECT ?template ?variable ?property ?required ?defaultValue WHERE { GRAPH <${graph}> { ?server <${SCHEMA}url> ${iri(endpoint)} ; <${HYDRA}search> ?iriTemplate . ?iriTemplate <${HYDRA}template> ?template ; <${HYDRA}mapping> ?mapping . ?mapping <${HYDRA}variable> ?variable ; <${HYDRA}property> ?property . OPTIONAL { ?mapping <${HYDRA}required> ?required } OPTIONAL { ?mapping <${SCHEMA}defaultValue> ?defaultValue } } }`;
  const rows = await selectPersonal(selectQuery, ctx, signal, "GraphServerUrlParameters:Read", "view", scope);
  const template = rows[0]?.template?.value;
  if (typeof template !== "string" || !template.startsWith(endpoint)) return null;
  const mappings = rows.map(row => ({
    variable: row.variable?.value ?? "",
    property: row.property?.value ?? "",
    required: row.required?.value === "true" || row.required?.value === "1",
    defaultValue: row.defaultValue?.value ?? "",
  })).filter(row => /^[A-Za-z][A-Za-z0-9._~-]*$/.test(row.variable) && /^https?:\/\//i.test(row.property));
  if (!mappings.length) return null;
  return { endpoint, template, mappings };
}

export async function readGraphServerUrlParameterSettings(endpoint: string): Promise<GraphServerUrlParameterSettings | null> {
  const raw = await maestroStorageGetPersistent(graphServerUrlParameterStorageKey(endpoint));
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as GraphServerUrlParameterSettings;
    if (value.endpoint !== endpoint || !value.template || !Array.isArray(value.mappings) ||
        !value.values || typeof value.values !== "object") return null;
    return value;
  } catch { return null; }
}
export async function writeGraphServerUrlParameterSettings(value: GraphServerUrlParameterSettings): Promise<void> {
  await maestroStorageSetPersistent(graphServerUrlParameterStorageKey(value.endpoint), JSON.stringify(value));
}

async function configuredAddress(address: string): Promise<string> {
  const marked = address.startsWith("@");
  const endpoint = marked ? address.slice(1) : address;
  let url: URL;
  try { url = new URL(endpoint); } catch { return address; }
  const settings = await readGraphServerUrlParameterSettings(url.toString());
  if (!settings) return address;
  for (const mapping of settings.mappings) {
    const value = settings.values[mapping.variable]?.trim() ?? "";
    if (value) url.searchParams.set(mapping.variable, value);
    else if (mapping.required) throw new Error(`Graph-server URL parameter "${mapping.variable}" is required.`);
    else url.searchParams.delete(mapping.variable);
  }
  return (marked ? "@" : "") + url.toString();
}

/** Apply only parameter names declared by the selected Resource's Hydra mappings.
 * Supports the SPARQL proxy's JSON addr and FCT's query/@addr attribute.
 */
export async function applyGraphServerUrlParametersToRequestBody(body: string): Promise<string> {
  let payload: Record<string, unknown> | null = null;
  try { payload = JSON.parse(body) as Record<string, unknown>; } catch { /* XML body */ }
  if (payload) {
    if (typeof payload.addr === "string") {
      payload.addr = await configuredAddress(payload.addr);
      return JSON.stringify(payload);
    }
    if (typeof payload.queryXml === "string") {
      const xml = payload.queryXml;
      const match = /(<query\b[^>]*\baddr\s*=\s*)(["'])(.*?)\2/i.exec(xml);
      if (!match) return body;
      const next = await configuredAddress(match[3].replace(/&amp;/g,"&").replace(/&quot;/g,'"'));
      payload.queryXml = xml.slice(0,match.index) + match[1] + match[2] + next.replace(/&/g,"&amp;") + match[2] + xml.slice(match.index+match[0].length);
      return JSON.stringify(payload);
    }
    return body;
  }
  const match = /(<query\b[^>]*\baddr\s*=\s*)(["'])(.*?)\2/i.exec(body);
  if (!match) return body;
  const next = await configuredAddress(match[3].replace(/&amp;/g,"&").replace(/&quot;/g,'"'));
  return body.slice(0,match.index) + match[1] + match[2] + next.replace(/&/g,"&amp;") + match[2] + body.slice(match.index+match[0].length);
}

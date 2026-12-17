import { maestroStorageGetPersistent } from "@/lib/maestro-storage";

type StoredUrlParameterMapping = { variable: string; required: boolean };
type StoredUrlParameterSettings = {
  endpoint: string;
  mappings: StoredUrlParameterMapping[];
  values: Record<string,string>;
};
const STORAGE_PREFIX = "graph-server-url-parameters:v1:";

async function readSettings(endpoint: string): Promise<StoredUrlParameterSettings | null> {
  const raw = await maestroStorageGetPersistent(STORAGE_PREFIX + endpoint.trim());
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as StoredUrlParameterSettings;
    if (value.endpoint !== endpoint || !Array.isArray(value.mappings) || !value.values ||
        typeof value.values !== "object") return null;
    return value;
  } catch { return null; }
}

async function configuredAddress(address: string): Promise<string> {
  // FCT addr is graph@server, not merely @server. Preserve the complete graph
  // component while applying Hydra parameters to the server URL only.
  const delimiter = address.indexOf("@");
  const graphPrefix = delimiter >= 0 ? address.slice(0, delimiter + 1) : "";
  const endpoint = delimiter >= 0 ? address.slice(delimiter + 1) : address;
  let url: URL;
  try { url = new URL(endpoint); } catch { return address; }
  const settings = await readSettings(url.toString());
  if (!settings) return address;
  for (const mapping of settings.mappings) {
    const value = settings.values[mapping.variable]?.trim() ?? "";
    if (value) url.searchParams.set(mapping.variable, value);
    else if (mapping.required) throw new Error(`Graph-server URL parameter "${mapping.variable}" is required.`);
    else url.searchParams.delete(mapping.variable);
  }
  return graphPrefix + url.toString();
}

/** Apply only URL parameter names declared by the selected Resource's Hydra mappings. */
export async function applyGraphServerUrlParametersToRequestBody(body: string): Promise<string> {
  let payload: Record<string, unknown> | null = null;
  try { payload = JSON.parse(body) as Record<string, unknown>; } catch { /* XML body */ }
  if (payload) {
    let changed = false;
    if (typeof payload.addr === "string") {
      const next = await configuredAddress(payload.addr);
      if (next !== payload.addr) { payload.addr = next; changed = true; }
    }
    if (typeof payload.queryXml === "string") {
      const xml = payload.queryXml;
      const match = /(<query\b[^>]*\baddr\s*=\s*)(["'])(.*?)\2/i.exec(xml);
      if (match) {
        const next = await configuredAddress(match[3].replace(/&amp;/g,"&").replace(/&quot;/g,'"'));
        if (next !== match[3]) {
          payload.queryXml = xml.slice(0,match.index) + match[1] + match[2] + next.replace(/&/g,"&amp;") + match[2] + xml.slice(match.index+match[0].length);
          changed = true;
        }
      }
    }
    return changed ? JSON.stringify(payload) : body;
  }
  const match = /(<query\b[^>]*\baddr\s*=\s*)(["'])(.*?)\2/i.exec(body);
  if (!match) return body;
  const next = await configuredAddress(match[3].replace(/&amp;/g,"&").replace(/&quot;/g,'"'));
  return body.slice(0,match.index) + match[1] + match[2] + next.replace(/&/g,"&amp;") + match[2] + body.slice(match.index+match[0].length);
}

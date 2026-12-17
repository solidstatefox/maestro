const endpoints = [
  "https://query-next.wikidata.org/sparql",
  "https://query-scholarly-next.wikidata.org/sparql",
];
const query = "SELECT * WHERE { ?s ?p ?o } LIMIT 1";
for (const endpoint of endpoints) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/sparql-query",
      "Accept": "application/qlever-results+json",
      "User-Agent": "Maestro WDQS QLever probe verification (https://github.com/solidstatefox/maestro)",
    },
    body: query,
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  const contentType = response.headers.get("content-type") ?? "";
  const text = await response.text();
  if (!response.ok) throw new Error(`${endpoint}: HTTP ${response.status}; content-type=${contentType}; response=${text.slice(0,1200)}`);
  if (!/^application\/qlever-results\+json(?:\s*;|$)/i.test(contentType.trim()))
    throw new Error(`${endpoint}: expected application/qlever-results+json, received ${contentType || "(missing)"}`);
  let result;
  try { result = JSON.parse(text); } catch (error) { throw new Error(`${endpoint}: malformed QLever JSON: ${error}`); }
  if (typeof result.query !== "string" || !/SELECT\\s+\\*/i.test(result.query) || !/\\?s\\s+\\?p\\s+\\?o/i.test(result.query) || typeof result.status !== "string" ||
      !result.runtimeInformation || typeof result.runtimeInformation !== "object" ||
      !result.time || typeof result.time !== "object" ||
      !Array.isArray(result.selected) || !Array.isArray(result.res))
    throw new Error(`${endpoint}: response did not match the documented QLever result envelope.`);
  console.log(`PASS ${endpoint}: ${contentType}; status=${result.status}; resultsize=${result.resultsize ?? "not reported"}`);
}

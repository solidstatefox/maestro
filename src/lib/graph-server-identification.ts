export type IdentifiedGraphServerSoftware = { product: string; version: string | null; buildDate: string; build?: string };

/** Parse the documented GraphDB SYSINFO DESCRIBE serialization (Turtle or RDF/XML). */
export function parseGraphDbSysInfo(graphResult: string): IdentifiedGraphServerSoftware | null {
  if (!/http:\/\/www\.ontotext\.com\/(?:owlim\/system#|SYSINFO)/i.test(graphResult)) return null;
  // GraphDB's documented Turtle SYSINFO response exposes its release as
  // SI_has_Revision, not a predicate named "version" or "release".
  const revisionText = graphResult.match(/<http:\/\/www\.ontotext\.com\/SI_has_Revision>\s+<http:\/\/www\.ontotext\.com\/SYSINFO>\s+"([^"]+)"/i)?.[1] ??
    graphResult.match(/<(?:[A-Za-z0-9_-]+:)?SI_has_Revision\b[^>]*>\s*([^<]+)</i)?.[1] ?? "";
  const versionText = revisionText ||
    graphResult.match(/(?:[A-Za-z0-9_-]+:)?(?:version|release)>?\s+(?:"([^"]+)"|'([^']+)'|([^;\s.]+))/i)?.slice(1).find(Boolean) ||
    graphResult.match(/<(?:[A-Za-z0-9_-]+:)?(?:version|release)[^>]*>\s*([^<]+)</i)?.[1] || "";
  const version = versionText.match(/\b\d+\.\d+(?:\.\d+)?\b/)?.[0] ?? null;
  const revisionBuild = revisionText.match(/\+([A-Za-z0-9._-]+)$/)?.[1] ?? "";
  const buildText = revisionBuild ||
    graphResult.match(/(?:[A-Za-z0-9_-]+:)?build(?:Number|Id)?>?\s+(?:"([^"]+)"|'([^']+)'|([^;\s.]+))/i)?.slice(1).find(Boolean) ||
    graphResult.match(/<(?:[A-Za-z0-9_-]+:)?build(?:Number|Id)?[^>]*>\s*([^<]+)</i)?.[1] || "";
  return { product: "GraphDB", version, buildDate: "", ...(buildText.trim() ? { build: buildText.trim() } : {}) };
}


/** Parse the documented QLever-specific query result envelope. */
export function parseQleverResults(resultText: string): IdentifiedGraphServerSoftware | null {
  let result: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(resultText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    result = parsed as Record<string, unknown>;
  } catch { return null; }
  // QLever's own response format adds execution-plan and timing metadata
  // to the regular result. These fields distinguish it from ordinary SPARQL JSON.
  const runtime = result.runtimeInformation;
  const time = result.time;
  if (typeof result.query !== "string" ||
      typeof result.status !== "string" ||
      !runtime || typeof runtime !== "object" || Array.isArray(runtime) ||
      !time || typeof time !== "object" || Array.isArray(time) ||
      !Array.isArray(result.selected) ||
      !Array.isArray(result.res)) return null;
  return { product: "QLever", version: null, buildDate: "" };
}

export type IdentifiedGraphServerSoftware = { product: string; version: string | null; buildDate: string; build?: string };

/** Parse the documented GraphDB SYSINFO DESCRIBE serialization (Turtle or RDF/XML). */
export function parseGraphDbSysInfo(graphResult: string): IdentifiedGraphServerSoftware | null {
  if (!/http:\/\/www\.ontotext\.com\/(?:owlim\/system#|SYSINFO)/i.test(graphResult)) return null;
  // GraphDB's documented Turtle SYSINFO response exposes its release as
  // SI_has_Revision, not a predicate named "version" or "release".
  const revisionText = graphResult.match(/<http:\/\/www\.ontotext\.com\/SI_has_Revision>\s+<http:\/\/www\.ontotext\.com\/SYSINFO>\s+"([^"]+)"/i)?.[1] ??
    graphResult.match(/<(?:[A-Za-z0-9_-]+:)?SI_has_Revision\\b[^>]*>\\s*([^<]+)</i)?.[1] ?? "";
  const versionText = revisionText || graphResult.match(/(?:[A-Za-z0-9_-]+:)?(?:version|release)>?\\s+(?:"([^"]+)"|'([^']+)'|([^;\\s.]+))/i)?.slice(1).find(Boolean) ??
    graphResult.match(/<(?:[A-Za-z0-9_-]+:)?(?:version|release)[^>]*>\\s*([^<]+)</i)?.[1] ?? "";
  const version = versionText.match(/\\b\\d+\\.\\d+(?:\\.\\d+)?\\b/)?.[0] ?? null;
  const revisionBuild = revisionText.match(/\\+([A-Za-z0-9._-]+)$/)?.[1] ?? "";
  const buildText = revisionBuild || graphResult.match(/(?:[A-Za-z0-9_-]+:)?build(?:Number|Id)?>?\\s+(?:"([^"]+)"|'([^']+)'|([^;\\s.]+))/i)?.slice(1).find(Boolean) ??
    graphResult.match(/<(?:[A-Za-z0-9_-]+:)?build(?:Number|Id)?[^>]*>\\s*([^<]+)</i)?.[1] ?? "";
  return { product: "GraphDB", version, buildDate: "", ...(buildText.trim() ? { build: buildText.trim() } : {}) };
}

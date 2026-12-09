export type MaestroLabelPredicate = {
  uri: string;
  label: string;
  description: string;
  useAsLabel: boolean;
};

export const LABEL_PREDICATES_STORAGE_KEY = "maestro-label-predicates-v1";

export const DEFAULT_LABEL_PREDICATES: readonly MaestroLabelPredicate[] = [
  { label: "rdfs:label", description: "RDF Schema label", uri: "http://www.w3.org/2000/01/rdf-schema#label", useAsLabel: true },
  { label: "skos:prefLabel", description: "Preferred label", uri: "http://www.w3.org/2004/02/skos/core#prefLabel", useAsLabel: true },
  { label: "foaf:name", description: "FOAF name", uri: "http://xmlns.com/foaf/0.1/name", useAsLabel: true },
  { label: "schema:name", description: "Schema.org name", uri: "https://schema.org/name", useAsLabel: true },
  { label: "dcterms:title", description: "Dublin Core title", uri: "http://purl.org/dc/terms/title", useAsLabel: true },
  { label: "dc:title", description: "Dublin Core title (legacy)", uri: "http://purl.org/dc/elements/1.1/title", useAsLabel: true },
  { label: "vcard:fn", description: "Formatted name", uri: "http://www.w3.org/2006/vcard/ns#fn", useAsLabel: true },
  { label: "foaf:nick", description: "Nickname", uri: "http://xmlns.com/foaf/0.1/nick", useAsLabel: true },
  { label: "schema:alternateName", description: "Alternative name", uri: "https://schema.org/alternateName", useAsLabel: true },
  { label: "skos:altLabel", description: "Alternative label", uri: "http://www.w3.org/2004/02/skos/core#altLabel", useAsLabel: true },
  { label: "skos:hiddenLabel", description: "Hidden label", uri: "http://www.w3.org/2004/02/skos/core#hiddenLabel", useAsLabel: true },
  { label: "schema:name (HTTP)", description: "Schema.org name (HTTP)", uri: "http://schema.org/name", useAsLabel: true },
  { label: "schema:alternateName (HTTP)", description: "Schema.org alternate name (HTTP)", uri: "http://schema.org/alternateName", useAsLabel: true },
];

const validUri = (value: string) => /^https?:\/\//i.test(value) && !/\s/.test(value) && !/[<>"{}|^\\]/.test(value);

export function readLabelPredicateSettings(raw: string | null | undefined): MaestroLabelPredicate[] {
  if (!raw) return DEFAULT_LABEL_PREDICATES.map(item => ({ ...item }));
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_LABEL_PREDICATES.map(item => ({ ...item }));
    const rows = parsed.flatMap((value): MaestroLabelPredicate[] => {
      if (!value || typeof value !== "object") return [];
      const row = value as Record<string, unknown>;
      const uri = typeof row.uri === "string" ? row.uri.trim() : "";
      if (!validUri(uri)) return [];
      const fallback = DEFAULT_LABEL_PREDICATES.find(item => item.uri === uri);
      return [{
        uri,
        label: typeof row.label === "string" && row.label.trim() ? row.label.trim() : fallback?.label ?? uri,
        description: typeof row.description === "string" ? row.description.trim() : fallback?.description ?? "",
        useAsLabel: typeof row.useAsLabel === "boolean" ? row.useAsLabel : fallback?.useAsLabel ?? true,
      }];
    });
    const merged = new Map(rows.map(row => [row.uri, row]));
    for (const item of DEFAULT_LABEL_PREDICATES) if (!merged.has(item.uri)) merged.set(item.uri, { ...item });
    return [...merged.values()].slice(0, 100);
  } catch {
    return DEFAULT_LABEL_PREDICATES.map(item => ({ ...item }));
  }
}

export function serializeLabelPredicateSettings(rows: readonly MaestroLabelPredicate[]): string {
  return JSON.stringify(rows.filter(row => validUri(row.uri)).slice(0, 100));
}

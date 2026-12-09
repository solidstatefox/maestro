/** Shared RDF vocabulary prefixes used by FCT XML and SPARQL serialization. */
export const RDF_PREFIXES = [
{prefix:"rdf",namespace:"http://www.w3.org/1999/02/22-rdf-syntax-ns#"},
{prefix:"rdfs",namespace:"http://www.w3.org/2000/01/rdf-schema#"},
{prefix:"owl",namespace:"http://www.w3.org/2002/07/owl#"},
{prefix:"xsd",namespace:"http://www.w3.org/2001/XMLSchema#"},
{prefix:"dcterms",namespace:"http://purl.org/dc/terms/"},
{prefix:"skos",namespace:"http://www.w3.org/2004/02/skos/core#"},
{prefix:"scot",namespace:"http://rdfs.org/scot/ns#"},
{prefix:"bookmark",namespace:"http://www.w3.org/2002/01/bookmark#"},
{prefix:"a",namespace:"http://www.w3.org/2000/10/annotation-ns#"},
{prefix:"sioc",namespace:"http://rdfs.org/sioc/ns#"},
{prefix:"schema",namespace:"https://schema.org/"},
{prefix:"foaf",namespace:"http://xmlns.com/foaf/0.1/"},
{prefix:"vcard",namespace:"http://www.w3.org/2006/vcard/ns#"},
{prefix:"vfct",namespace:"https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#"},
] as const;
export const RDF_PREFIX_TO_NAMESPACE: Readonly<Record<string,string>> = Object.freeze(Object.fromEntries(RDF_PREFIXES.map(({prefix,namespace})=>[prefix,namespace])));

/** One CURIE factory shared by URI presentation and FCT XML/SPARQL compilation.
 * Sheet-selected prefix providers are registered here by the workspace; pure
 * server callers retain the deterministic built-in registry. */
let activePrefixToNamespace: Readonly<Record<string,string>> = RDF_PREFIX_TO_NAMESPACE;

export type CurieFactory = {
  expand(value: string): string;
  compact(value: string): string | undefined;
  namespace(prefix: string): string | undefined;
  declarations(prefixes: Iterable<string>): Record<string,string>;
};

export function createCurieFactory(providers: Readonly<Record<string,string>> = {}, overrideBuiltins = false): CurieFactory {
  const prefixToNamespace: Record<string,string> = { ...RDF_PREFIX_TO_NAMESPACE };
  for (const [prefix, namespace] of Object.entries(providers)) {
    if (/^[A-Za-z][A-Za-z0-9_-]*$/.test(prefix) && (namespace.startsWith("http://") || namespace.startsWith("https://")) && (overrideBuiltins || !prefixToNamespace[prefix])) {
      prefixToNamespace[prefix] = namespace;
    }
  }
  const namespaceToPrefix = new Map(Object.entries(prefixToNamespace).map(([prefix, namespace]) => [namespace, prefix]));
  return {
    expand(value: string) {
      const match = /^([A-Za-z][A-Za-z0-9_-]*):(.+)$/.exec(value.trim());
      const namespace = match ? prefixToNamespace[match[1]] : undefined;
      return namespace ? namespace + match![2] : value;
    },
    compact(value: string) {
      let match: { prefix: string; namespace: string } | undefined;
      for (const [namespace, prefix] of namespaceToPrefix) {
        if (value.startsWith(namespace) && value.length > namespace.length &&
          (!match || namespace.length > match.namespace.length)) match = { prefix, namespace };
      }
      return match ? match.prefix + ":" + value.slice(match.namespace.length) : undefined;
    },
    namespace(prefix: string) { return prefixToNamespace[prefix]; },
    declarations(prefixes: Iterable<string>) {
      const result: Record<string,string> = {};
      for (const prefix of new Set(prefixes)) {
        const namespace = prefixToNamespace[prefix];
        if (namespace) result[prefix] = namespace;
      }
      return result;
    },
  };
}

/** Active Sheet providers plus query-local XML declarations; query declarations win. */
export function createActiveCurieFactory(queryNamespaces: Readonly<Record<string,string>> = {}): CurieFactory {
  return createCurieFactory({ ...activePrefixToNamespace, ...queryNamespaces }, true);
}

export function setCuriePrefixProviders(providers: Readonly<Record<string,string>>) {
  activePrefixToNamespace = Object.freeze(Object.fromEntries(
    Object.entries(createCurieFactory(providers).declarations(
      [...Object.keys(RDF_PREFIX_TO_NAMESPACE), ...Object.keys(providers)]
    )).map(([prefix, namespace]) => [prefix, namespace])
  ));
}

export function expandRdfCurie(value:string):string {
 return createActiveCurieFactory().expand(value);
}
export function compactRdfIri(value:string):string|undefined {
 return createActiveCurieFactory().compact(value);
}
export function curieNamespaceDeclarations(prefixes: Iterable<string>): Record<string,string> {
 return createActiveCurieFactory().declarations(prefixes);
}

export function activeCuriePrefixMap(): Readonly<Record<string,string>> {
  return activePrefixToNamespace;
}

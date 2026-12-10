/** Centralized IRI/CURIE processing for FCT XML, SPARQL compilation, and URI presentation. */
export const FCT_RDF_PREFIXES = [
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
export const FCT_RDF_PREFIX_TO_NAMESPACE: Readonly<Record<string,string>> = Object.freeze(
  Object.fromEntries(FCT_RDF_PREFIXES.map(({prefix,namespace})=>[prefix,namespace])),
);


const PN_LOCAL_ESC_CHARS = new Set(Array.from("_~.!$&'()*+,;=/?#@%-"));
function isPnCharsBase(value:string):boolean {
  const cp=value.codePointAt(0)??-1;
  return (cp>=0x41&&cp<=0x5a)||(cp>=0x61&&cp<=0x7a)||
    (cp>=0x00c0&&cp<=0x00d6)||(cp>=0x00d8&&cp<=0x00f6)||
    (cp>=0x00f8&&cp<=0x02ff)||(cp>=0x0370&&cp<=0x037d)||
    (cp>=0x037f&&cp<=0x1fff)||(cp>=0x200c&&cp<=0x200d)||
    (cp>=0x2070&&cp<=0x218f)||(cp>=0x2c00&&cp<=0x2fef)||
    (cp>=0x3001&&cp<=0xd7ff)||(cp>=0xf900&&cp<=0xfdcf)||
    (cp>=0xfdf0&&cp<=0xfffd)||(cp>=0x10000&&cp<=0xeffff);
}
function isPnCharsU(value:string):boolean { return value==="_"||isPnCharsBase(value); }
function isPnChars(value:string):boolean {
  const cp=value.codePointAt(0)??-1;
  return isPnCharsU(value)||(cp>=0x30&&cp<=0x39)||value==="-"||cp===0x00b7||
    (cp>=0x0300&&cp<=0x036f)||(cp>=0x203f&&cp<=0x2040);
}
function isPnPrefix(value:string):boolean {
  const chars=Array.from(value);
  return chars.length>0&&isPnCharsBase(chars[0])&&isPnChars(chars[chars.length-1])&&
    chars.slice(1,-1).every(ch=>isPnChars(ch)||ch===".");
}
function encodePnLocal(value:string):string|undefined {
  const chars=Array.from(value);
  if(!chars.length)return undefined;
  let result="";
  for(let i=0;i<chars.length;i++){
    const ch=chars[i],first=i===0,last=i===chars.length-1;
    if(ch==="%"&&/^[0-9A-Fa-f]{2}$/.test(chars.slice(i+1,i+3).join(""))){
      result+=ch+chars[i+1]+chars[i+2];i+=2;continue;
    }
    const raw=first?(isPnCharsU(ch)||ch===":"||/^[0-9]$/.test(ch)):
      last?(isPnChars(ch)||ch===":"):(isPnChars(ch)||ch==="."||ch===":");
    if(raw){result+=ch;continue;}
    if(PN_LOCAL_ESC_CHARS.has(ch)){result+="\\"+ch;continue;}
    return undefined;
  }
  return result;
}
function isValidPnLocal(value:string):boolean {
  const chars=Array.from(value);
  if(!chars.length)return false;
  for(let i=0;i<chars.length;i++){
    const ch=chars[i],first=i===0,last=i===chars.length-1;
    if(ch==="\\"){
      const escaped=chars[++i];
      if(!escaped||!PN_LOCAL_ESC_CHARS.has(escaped))return false;
      continue;
    }
    if(ch==="%"&&/^[0-9A-Fa-f]{2}$/.test(chars.slice(i+1,i+3).join(""))){i+=2;continue;}
    const raw=first?(isPnCharsU(ch)||ch===":"||/^[0-9]$/.test(ch)):
      last?(isPnChars(ch)||ch===":"):(isPnChars(ch)||ch==="."||ch===":");
    if(!raw)return false;
  }
  return true;
}
function decodePnLocal(value:string):string|undefined {
  if(!isValidPnLocal(value))return undefined;
  let result="";
  for(let i=0;i<value.length;i++){
    const ch=value[i];
    if(ch!=="\\"){result+=ch;continue;}
    result+=value[++i];
  }
  return result;
}

let activePrefixToNamespace: Readonly<Record<string,string>> = FCT_RDF_PREFIX_TO_NAMESPACE;
const generatedPrefixToNamespace = new Map<string,string>();
const generatedNamespaceToPrefix = new Map<string,string>();
let nextGeneratedNamespacePrefix = 1;

function generatedNamespacePrefix(namespace:string,reserved:Readonly<Record<string,string>>={}):string {
  const existing=generatedNamespaceToPrefix.get(namespace);
  if(existing&&(!reserved[existing]||reserved[existing]===namespace))return existing;
  let prefix="";
  do { prefix=`ns${nextGeneratedNamespacePrefix++}`; }
  while(Object.prototype.hasOwnProperty.call(activePrefixToNamespace,prefix)||
    Object.prototype.hasOwnProperty.call(reserved,prefix)||generatedPrefixToNamespace.has(prefix));
  generatedNamespaceToPrefix.set(namespace,prefix);
  generatedPrefixToNamespace.set(prefix,namespace);
  return prefix;
}

type PrefixFactory = {
  compact(value:string):string|undefined;
  namespace(prefix:string):string|undefined;
  declarations(prefixes:Iterable<string>):Record<string,string>;
};
function createPrefixFactory(providers:Readonly<Record<string,string>>={}):PrefixFactory {
  // Generated prefixes belong to this processing context. Sharing them across
  // independent FCT compilations can reinterpret a later CURIE such as ns1:x
  // using an unrelated namespace generated by an earlier query.
  const prefixToNamespace:Record<string,string>={...FCT_RDF_PREFIX_TO_NAMESPACE};
  for(const [prefix,namespace] of Object.entries(providers)) {
    if(isPnPrefix(prefix)&&/^[A-Za-z][A-Za-z0-9+.-]*:/.test(namespace))prefixToNamespace[prefix]=namespace;
  }
  const namespaceToPrefix=new Map(Object.entries(prefixToNamespace).map(([prefix,namespace])=>[namespace,prefix]));
  const generatedByPrefix=new Map<string,string>();
  const generatedByNamespace=new Map<string,string>();
  let nextGeneratedPrefix=1;
  const generatedNamespacePrefix=(namespace:string):string=>{
    const existing=generatedByNamespace.get(namespace);
    if(existing)return existing;
    let prefix="";
    do { prefix=`ns${nextGeneratedPrefix++}`; }
    while(Object.prototype.hasOwnProperty.call(prefixToNamespace,prefix)||generatedByPrefix.has(prefix));
    generatedByNamespace.set(namespace,prefix);
    generatedByPrefix.set(prefix,namespace);
    return prefix;
  };
  return {
    compact(value){
      let match:{prefix:string;namespace:string}|undefined;
      for(const [namespace,prefix] of namespaceToPrefix)if(value.startsWith(namespace)&&value.length>namespace.length&&(!match||namespace.length>match.namespace.length))match={prefix,namespace};
      if(!match){
        const hash=value.lastIndexOf("#"),slash=value.lastIndexOf("/"),colon=value.lastIndexOf(":");
        const split=hash>=0?hash+1:slash>=0?slash+1:colon>=0?colon+1:-1;
        if(split>0&&split<value.length){
          const namespace=value.slice(0,split),local=value.slice(split);
          const serializedLocal=encodePnLocal(local);
          if(serializedLocal){
            const prefix=generatedNamespacePrefix(namespace);
            prefixToNamespace[prefix]=namespace;namespaceToPrefix.set(namespace,prefix);match={prefix,namespace};
            return prefix+":"+serializedLocal;
          }
        }
      }
      if(!match)return undefined;
      const local=encodePnLocal(value.slice(match.namespace.length));
      return local?match.prefix+":"+local:undefined;
    },
    namespace(prefix){return prefixToNamespace[prefix];},
    declarations(prefixes){const result:Record<string,string>={};for(const prefix of new Set(prefixes)){const ns=prefixToNamespace[prefix]??generatedByPrefix.get(prefix);if(ns)result[prefix]=ns;}return result;},
  };
}

export type FctIriNamespaceScope = Element | Readonly<Record<string,string>>;
export type FctIriContext = {
  expand(value:string,scope?:FctIriNamespaceScope):string;
  compact(iri:string):string|undefined;
  equals(left:string,right:string,leftScope?:FctIriNamespaceScope,rightScope?:FctIriNamespaceScope):boolean;
  namespace(prefix:string):string|undefined;
  declarations(prefixes?:Iterable<string>):Record<string,string>;
  collectExpressionPrefixes(source:string):string[];
};

/** Create an isolated processing context. Query-local namespaces override active providers. */
export function createFctIriContext(queryNamespaces:Readonly<Record<string,string>>={}):FctIriContext {
  const factory=createPrefixFactory({...activePrefixToNamespace,...queryNamespaces});
  const usedPrefixes=new Set<string>();
  const namespaceAt=(prefix:string,scope?:FctIriNamespaceScope):string|undefined=>{
    if(scope&&typeof (scope as Element).lookupNamespaceURI==="function")return (scope as Element).lookupNamespaceURI(prefix)??undefined;
    return scope?(scope as Readonly<Record<string,string>>)[prefix]??factory.namespace(prefix):factory.namespace(prefix);
  };
  const expand=(value:string,scope?:FctIriNamespaceScope)=>{
    if(/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value))return value;
    const colon=value.indexOf(":");
    if(colon<=0)return value;
    const prefix=value.slice(0,colon),local=value.slice(colon+1);
    if(!isPnPrefix(prefix))return value;
    const decodedLocal=decodePnLocal(local);
    if(decodedLocal===undefined)return value;
    const namespace=namespaceAt(prefix,scope);
    return namespace?namespace+decodedLocal:value;
  };
  const collectExpressionPrefixes=(source:string):string[]=>{
    let code="",quote="",inIri=false,escaped=false;
    for(let i=0;i<source.length;i++){
      const ch=source[i];
      if(quote){if(escaped)escaped=false;else if(ch==="\\")escaped=true;else if(ch===quote)quote="";code+=" ";continue;}
      if(inIri){if(ch===">")inIri=false;code+=" ";continue;}
      if(ch==="\""||ch==="'"){quote=ch;code+=" ";continue;}
      if(ch==="<"&&/^[A-Za-z][A-Za-z0-9+.-]*:/.test(source.slice(i+1))){inIri=true;code+=" ";continue;}
      code+=ch;
    }
    const prefixes=[...new Set([...code.matchAll(/(?:^|[^A-Za-z0-9_-])([A-Za-z][A-Za-z0-9_-]*):(?=\S)/g)].map(m=>m[1]))];
    prefixes.forEach(prefix=>usedPrefixes.add(prefix));
    return prefixes;
  };
  return {
    expand,
    compact(iri){const curie=factory.compact(iri);if(curie)usedPrefixes.add(curie.slice(0,curie.indexOf(":")));return curie;},
    equals(left,right,leftScope,rightScope){return expand(left,leftScope)===expand(right,rightScope);},
    namespace(prefix){return factory.namespace(prefix);},
    declarations(prefixes){if(prefixes)for(const p of prefixes)usedPrefixes.add(p);return factory.declarations(usedPrefixes);},
    collectExpressionPrefixes,
  };
}

/** Register namespace prefixes discovered by Maestro's active namespace providers. */
export function setFctIriPrefixProviders(providers:Readonly<Record<string,string>>) {
  activePrefixToNamespace=Object.freeze(Object.fromEntries(
    Object.entries(providers).filter(([prefix,namespace])=>isPnPrefix(prefix)&&/^https?:\/\//i.test(namespace)),
  ));
}
export function compactFctIri(iri:string):string|undefined {return createFctIriContext().compact(iri);}
export function activeFctIriPrefixMap():Readonly<Record<string,string>> {return activePrefixToNamespace;}

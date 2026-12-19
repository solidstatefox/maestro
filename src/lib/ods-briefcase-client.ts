"use client";
import type { PersonalAuthSession } from "@/lib/personal-auth";
import { personalRequestHeaders } from "@/lib/client-personal-request";
import { personalContext, selectPersonal, updatePersonal } from "@/lib/client-personal-sparql";
import { observeProxyFetch } from "@/lib/proxy-transport-observation";
import { GRAPH_SEED_SINKS, ODS_BRIEFCASE_HOME_PATH, WEBDAV_RDF_GRAPH_PROPERTY, WEBDAV_RDF_SPONGER_PROPERTY, WEBDAV_RDF_SPONGER_OFF, GRAPH_SEED_DIGEST_HEADER, resolveGraph } from "@/constants";
import { graphForPrefix } from "@/lib/personal-auth";


export const ODS_BRIEFCASE_STATUS_EVENT = "maestro:ods-briefcase-status";
function reportOdsStatus(status:"checking"|"ready"|"failed",message=""):void{
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(ODS_BRIEFCASE_STATUS_EVENT,{detail:{status,message}}));
}
export type OdsBriefcaseOperation =
  | "briefcase.list" | "briefcase.resource.delete"
  | "briefcase.collection.info" | "briefcase.collection.create"
  | "briefcase.property.set" | "briefcase.property.remove" | "briefcase.property.get" | "briefcase.resource.store";
function briefcaseResponseSummary(value:string):string{
  const summary=value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1")
    .replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">")
    .replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'")
    .replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
  return summary.slice(0,600);
}
/** Build canonical ODS Briefcase paths from one authenticated home.
 * Collection controllers use the slashless collection identifier; DAV
 * collection/property/list operations use the trailing-slash URI; resources
 * are addressed as direct children of that canonical collection URI. */
function createBriefcasePathFactory(home:string){
  const trimTrailingSlashes=(value:string)=>{let end=value.length;while(end>0&&value[end-1]==="/")end--;return value.slice(0,end);};
  const trimRelativeSlashes=(value:string)=>{let start=0,end=value.length;while(value[start]==="/")start++;while(end>start&&value[end-1]==="/")end--;return value.slice(start,end);};
  return {
    sinkFolder:(folder:string)=>`${trimTrailingSlashes(home)}/${trimRelativeSlashes(folder)}`,
    collection:(folder:string)=>`${trimTrailingSlashes(folder)}/`,
    collectionLookup:(folder:string)=>trimTrailingSlashes(folder),
    resource:(folder:string,name:string)=>`${trimTrailingSlashes(folder)}/${name}`,
  };
}
export class OdsBriefcaseError extends Error {
  constructor(message:string,readonly status:number,readonly davCode:string|null=null,
    readonly operation?:OdsBriefcaseOperation,readonly path?:string,readonly upstreamStatus?:number,
    readonly responseSummary?:string){
    super(message);this.name="OdsBriefcaseError";
  }
}
/** ODS maps a missing collection lookup to HTTP 409 / "ODS409 Invalid path"
 * rather than HTTP 404. Only that exact response from collection.info means
 * "create this collection"; other conflicts and invalid paths remain errors. */
function isMissingRdfSinkCollection(error:unknown):boolean{
  if(!(error instanceof OdsBriefcaseError)||error.operation!=="briefcase.collection.info")return false;
  if(error.status===404||error.upstreamStatus===404)
    return error.davCode===null||["-1","-11"].includes(error.davCode);
  return error.upstreamStatus===409&&/\bODS409\s+Invalid path\b/i.test(error.responseSummary??"");
}
/** DAV_PROP_SET creates or updates an existing property; no remove call is needed.
 * Avoid the separate remove controller, which is not exposed by every ODS deployment. */
async function setBriefcaseProperty(session:PersonalAuthSession,path:string,name:string,value:string,signal?:AbortSignal):Promise<void>{
  await callOdsBriefcaseOperation(session,"briefcase.property.set",{path,name,value},signal);
}
export async function callOdsBriefcaseOperation<T=unknown>(
  session:PersonalAuthSession,operation:OdsBriefcaseOperation,parameters:Record<string,string>,signal?:AbortSignal
):Promise<T>{
  if(typeof session.username!=="string"||!session.username)throw new Error("An authenticated Personal GS username is required.");
  const headers=await personalRequestHeaders(session);
  const response=await observeProxyFetch("/proxy/api/service",{method:"POST",cache:"no-store",credentials:"same-origin",signal,
    headers:{"Content-Type":"application/json",...headers},body:JSON.stringify({service:"odsBriefcase",operationId:operation,parameters})});
  const data=await response.json() as {xml?:string;error?:string;davCode?:string|null;response?:string;upstreamStatus?:number};
  if(!response.ok){
    const path=parameters.path??"(path not supplied)";
    const summary=data.response?briefcaseResponseSummary(data.response):"";
    const details=[
      `operation=${operation}`,
      `path=${path}`,
      data.upstreamStatus!==undefined?`upstream HTTP ${data.upstreamStatus}`: `proxy HTTP ${response.status}`,
      data.davCode?`DAV code ${data.davCode}`:"",
      summary?`Briefcase response: ${summary}`:"",
    ].filter(Boolean).join("; ");
    throw new OdsBriefcaseError(`${data.error??"ODS Briefcase request failed"} [${details}]`,
      response.status,data.davCode??null,operation,path,data.upstreamStatus,summary);
  }
  const resultCode=data.xml?.match(/<code>\s*(-?\d+)\s*<\/code>/i)?.[1];
  if(resultCode!==undefined&&Number(resultCode)<0)throw new Error("ODS Briefcase "+operation+" failed ("+resultCode+"): "+(data.xml?.match(/<message>([\s\S]*?)<\/message>/i)?.[1]??""));
  return data as T;
}
import { extractGraphTarGzip } from "@/lib/graph-seed-tar";
function digestFromXml(xml:string|undefined):string{
  const value=(xml??"").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1")
    .replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'")
    .replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/<[^>]*>/g," ").trim();
  return value.match(/(?:^|[^a-z0-9])(sha256:[a-f0-9]{64})(?=$|[^a-f0-9])/i)?.[1]?.toLowerCase()??"";
}


function xmlDecode(value:string):string{return value.replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">");}
function listedResourcePaths(xml:string,collectionPath:string):string[]{
  const paths:string[]=[];
  for(const match of xml.matchAll(/<item\b[^>]*\bpath=["']([^"']+)["'][^>]*>/gi)){
    const path=xmlDecode(match[1]);
    if(!path.startsWith(collectionPath))throw new Error("Briefcase listing returned a resource outside the RDF Sink folder.");
    const relative=path.slice(collectionPath.length);
    if(!relative||relative.includes("/")||relative==="."||relative===".."||/[\\\x00-\x1f]/.test(relative))throw new Error("Briefcase listing returned an invalid RDF Sink resource path.");
    paths.push(path);
  }
  if(/<item\b/i.test(xml)&&!paths.length)throw new Error("Could not safely parse the Briefcase RDF Sink listing.");
  return [...new Set(paths)];
}
async function listRdfSinkResources(session:PersonalAuthSession,collectionPath:string,signal?:AbortSignal):Promise<string[]>{
  const listing=await callOdsBriefcaseOperation<{xml?:string}>(session,"briefcase.list",{path:collectionPath},signal);
  const xml=listing.xml??"";
  if(!xml)throw new Error("ODS Briefcase returned no RDF Sink listing.");
  return listedResourcePaths(xml,collectionPath);
}
/** Maestro exclusively owns each sink: remove every direct resource, without
 * filename filtering, and verify both the DAV folder and target graph are empty. */
/** Maestro exclusively owns each sink. Briefcase list is bounded, so drain
 * every page by deleting the returned resources until the folder is empty. */
async function clearRdfSinkFolder(session:PersonalAuthSession,collectionPath:string,signal?:AbortSignal):Promise<void>{
  const deleted=new Set<string>();
  for(let batch=0;batch<1000;batch++){
    const paths=await listRdfSinkResources(session,collectionPath,signal);
    if(!paths.length)return;
    if(paths.some(path=>deleted.has(path)))
      throw new Error(`RDF Sink resource remained after deletion: ${collectionPath}`);
    for(const path of paths){
      signal?.throwIfAborted();
      await callOdsBriefcaseOperation(session,"briefcase.resource.delete",{path},signal);
      deleted.add(path);
    }
  }
  throw new Error(`RDF Sink folder could not be completely cleared: ${collectionPath}`);
}
async function graphTripleCount(session:PersonalAuthSession,graph:string,signal:AbortSignal|undefined,source:string):Promise<number>{
  const ctx=await personalContext();
  if(ctx.session.username!==session.username||ctx.session.graphPrefix!==session.graphPrefix)
    throw new Error("Personal session changed during RDF Sink ingestion.");
  const rows=await selectPersonal(`SELECT (COUNT(*) AS ?count) WHERE { GRAPH <${graph}> { ?s ?p ?o } }`,ctx,signal,source,"personal-initialization");
  const count=Number(rows[0]?.count?.value??"0");
  if(!Number.isSafeInteger(count)||count<0)throw new Error(`Invalid RDF graph count returned for ${graph}.`);
  return count;
}
async function waitForGraphTripleCount(session:PersonalAuthSession,graph:string,signal:AbortSignal|undefined,source:string,empty:boolean):Promise<number>{
  const deadline=Date.now()+30_000;
  for(;;){
    signal?.throwIfAborted();
    const count=await graphTripleCount(session,graph,signal,source);
    if(empty?count===0:count>0)return count;
    if(Date.now()>=deadline)throw new Error(empty
      ?`RDF Sink graph was not empty after clearing: ${graph}`
      :`RDF Sink ingestion did not populate graph ${graph} before the verification deadline.`);
    await new Promise<void>(resolve=>setTimeout(resolve,500));
  }
}

type GraphSeedDigestManifest = {
  version:number;
  archives:Record<string,{graph:string;file:string;digest:string;sourceFileCount:number;compressedBytes:number}>;
};
export type GraphSeedProvisioningResult = {
  changedGraphs:string[];
  failedSinks:{graph:string;archive:string;error:string}[];
  manifestEtag:string;
  graphRevisions:Record<string,string>;
};

/** Provision seven sinks against the published digest manifest. Normal
 * reconciliation may skip verified current archives; a forced retry bypasses
 * that digest shortcut and fetches/replaces every archive. */
export async function provisionGraphSeedSinks(session:PersonalAuthSession,signal?:AbortSignal,options:{force?:boolean}={}):Promise<GraphSeedProvisioningResult>{
  const force=options.force===true;
  reportOdsStatus("checking");
  try{
    const manifestResponse=await observeProxyFetch("/graph/manifest.json",{
      method:"GET",cache:force?"no-store":"no-cache",credentials:"same-origin",signal,
    });
    if(!manifestResponse.ok)throw new Error(`Graph seed manifest request failed: HTTP ${manifestResponse.status}`);
    const manifestEtag=manifestResponse.headers.get("ETag")??"";
    if(!/^"sha256-[a-f0-9]{64}"$/.test(manifestEtag))throw new Error("Invalid graph seed manifest ETag.");
    const manifest=await manifestResponse.json() as GraphSeedDigestManifest;
    if(manifest.version!==1||!manifest.archives||typeof manifest.archives!=="object")
      throw new Error("Invalid graph seed digest manifest.");
    const graphRevisions:Record<string,string>={};
    for(const sink of GRAPH_SEED_SINKS){
      const archive=manifest.archives[sink.archive];
      if(!archive||archive.graph!==sink.graph||archive.file!==sink.archive||!/^sha256:[a-f0-9]{64}$/.test(archive.digest))
        throw new Error(`Graph seed manifest entry is missing or invalid for ${sink.graph}.`);
      graphRevisions[sink.graph]=archive.digest.slice(7);
    }
    const base=graphForPrefix(session.graphPrefix);
    const username=session.username;
    if(typeof username!=="string"||!username)throw new Error("An authenticated Personal GS username is required.");
    const home=`${ODS_BRIEFCASE_HOME_PATH}/${encodeURIComponent(username)}`;
    const paths=createBriefcasePathFactory(home);
    for(const sink of GRAPH_SEED_SINKS){
      signal?.throwIfAborted();
      const folder=paths.sinkFolder(sink.folder);
      const collectionPath=paths.collection(folder);
      // OpenLink's collection.info/create API examples use the collection
      // path without a trailing slash. briefcase.list and DAV resource paths
      // retain their normal WebDAV URI forms below.
      try{await callOdsBriefcaseOperation(session,"briefcase.collection.info",{path:paths.collectionLookup(folder)},signal);}
      catch(error){
        if(!isMissingRdfSinkCollection(error))throw error;
        try{
          await callOdsBriefcaseOperation(session,"briefcase.collection.create",{path:paths.collectionLookup(folder)},signal);
        }catch(createError){
          if(!(createError instanceof OdsBriefcaseError)||createError.upstreamStatus!==409)throw createError;
          // A concurrent provisioner may have created the collection. Confirm
          // it with the documented collection.info path before accepting 409.
          try{await callOdsBriefcaseOperation(session,"briefcase.collection.info",{path:paths.collectionLookup(folder)},signal);}
          catch{throw createError;}
        }
      }
      // Match the Briefcase UI's rdfSink configuration, but read first:
      // existing collections are commonly created/configured by the user.
      // Only write properties whose current value differs from the target.
      // Only configure the two required RDF Sink properties. Some ODS
      // deployments reject property.get for the optional cartridge properties
      // with HTTP 405; probing them would prevent an otherwise valid seed load.
      const rdfSinkProperties=[
        [WEBDAV_RDF_GRAPH_PROPERTY,resolveGraph(sink.graph,base)],
        [WEBDAV_RDF_SPONGER_PROPERTY,WEBDAV_RDF_SPONGER_OFF],
      ] as const;
      const readProperty=async(name:string):Promise<{xml:string|null;readable:boolean}>=>{
        try{
          const result=await callOdsBriefcaseOperation<{xml?:string}>(session,"briefcase.property.get",{path:collectionPath,name},signal);
          return {xml:typeof result.xml==="string"?result.xml:null,readable:true};
        }catch(error){
          // An absent property is safe to create; a deployment that does not
          // expose property.get can still accept property.set and seed uploads.
          if(error instanceof OdsBriefcaseError&&(error.status===405||error.upstreamStatus===405)){
            console.warn("[Maestro] ODS Briefcase property.get is unsupported; setting RDF Sink property without read/verification.",{
              path:collectionPath,name,status:error.status,upstreamStatus:error.upstreamStatus,responseSummary:error.responseSummary,
            });
            return {xml:null,readable:false};
          }
          if(error instanceof OdsBriefcaseError&&
              (error.status===404||error.upstreamStatus===404)&&
              (error.davCode===null||["-1","-11"].includes(error.davCode)))return {xml:null,readable:true};
          if(error instanceof Error&&/(?:\(-11\)|HTTP 404)/i.test(error.message))return {xml:null,readable:true};
          throw error;
        }
      };
      const propertyValue=(xml:string):string=>{
        const decoded=xmlDecode(xml);
        const valueElement=decoded.match(/<(?:[\w.-]+:)?value\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?value\s*>/i);
        if(valueElement)return xmlDecode(valueElement[1].replace(/<[^>]*>/g,"")).trim();
        const selfClosingValue=decoded.match(/<(?:[\w.-]+:)?value\b[^>]*\/>/i);
        if(selfClosingValue)return "";
        return decoded.replace(/<[^>]*>/g,"").trim();
      };
      const existingProperties=await Promise.all(rdfSinkProperties.map(async([name,value])=>({
        name,value,...await readProperty(name),
      })));
      const propertiesToSet=existingProperties.filter(({value,xml,readable})=>
        !readable||xml===null||propertyValue(xml)!==value);
      for(const {name,value} of propertiesToSet)
        await setBriefcaseProperty(session,collectionPath,name,value,signal);
      // Verify only writes whose preceding read established that property.get
      // is supported. A 405 is logged by readProperty and must not block seeding.
      for(const {name,value,readable} of propertiesToSet){
        if(!readable)continue;
        const verified=await readProperty(name);
        if(verified.readable&&(verified.xml===null||propertyValue(verified.xml)!==value))
          throw new Error(`RDF Sink property ${name} could not be verified for ${folder}.`);
      }
    }
    const changedGraphs:string[]=[];
    const failedSinks:GraphSeedProvisioningResult["failedSinks"]=[];
    for(const sink of GRAPH_SEED_SINKS){
      signal?.throwIfAborted();
      try{
      const folder=paths.sinkFolder(sink.folder);
      const collectionPath=paths.collection(folder);
      const expectedDigest=manifest.archives[sink.archive].digest;
      let currentDigest="";
      if(!force){
        try{
          const current=await callOdsBriefcaseOperation<{xml?:string}>(session,"briefcase.property.get",{path:collectionPath,name:"maestro:sha256"},signal);
          currentDigest=digestFromXml(current.xml);
        }catch(error){if(!(error instanceof Error)||!/(?:\(-11\)|HTTP 404)/i.test(error.message))throw error;}
      }
      // The remote marker is authoritative for the contents of the remote RDF
      // Sink. If it matches this build and both DAV and RDF checks pass, there
      // is no reason to request, decompress, or upload the archive at all.
      if(!force&&currentDigest===expectedDigest){
        const [existingResources,existingTriples]=await Promise.all([
          listRdfSinkResources(session,collectionPath,signal),
          graphTripleCount(session,resolveGraph(sink.graph,base),signal,"RdfSink:VerifyExistingIngestion"),
        ]);
        if(existingResources.length>0&&existingTriples>0){
          console.info("[Maestro] Graph seed loaded",{
            graph:sink.graph,sourceFiles:existingResources.length,triples:existingTriples,disposition:"already-current",
          });
          continue;
        }
      }
      const archiveUrl="/graph/"+sink.archive.split("/").map(encodeURIComponent).join("/");
      const response=await observeProxyFetch(archiveUrl,{
        method:"GET",cache:force?"no-store":"no-cache",credentials:"same-origin",signal,
      });
      if(!response.ok)throw new Error(`Graph seed archive request failed for ${sink.graph}: HTTP ${response.status}`);
      const digest=response.headers.get(GRAPH_SEED_DIGEST_HEADER)??"";
      if(digest!==expectedDigest)throw new Error(`Graph seed archive digest does not match the published manifest for ${sink.graph}.`);
      const files=extractGraphTarGzip(new Uint8Array(await response.arrayBuffer()));
      // Forced retry deliberately replaces every owned sink, irrespective of
      // the remote digest marker or cached HTTP response. Ordinary reconciliation
      // retains the digest-based fast path.
      await clearRdfSinkFolder(session,collectionPath,signal);
      const targetGraph=resolveGraph(sink.graph,base);
      if(!signal)throw new Error("Graph seed provisioning requires its XState cancellation signal before clearing a named graph.");
      // WebDAV resource deletion does not reliably retract triples already
      // ingested into Virtuoso. Clear the owned target graph explicitly before
      // waiting for emptiness and uploading the replacement seed.
      await updatePersonal(`CLEAR SILENT GRAPH <${targetGraph}>`,signal,undefined,"GraphSeed:ClearGraph",undefined,"personal-initialization");
      await waitForGraphTripleCount(session,targetGraph,signal,"RdfSink:VerifyEmpty",true);
      for(const file of files){
        signal?.throwIfAborted();
        const content=new TextDecoder("utf-8",{fatal:true}).decode(file.bytes);
        await callOdsBriefcaseOperation(session,"briefcase.resource.store",{
          path:paths.resource(folder,file.name),content,type:file.type
        },signal);
      }
      const uploaded=await listRdfSinkResources(session,collectionPath,signal);
      if(uploaded.length!==files.length)throw new Error(`RDF Sink resource verification failed for ${folder}: expected ${files.length}, found ${uploaded.length}.`);
      const loadedTriples=await waitForGraphTripleCount(session,resolveGraph(sink.graph,base),signal,"RdfSink:VerifyIngestion",false);
      await setBriefcaseProperty(session,collectionPath,"maestro:sha256",digest,signal);
      const recorded=await callOdsBriefcaseOperation<{xml?:string}>(session,"briefcase.property.get",{path:collectionPath,name:"maestro:sha256"},signal);
      if(digestFromXml(recorded.xml)!==digest)throw new Error(`RDF Sink digest could not be verified for ${folder}.`);
      console.info("[Maestro] Graph seed loaded",{
        graph:sink.graph,sourceFiles:files.length,triples:loadedTriples,disposition:"uploaded",
      });
      changedGraphs.push(sink.graph);
      }catch(error){
        // Cancellation is authoritative; only ordinary sink failures are isolated.
        if(signal?.aborted||(error instanceof Error&&error.name==="AbortError"))throw error;
        const message=error instanceof Error?error.message:String(error);
        failedSinks.push({graph:sink.graph,archive:sink.archive,error:message});
        console.error("[Maestro] Graph seed sink failed; continuing with remaining sinks.",{graph:sink.graph,archive:sink.archive,error});
      }
    }
    if(failedSinks.length){
      reportOdsStatus("failed",failedSinks.length+" of "+GRAPH_SEED_SINKS.length+" RDF Sink(s) failed: "+failedSinks.map(item=>item.graph).join(", "));
    }else{
      reportOdsStatus("ready");
    }
    return {changedGraphs,failedSinks,manifestEtag,graphRevisions};
  }catch(error){reportOdsStatus("failed",error instanceof Error?error.message:String(error));throw error;}
}

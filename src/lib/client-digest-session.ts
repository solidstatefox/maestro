import { browserLog } from "./maestro-client-logging";
import { beginInitializationObservation, observeDirectInitializationFetch } from "./initialization-query-observation";
import { initializationPriorityHeaders } from "./app-lifecycle/actor-query-authority";

import { attributedSparqlFetch } from "@/lib/sparql-request-attribution";
import { DIGEST_SESSION_DB, DIGEST_SESSION_STORE, DIGEST_SESSION_KEY, DIGEST_SESSION_HEADER, DIGEST_SESSION_SCHEME, parseDigestIdentity, parseDigestSession, digestEndpoint, type DigestSessionRecord } from "./digest-session-record";
import type { PersonalAuthSession } from "./personal-auth";
import type { BootstrapBinding, BootstrapButton } from "./client-auth-bootstrap";

import type { PersonalGraphServer } from "./client-personal-graph-servers";
export type SessionKind = {id:string;pattern:string};
function validServerUrlParameters(value: unknown): boolean {
  if (value === undefined) return true;
  if (!value || typeof value !== "object") return false;
  const parameters = value as { template?: unknown; mappings?: unknown };
  return typeof parameters.template === "string" && Array.isArray(parameters.mappings) && parameters.mappings.length > 0 &&
    parameters.mappings.every(mapping => !!mapping && typeof mapping === "object" &&
      typeof mapping.variable === "string" && /^[A-Za-z][A-Za-z0-9._~-]*$/.test(mapping.variable) &&
      typeof mapping.property === "string" && /^[A-Za-z][A-Za-z0-9+.-]*:/.test(mapping.property) &&
      typeof mapping.required === "boolean");
}
export type SessionSnapshot = {
  bindings:BootstrapBinding[]; kinds:SessionKind[]; servers:PersonalGraphServer[];
  buttons?:BootstrapButton[]; completedAt:number; seedRevision?:string;
  /** Build-published manifest validator and per-graph revisions last applied by this browser. */
  seedManifestEtag?:string;
  seedGraphRevisions?:Record<string,string>;
  /** SHA-256 of each independently refreshed server-originated seed list. */
  listDigests?: {bindings:string;kinds:string;servers:string};
};
async function digestSeedList(rows:readonly unknown[]):Promise<string>{
  if(!globalThis.crypto?.subtle)throw new Error("Web Crypto is required to verify seeded list freshness.");
  const canonical=rows.map(row=>JSON.stringify(row)).sort().join("\\n");
  const bytes=await globalThis.crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,"0")).join("");
}
async function withSeedListDigests(snapshot:SessionSnapshot):Promise<SessionSnapshot>{
  return {...snapshot,listDigests:{
    bindings:await digestSeedList(snapshot.bindings),
    kinds:await digestSeedList(snapshot.kinds),
    servers:await digestSeedList(snapshot.servers),
  }};
}
type SavedSession = DigestSessionRecord & {generation?:string;
  snapshot?:SessionSnapshot; httpOutcome?:{status:number;at:number}};
const generationOf=(record:SavedSession)=>record.generation??record.cnonce;
let active: {record:DigestSessionRecord; generation:string; session:PersonalAuthSession; abort:AbortController} | null = null;
const SESSION_CHANNEL = "maestro-user-session-changed";
const INITIALIZATION_LOCK = `${SESSION_CHANNEL}:initialization`;
let channel:BroadcastChannel|null=null;
export function subscribeDigestSessionChanges(listener:(kind:"changed"|"snapshot")=>void):()=>void {
  if(typeof BroadcastChannel === "undefined")return ()=>{};
  channel??=new BroadcastChannel(SESSION_CHANNEL);
  const current=channel;
  const onMessage=(event:MessageEvent)=>{if(event.data==="changed" || event.data==="snapshot")listener(event.data);};
  current.addEventListener("message",onMessage);
  return ()=>{current.removeEventListener("message",onMessage);current.close();if(channel===current)channel=null;};
}
function notifySessionChanged(kind:"changed"|"snapshot"="changed"):void { channel?.postMessage(kind); }
export async function withSessionInitializationLock<T>(signal:AbortSignal,task:()=>Promise<T>):Promise<T>{
  if(typeof navigator==="undefined" || !navigator.locks){
    if(!await readRecord().catch(()=>null))return task();
    throw new Error("Personal sessions require browser Web Locks.");
  }
  const observation=beginInitializationObservation(signal,"InitializationGate","initialization-lock");
  try { return await navigator.locks.request(INITIALIZATION_LOCK,{mode:"exclusive",signal},async()=>{observation?.close();signal.throwIfAborted();return task();}); }
  finally { observation?.close(); }
}
/** Browser persistence is best-effort: Safari may still evict origin data. */
export function requestDigestPersistence():void {
  try{if(typeof navigator!=="undefined" && navigator.storage?.persist)
    void navigator.storage.persist().catch(()=>false);}catch{}
}
export async function withDigestSessionLock<T>(signal:AbortSignal|undefined,task:()=>Promise<T>,observeConnect=false):Promise<T>{
  if(typeof navigator==="undefined" || !navigator.locks) return Promise.reject(new Error("Personal sessions require browser Web Locks."));
  const observation=observeConnect ? beginInitializationObservation(signal,"DigestConnect:Lock","digest-lock") : undefined;
  try { return await navigator.locks.request(SESSION_CHANNEL,{mode:"exclusive",...(signal?{signal}:{})},()=>{
    observation?.close();signal?.throwIfAborted();return task();
  }); } finally { observation?.close(); }
}
/** Ordinary personal work must not queue behind the Digest lock while holding
 * the initialization gate. Try the shared gate without waiting, release Digest
 * if an initializer owns (or is waiting for) the exclusive gate, then wait
 * outside Digest. This keeps cross-tab nonce serialization and avoids lock
 * inversion, preemption of writes, and busy polling. */
export async function withPersonalDigestRequestLock<T>(signal:AbortSignal, task:()=>Promise<T>):Promise<T> {
  if (initializationPriorityHeaders(signal)["x-maestro-query-priority"]) return withDigestSessionLock(signal, () => {
    initializationPriorityHeaders(signal); // Revalidate the invocation after waiting.
    return task();
  });
  if (typeof navigator === "undefined" || !navigator.locks) throw new Error("Personal sessions require browser Web Locks.");
  for (;;) {
    signal.throwIfAborted();
    const result = await withDigestSessionLock(signal, () => navigator.locks.request(INITIALIZATION_LOCK,
      {mode:"shared",ifAvailable:true}, async lock => {
        if (!lock) return {ran:false as const};
        signal.throwIfAborted();
        return {ran:true as const,value:await task()};
      }));
    if (result.ran) return result.value;
    // Never hold the Digest lock while waiting for initialization to finish.
    await navigator.locks.request(INITIALIZATION_LOCK,{mode:"shared",signal},()=>{signal.throwIfAborted();});
  }
}
function sameIdentity(a:DigestSessionRecord,b:DigestSessionRecord):boolean {
  return a.ha1===b.ha1 && a.username===b.username && a.graphStore===b.graphStore && a.graphPrefix===b.graphPrefix;
}
// Connection ownership is per browser realm, not per credential or request.
// Records are still read transactionally on every nonce reservation, including
// across tabs. A shared handle must never become a cache of session records.
let database: IDBDatabase | null = null;
let opening: Promise<IDBDatabase> | null = null;
const SESSION_DB_OPEN_TIMEOUT_MS = 15_000;
function databaseFailure(operation: string, cause?: unknown): Error {
  const detail = cause && typeof cause === "object" && "name" in cause && "message" in cause
    ? `${String(cause.name)}: ${String(cause.message)}` : "";
  return new Error(detail ? `${operation}: ${detail}` : operation, {cause});
}
function transactionFailure(operation: string, tx: IDBTransaction, event?: Event): Error {
  // Request errors bubble before the transaction has its terminal error.
  // Reading a pending request's error can itself throw InvalidStateError.
  let cause: unknown;
  try { cause = tx.error; } catch {}
  if (!cause) {
    try { cause = (event?.target as IDBRequest | null | undefined)?.error; } catch {}
  }
  return databaseFailure(operation, cause);
}
function invalidateDatabase(db: IDBDatabase): void {
  if (database === db) database = null;
  db.close();
}
function openDb(): Promise<IDBDatabase> {
  if (database) return Promise.resolve(database);
  if (opening) return opening;
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB API is unavailable in this browser context."));
  let req: IDBOpenDBRequest;
  try { req = indexedDB.open(DIGEST_SESSION_DB, 1); }
  catch (cause) { return Promise.reject(databaseFailure("IndexedDB session open failed", cause)); }
  opening = new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true; clearTimeout(timer); reject(error);
    };
    const timer = setTimeout(() => fail(new Error(`IndexedDB session open timed out after ${SESSION_DB_OPEN_TIMEOUT_MS} ms.`)), SESSION_DB_OPEN_TIMEOUT_MS);
    // IDB open requests cannot be cancelled. Keep the physical attempt single
    // flight even after reporting blocked/timeout; do not pile up more opens.
    req.onblocked = () => fail(new Error("IndexedDB session open blocked by another connection (database version change)."));
    req.onupgradeneeded = () => {
      if (settled) { req.transaction?.abort(); return; }
      if (!req.result.objectStoreNames.contains(DIGEST_SESSION_STORE)) req.result.createObjectStore(DIGEST_SESSION_STORE);
    };
    req.onerror = () => { opening = null; fail(databaseFailure("IndexedDB session open failed", req.error)); };
    req.onsuccess = () => {
      opening = null; clearTimeout(timer);
      const db = req.result;
      if (settled) { db.close(); return; }
      settled = true;
      db.onversionchange = () => invalidateDatabase(db);
      db.onclose = () => { if (database === db) database = null; };
      database = db; resolve(db);
    };
  });
  return opening;
}
async function sessionTransaction<T>(mode: IDBTransactionMode, signal: AbortSignal | undefined, work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
  signal?.throwIfAborted();
  const db = await openDb();
  signal?.throwIfAborted();
  let tx: IDBTransaction;
  try { tx = db.transaction(DIGEST_SESSION_STORE, mode); }
  catch (cause) {
    // Only retry a transaction that never started. Never replay a write or
    // a nonce reservation after its outcome may have become ambiguous.
    if (!(cause && typeof cause === "object" && "name" in cause && cause.name === "InvalidStateError"))
      throw databaseFailure("IndexedDB session transaction could not start", cause);
    invalidateDatabase(db);
    const replacement = await openDb();
    signal?.throwIfAborted();
    try { tx = replacement.transaction(DIGEST_SESSION_STORE, mode); }
    catch (retryCause) { throw databaseFailure("IndexedDB session transaction could not start after reopening", retryCause); }
  }
  // Queue requests synchronously in the transaction creation turn.
  return work(tx);
}
async function readRecord(signal?: AbortSignal): Promise<SavedSession|null> {
  return sessionTransaction("readonly",signal,tx=>new Promise<SavedSession|null>((resolve,reject)=>{
    const req=tx.objectStore(DIGEST_SESSION_STORE).get(DIGEST_SESSION_KEY);
    tx.oncomplete=()=>{const parsed=parseDigestSession(req.result);resolve(parsed?{...req.result,...parsed}:null);};
    tx.onabort=tx.onerror=event=>reject(transactionFailure("Session read failed",tx,event));
  }));
}
/** URL load and Connect share this lookup. Missing, malformed or inaccessible records are anonymous. */
export async function restoreDigestSession(signal:AbortSignal):Promise<PersonalAuthSession|null> {
  try {
    const record=await readRecord(signal);
    if(signal.aborted || !record)return null;
    if(active && sameIdentity(record,active.record) && generationOf(record)===active.generation)return active.session;
    const session:PersonalAuthSession={authType:"sparql-auth",graphStore:record.graphStore,graphPrefix:record.graphPrefix,
      username:record.username,userName:record.username,rememberMe:true};
    active?.abort.abort();
    active={record,generation:generationOf(record),session,abort:new AbortController()};
    return session;
  }catch(error){if(!signal.aborted)browserLog.warn("personal-session.restore-failed", error);return null;}
}
/** Connect only. Never replace an existing valid record or reset its nonce count. */
export async function ensureDigestSession(input:{username:string;graphStore:string;graphPrefix:string;password:string},signal:AbortSignal,onHttpStatus:((status:number)=>void)|undefined,onChallengeSent?:()=>void):Promise<void>{
  return withDigestSessionLock(signal,async()=>{
  signal.throwIfAborted();
  const existing=await readRecord(signal);
  signal.throwIfAborted();
  if(existing){
    // Upgrade sessions created before ODS Briefcase support, but only when
    // the supplied password independently verifies against the saved SPARQL HA1.
    const username=input.username.trim();
    if(!existing.odsPasswordHash && username===existing.username &&
        input.graphStore.trim()===existing.graphStore && input.graphPrefix.trim()===existing.graphPrefix){
      if(!input.password)throw new Error("Reconnect to Personal GS and enter your password to enable ODS Briefcase for this saved session.");
      const {DigestClient}=await import("digest-fetch");
      const verifier=new DigestClient(username,input.password,{algorithm:"MD5"} as never);
      if(verifier.computeHash(username,"SPARQL",input.password).toLowerCase()!==existing.ha1)
        throw new Error("The supplied password does not match the saved Personal GS session. ODS Briefcase credentials were not changed.");
      {
        const hashBytes=await globalThis.crypto.subtle.digest("SHA-1",new TextEncoder().encode(username+input.password));
        const odsPasswordHash=Array.from(new Uint8Array(hashBytes),byte=>byte.toString(16).padStart(2,"0")).join("");
        await sessionTransaction("readwrite",signal,tx=>new Promise<void>((resolve,reject)=>{
          const store=tx.objectStore(DIGEST_SESSION_STORE);
          const req=store.get(DIGEST_SESSION_KEY);
          req.onsuccess=()=>{
            const saved=parseDigestSession(req.result);
            if(saved && sameIdentity(saved,existing) && !saved.odsPasswordHash)
              store.put({...req.result,...saved,odsPasswordHash},DIGEST_SESSION_KEY);
          };
          tx.oncomplete=()=>resolve();
          tx.onabort=tx.onerror=event=>reject(transactionFailure("Could not upgrade ODS Briefcase session credentials.",tx,event));
        }));
        if(active && sameIdentity(active.record,existing))active.record={...active.record,odsPasswordHash};
      }
    }
    return;
  }
  if(typeof location==="undefined" || (location.protocol!=="https:" && !["localhost","127.0.0.1","[::1]"].includes(location.hostname)))
    throw new Error("Personal Digest sessions require a secure Maestro origin.");
  const {DigestClient}=await import("digest-fetch");
  const username=input.username.trim();
  const client=new DigestClient(username,input.password,{algorithm:"MD5"} as never);
  const ha1=client.computeHash(username,"SPARQL",input.password);
  const odsHashBytes=await globalThis.crypto.subtle.digest("SHA-1",new TextEncoder().encode(username+input.password));
  const odsPasswordHash=Array.from(new Uint8Array(odsHashBytes),byte=>byte.toString(16).padStart(2,"0")).join("");
  const identity=parseDigestIdentity({username,graphStore:input.graphStore.trim(),graphPrefix:input.graphPrefix.trim(),ha1,odsPasswordHash});
  if(!identity || !input.password)throw new Error("Enter a valid personal graph endpoint, prefix, username and password.");
  signal.throwIfAborted();
  const connectionQuery="ASK {}";
  const challenge=await observeDirectInitializationFetch(signal,"/proxy/api/sparql",{method:"POST",cache:"no-store",redirect:"error",
    signal:AbortSignal.any([signal,AbortSignal.timeout(35_000)]),headers:{"x-maestro-debug-source":"urn:maestro:component:DigestConnect:Challenge","x-maestro-debug-component":"DigestConnect:Challenge","Content-Type":"application/json",
      ...initializationPriorityHeaders(signal), [DIGEST_SESSION_HEADER]:DIGEST_SESSION_SCHEME+encodeURIComponent(JSON.stringify(identity))},
    body:JSON.stringify({operation:"auth-probe",query:connectionQuery})},attributedSparqlFetch);
  signal.throwIfAborted();
  if(challenge.status!==401){onHttpStatus?.(challenge.status);throw new Error(`Could not obtain the personal SPARQL Digest challenge (HTTP ${challenge.status}). Check that the graph server and authentication endpoint are available.`);}
  const metadata=await challenge.json().catch(()=>null);
  const record=parseDigestSession({...metadata,...identity});
  if(!record || record.nc<1){onHttpStatus?.(401);throw new Error("The personal graph server did not return a supported SPARQL Digest challenge (HTTP 401).");}
  signal.throwIfAborted();
  const endpoint=digestEndpoint(record);
  const addr=`${record.graphPrefix.replace(/\/+$/, "")}/query@${endpoint}`;
  const pending=observeDirectInitializationFetch(signal,"/proxy/api/sparql",{method:"POST",cache:"no-store",redirect:"error",
    signal:AbortSignal.any([signal,AbortSignal.timeout(60_000)]),headers:{"x-maestro-debug-source":"urn:maestro:component:DigestConnect:AuthenticationProbe","x-maestro-debug-component":"DigestConnect:AuthenticationProbe","Content-Type":"application/json",
      ...initializationPriorityHeaders(signal), [DIGEST_SESSION_HEADER]:DIGEST_SESSION_SCHEME+encodeURIComponent(JSON.stringify(record))},
    body:JSON.stringify({addr,personalRead:true,query:connectionQuery})},(url,init)=>{
    const sent=attributedSparqlFetch(url,init);
    // Preserve the existing challenge-sent event at actual transport invocation.
    onChallengeSent?.();
    return sent;
  });
  const response=await pending;
  signal.throwIfAborted();
  onHttpStatus?.(response.status);
  if(!response.ok)throw new Error(response.status===401 || response.status===403
    ? `Personal SPARQL authentication was rejected (HTTP ${response.status}). Check your credentials and access permissions.`
    : `Personal SPARQL connection failed (HTTP ${response.status}). Check graph server availability and try again.`);
  const parsed=await response.json() as {boolean?:unknown;incomplete?:boolean};
  if(parsed.incomplete || parsed.boolean!==true)throw new Error("Personal SPARQL authentication probe returned an invalid ASK response.");
  signal.throwIfAborted();
  let savedIdentity=false;
  await sessionTransaction("readwrite",signal,tx=>new Promise<void>((resolve,reject)=>{
    const store=tx.objectStore(DIGEST_SESSION_STORE);
    const req=store.get(DIGEST_SESSION_KEY);
    const abort=()=>{try{tx.abort();}catch{}};
    signal.addEventListener("abort",abort,{once:true});
    req.onsuccess=()=>{if(signal.aborted){abort();return;}if(!parseDigestSession(req.result)){store.put({...(refreshedDigestRecord(record,response)??record),generation:record.cnonce,httpOutcome:{status:response.status,at:Date.now()}},DIGEST_SESSION_KEY);savedIdentity=true;}};
    tx.oncomplete=()=>{signal.removeEventListener("abort",abort);resolve();};
    tx.onabort=tx.onerror=event=>{signal.removeEventListener("abort",abort);reject(transactionFailure("Could not save personal user session.",tx,event));};
  }));
  if(savedIdentity)notifySessionChanged();
  return;
  },true);
}
export function restoredDigestSession():PersonalAuthSession|null{return active?.session??null;}
export function disconnectDigestSession():void{active?.abort.abort();active=null; if(typeof window!=="undefined")window.dispatchEvent(new Event("maestro:personal-session-cleared"));}
export function digestSessionSignal(session:PersonalAuthSession,signal?:AbortSignal|null):AbortSignal {
  if(!active || active.session!==session)throw new Error("No restored personal user session.");
  return signal?AbortSignal.any([signal,active.abort.signal]):active.abort.signal;
}
/** One readwrite transaction reserves a unique count across tabs, before network dispatch. */
export async function reserveDigestRequest(session:PersonalAuthSession,signal?:AbortSignal):Promise<DigestSessionRecord>{
  const current=active;
  if(!current || current.session!==session)throw new Error("No restored personal user session.");
  return sessionTransaction("readwrite",signal,tx=>new Promise<DigestSessionRecord>((resolve,reject)=>{
    const store=tx.objectStore(DIGEST_SESSION_STORE);
    const req=store.get(DIGEST_SESSION_KEY);
    let reserved:DigestSessionRecord|null=null;
    req.onsuccess=()=>{
      const record=parseDigestSession(req.result);
      if(signal?.aborted || active!==current || !record || !sameIdentity(record,current.record) || generationOf(req.result)!==current.generation){tx.abort();return;}
      if(record.nc>=0xfffffffe){tx.abort();return;}
      reserved={...record,nc:record.nc+1};
      store.put({...req.result,...reserved,generation:current.generation},DIGEST_SESSION_KEY);
    };
    tx.oncomplete=()=>{if(signal?.aborted)reject(signal.reason);else if(reserved && active===current)resolve(reserved);else reject(new Error("Personal user session changed."));};
    tx.onabort=tx.onerror=event=>reject(signal?.aborted?signal.reason:transactionFailure("Cannot reserve the saved Digest nonce count.",tx,event));
  }));
}

/** Metadata from one successful stale-nonce retry, while the same Web Lock is held. */
export function refreshedDigestRecord(previous:DigestSessionRecord,response:Response):DigestSessionRecord|null {
  const header=response.headers.get("x-maestro-digest-refresh");
  if(!response.ok || !header)return null;
  try {
    const metadata=JSON.parse(decodeURIComponent(header));
    const next=parseDigestSession({...previous,...metadata,username:previous.username,graphStore:previous.graphStore,graphPrefix:previous.graphPrefix,ha1:previous.ha1});
    return next && next.nc===1 && next.nonce!==previous.nonce ? next : null;
  }catch{return null;}
}
export async function commitRefreshedDigest(session:PersonalAuthSession,previous:DigestSessionRecord,response:Response):Promise<void>{
  const next=refreshedDigestRecord(previous,response);
  if(!next)return;
  const current=active;
  if(!current || current.session!==session)throw new Error("Personal user session changed.");
  await sessionTransaction("readwrite",undefined,tx=>new Promise<void>((resolve,reject)=>{
    const store=tx.objectStore(DIGEST_SESSION_STORE);
    const req=store.get(DIGEST_SESSION_KEY);
    req.onsuccess=()=>{
      const saved=parseDigestSession(req.result);
      if(active!==current || !saved || !sameIdentity(saved,previous) || generationOf(req.result)!==current.generation || saved.nonce!==previous.nonce || saved.cnonce!==previous.cnonce || saved.nc!==previous.nc){tx.abort();return;}
      store.put({...req.result,...next,generation:current.generation},DIGEST_SESSION_KEY);
    };
    tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=event=>reject(transactionFailure("Personal Digest nonce changed.",tx,event));
  }));
}
export async function forgetDigestSession():Promise<void>{
  disconnectDigestSession();
  await withDigestSessionLock(undefined,async()=>{
  await sessionTransaction("readwrite",undefined,tx=>new Promise<void>((resolve,reject)=>{
    tx.objectStore(DIGEST_SESSION_STORE).delete(DIGEST_SESSION_KEY);
    tx.oncomplete=()=>resolve();
    tx.onabort=tx.onerror=event=>reject(transactionFailure("Could not forget personal user session.",tx,event));
  }));
  notifySessionChanged();
  });
}

/** Read the current generation's serializable data, not the Digest carrier. */
export async function readSessionHydration(session:PersonalAuthSession):Promise<Pick<SavedSession,"snapshot"|"httpOutcome">>{
  const current=active;
  const record=await readRecord();
  if(!current || current!==active || current.session!==session || !record || !sameIdentity(record,current.record) || generationOf(record)!==current.generation)
    throw new Error("Personal user session changed.");
  const snapshot=record.snapshot;
  if(snapshot!==undefined && (!snapshot || !Number.isFinite(snapshot.completedAt) ||
      !Array.isArray(snapshot.bindings) || !snapshot.bindings.some(row=>row?.section?.value==="probe") ||
      !Array.isArray(snapshot.kinds) || !snapshot.kinds.length || !snapshot.kinds.every(row=>typeof row?.id==="string" && typeof row?.pattern==="string") ||
      !Array.isArray(snapshot.servers) || !snapshot.servers.every(row=>typeof row?.uri==="string" && typeof row?.url==="string" && typeof row?.label==="string" && typeof row?.description==="string" && typeof row?.isPersonal==="boolean" && validServerUrlParameters(row?.urlParameters)) ||
      (snapshot.buttons!==undefined && (!Array.isArray(snapshot.buttons) || !snapshot.buttons.every(row=>[row?.uri,row?.action,row?.icon,row?.tooltip,row?.url].every(value=>typeof value==="string")))) ||
      (snapshot.seedRevision!==undefined && (typeof snapshot.seedRevision!=="string" || !/^[a-f0-9]{64}$/.test(snapshot.seedRevision))) ||
      (snapshot.listDigests!==undefined && (!snapshot.listDigests || typeof snapshot.listDigests!=="object" || Array.isArray(snapshot.listDigests) || ["bindings","kinds","servers"].some(key=>typeof (snapshot.listDigests as unknown as Record<string,unknown>)[key]!=="string" || !/^[a-f0-9]{64}$/.test((snapshot.listDigests as Record<string,unknown>)[key] as string)))) ||
      (snapshot.seedManifestEtag!==undefined && (typeof snapshot.seedManifestEtag!=="string" || !/^"sha256-[0-9a-f]{64}"$/.test(snapshot.seedManifestEtag))) ||
      (snapshot.seedGraphRevisions!==undefined && (!snapshot.seedGraphRevisions || typeof snapshot.seedGraphRevisions!=="object" || Array.isArray(snapshot.seedGraphRevisions) || Object.values(snapshot.seedGraphRevisions).some(value=>typeof value!=="string" || !/^[a-f0-9]{64}$/.test(value))))))
    return {httpOutcome:record.httpOutcome};
  return {snapshot,httpOutcome:record.httpOutcome};
}
async function changeSavedSession(session:PersonalAuthSession,change:(record:SavedSession)=>SavedSession,signal?:AbortSignal):Promise<void>{
  const current=active;
  if(!current || current.session!==session)throw new Error("Personal user session changed.");
  signal?.throwIfAborted();
  await sessionTransaction("readwrite",signal,tx=>new Promise<void>((resolve,reject)=>{
    const store=tx.objectStore(DIGEST_SESSION_STORE);
    const req=store.get(DIGEST_SESSION_KEY);
    const abort=()=>{try{tx.abort();}catch{}};
    signal?.addEventListener("abort",abort,{once:true});
    req.onsuccess=()=>{
      const saved=parseDigestSession(req.result);
      if(signal?.aborted || active!==current || !saved || !sameIdentity(saved,current.record) || generationOf(req.result)!==current.generation){abort();return;}
      try{store.put(change({...req.result,...saved,generation:current.generation}),DIGEST_SESSION_KEY);}catch{abort();}
    };
    tx.oncomplete=()=>{signal?.removeEventListener("abort",abort);resolve();};
    tx.onabort=tx.onerror=event=>{signal?.removeEventListener("abort",abort);reject(transactionFailure("Could not persist personal user session.",tx,event));};
  }));
}
export async function commitSessionSnapshot(session:PersonalAuthSession,snapshot:SessionSnapshot,signal:AbortSignal,options:{replaceSeedGraphRevisions?:boolean}={}):Promise<void>{
  // A saved seed snapshot is only a comparison baseline. Current lists must
  // have been re-read before their digests are accepted as the new baseline.
  const verified=await withSeedListDigests(snapshot);
  signal.throwIfAborted();
  await changeSavedSession(session,record=>({
    ...record,
    snapshot:{...verified,seedGraphRevisions:options.replaceSeedGraphRevisions?(verified.seedGraphRevisions??{}):{...(record.snapshot?.seedGraphRevisions??{}),...(verified.seedGraphRevisions??{})}},
  }),signal);
  notifySessionChanged("snapshot");
}
/** Explicit successful mutations merge only the affected projection. */
export async function updateSessionSnapshot(session:PersonalAuthSession,change:Partial<Pick<SessionSnapshot,"buttons"|"servers"|"bindings"|"seedRevision"|"seedManifestEtag"|"seedGraphRevisions">>|((snapshot:SessionSnapshot)=>Partial<Pick<SessionSnapshot,"buttons"|"servers"|"bindings"|"seedRevision"|"seedManifestEtag"|"seedGraphRevisions">>)):Promise<void>{
  await changeSavedSession(session,record=>{
    if(!record.snapshot)throw new Error("Personal session is not initialized.");
    return {...record,snapshot:{...record.snapshot,...(typeof change==="function"?change(record.snapshot):change)}};
  });
  notifySessionChanged("snapshot");
}
export async function rememberDigestHttpOutcome(session:PersonalAuthSession,status:number,at:number):Promise<void>{
  await changeSavedSession(session,record=>record.httpOutcome && record.httpOutcome.at>at ? record : {...record,httpOutcome:{status,at}});
}

/** Persist the ODS application session independently of the SPARQL Digest nonce. */
export async function rememberOdsSession(session:PersonalAuthSession,ods:{sid:string;realm:string}):Promise<void>{
  if(!/^[a-f0-9]{32}$/i.test(ods.sid)||!/^[A-Za-z0-9_-]{1,64}$/.test(ods.realm))
    throw new Error("ODS returned an invalid authenticated session.");
  await changeSavedSession(session,record=>({...record,odsSid:ods.sid.toLowerCase(),odsRealm:ods.realm}));
}

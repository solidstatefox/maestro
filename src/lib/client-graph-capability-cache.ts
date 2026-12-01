/** Positive, short-lived capability evidence only. No cross-account cache,
 * pending promise, credentials, background retry or transport ownership. */
const TTL_MS=5*60_000, MAX_ENTRIES=64;
type Cache=Map<string,number>;
const publicEvidence:Cache=new Map();
const authenticatedEvidence=new WeakMap<object,Cache>();
export function graphCapabilityCache(endpoint:string,session:object|null){
  let cache=session?authenticatedEvidence.get(session):publicEvidence;
  if(!cache){cache=new Map();authenticatedEvidence.set(session!,cache);}
  const entries=cache;
  const key=(capability:string)=>JSON.stringify([endpoint,capability]);
  return {get(capability:string){const k=key(capability),expires=entries.get(k);if(expires===undefined)return undefined;if(expires<=Date.now()){entries.delete(k);return undefined;}return true;},
    set(capability:string,verified:boolean){if(!verified)return;const k=key(capability);entries.delete(k);entries.set(k,Date.now()+TTL_MS);while(entries.size>MAX_ENTRIES){const oldest=entries.keys().next().value;if(oldest===undefined)break;entries.delete(oldest);}}};
}

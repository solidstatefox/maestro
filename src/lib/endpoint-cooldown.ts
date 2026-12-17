import { sanitizeUpstreamDiagnostic } from "./upstream-error";
type RequestDiagnostic = {url:string;method:string;headers:Record<string,string>;body:string;dispatched:boolean;durationMs:number};
type Restriction = {until:number;status:number;statusText:string;headers:Record<string,string>};
const global = globalThis as typeof globalThis & { __maestroReadCooldowns?:Map<string,Restriction>; __maestroReadDiagnostics?:WeakMap<Response,RequestDiagnostic> };
const cooldowns=global.__maestroReadCooldowns??=new Map();
const diagnostics=global.__maestroReadDiagnostics??=new WeakMap();
const key=(url:string)=>{const u=new URL(url);return u.origin+u.pathname.replace(/\/+$/, "");};
export function retryAfterDeadline(value:string|null,now=Date.now()):number|null {
  if(!value)return null;const text=value.trim();
  const until=/^\d+$/.test(text)?now+Number(text)*1000:Date.parse(text);
  return Number.isSafeInteger(until)&&until>now?until:null;
}
const safeHeaders=(headers:HeadersInit|undefined)=>Object.fromEntries([...new Headers(headers)].filter(([name])=>!/authorization|cookie|token|secret|api[-_]?key|credential|session|digest/i.test(name)).map(([name,value])=>[name,sanitizeUpstreamDiagnostic(value,Infinity)]));
export function endpointRestriction(url:string,now=Date.now()):Restriction|undefined {
  const k=key(url),value=cooldowns.get(k);if(value&&value.until<=now){cooldowns.delete(k);return undefined;}return value;
}
export function observeEndpointRestriction(url:string,response:Response,now=Date.now()):void {
  if(![403,405,429,503].includes(response.status)||response.headers.has("x-maestro-endpoint-cooldown"))return;
  const until=retryAfterDeadline(response.headers.get("retry-after"),now);if(!until)return;
  const k=key(url);if((cooldowns.get(k)?.until??0)>=until)return;
  // Limit process-local registry growth, without evicting active restrictions for the same endpoint.
  for(const [id,value] of cooldowns)if(value.until<=now)cooldowns.delete(id);
  cooldowns.set(k,{until,status:response.status,statusText:response.statusText,headers:safeHeaders(response.headers)});
}
export function upstreamRequestDiagnostic(response:Response):RequestDiagnostic|undefined{return diagnostics.get(response);}
function requestDiagnostic(url:string,init:RequestInit):Omit<RequestDiagnostic,"dispatched"|"durationMs"> {
  return {
    url:sanitizeUpstreamDiagnostic(url,Infinity),
    method:init.method??"GET",
    headers:safeHeaders(init.headers),
    body:typeof init.body==="string"?sanitizeUpstreamDiagnostic(init.body,Infinity):
      init.body instanceof URLSearchParams?sanitizeUpstreamDiagnostic(init.body.toString(),Infinity):"",
  };
}

/** Return a synthetic cooldown response without performing network I/O. */
export function endpointCooldownResponse(url:string,init:RequestInit,startedAt=Date.now()):Response|undefined {
  init.signal?.throwIfAborted();
  const restriction=endpointRestriction(url,startedAt);
  if(!restriction)return undefined;
  const seconds=Math.ceil((restriction.until-startedAt)/1000);
  const response=new Response(`Maestro endpoint cooldown: no upstream request dispatched. Prior HTTP ${restriction.status} ${restriction.statusText}; retry after ${new Date(restriction.until).toISOString()}. Original response headers: ${JSON.stringify(restriction.headers)}`,{status:429,statusText:"Endpoint cooldown",headers:{"content-type":"text/plain; charset=utf-8","retry-after":String(seconds),"x-maestro-endpoint-cooldown":new Date(restriction.until).toISOString(),"x-maestro-cooldown-origin-status":String(restriction.status),"x-maestro-upstream-source":"cooldown"}});
  diagnostics.set(response,{...requestDiagnostic(url,init),dispatched:false,durationMs:Date.now()-startedAt});
  return response;
}

/** Record the outcome of a read dispatched by the shared endpoint transaction owner. */
export function recordEndpointRead(url:string,init:RequestInit,response:Response,startedAt=Date.now()):void {
  observeEndpointRestriction(url,response);
  diagnostics.set(response,{...requestDiagnostic(url,init),dispatched:true,durationMs:Date.now()-startedAt});
}

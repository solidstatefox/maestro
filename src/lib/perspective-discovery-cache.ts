"use client";
import { maestroStorageGetPersistent, maestroStorageSetPersistent, maestroStorageRemove } from "@/lib/maestro-storage";
type Entry<T> = { identity: string; expiresAt: number; value: T };
const PREFIX = "perspective-discovery:v2:";
const memory = new Map<string, Entry<unknown>>();
const knownKeys = new Set<string>();
function storageKey(key: string): string { let hash=2166136261; for(let i=0;i<key.length;i++){hash^=key.charCodeAt(i);hash=Math.imul(hash,16777619);} return PREFIX+(hash>>>0).toString(36); }
/** Persist graph-derived discovery evidence locally. Keys are scoped by the caller to session and query. */
export async function getOrLoadPerspectiveDiscovery<T>(key:string,ttlMs:number|((value:T)=>number),loader:(signal?:AbortSignal)=>Promise<T>,signal?:AbortSignal):Promise<T>{
  signal?.throwIfAborted();
  const cached=memory.get(key); if(cached&&cached.expiresAt>Date.now())return cached.value as T; if(cached)memory.delete(key);
  const persistedKey=storageKey(key); knownKeys.add(persistedKey);
  try { const raw=await maestroStorageGetPersistent(persistedKey); signal?.throwIfAborted(); if(raw){const entry=JSON.parse(raw) as Entry<T>;if(entry?.identity===key&&Number.isFinite(entry.expiresAt)&&entry.expiresAt>Date.now()){memory.set(key,entry);return entry.value;}} } catch { /* IndexedDB is an optimization; a failed read must not block discovery. */ }
  signal?.throwIfAborted();
  const value=await loader(signal); signal?.throwIfAborted(); const duration=typeof ttlMs==="function"?ttlMs(value):ttlMs;
  const entry:Entry<T>={identity:key,expiresAt:Date.now()+duration,value}; memory.set(key,entry); while(memory.size>128)memory.delete(memory.keys().next().value!);
  try { await maestroStorageSetPersistent(persistedKey,JSON.stringify(entry)); } catch { /* Retain the in-memory result. */ }
  return value;
}
export function clearPerspectiveDiscoveryCache():void{memory.clear();for(const key of knownKeys)maestroStorageRemove(key);knownKeys.clear();}
if(typeof window!=="undefined"){window.addEventListener("maestro:personal-session-cleared",clearPerspectiveDiscoveryCache);window.addEventListener("maestro:auth-bootstrap-updated",clearPerspectiveDiscoveryCache);}

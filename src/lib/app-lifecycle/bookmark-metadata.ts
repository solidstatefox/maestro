"use client";
import { runActorQuery } from "./actor-query-authority";
import { assign, createActor, fromPromise, setup } from "xstate";
import type { BookmarkMetadata } from "../bookmark-metadata-update";
import { clientQueryFavorites } from "../client-query-favorites";
import { createMaestroOperationClock, type MaestroOperationClock } from "../maestro-query-execution-clock";
export const EDIT_BOOKMARK_REQUEST="maestro:edit-bookmark-metadata";
export const BOOKMARK_METADATA_UPDATED="maestro:bookmark-metadata-updated";
const blank=():BookmarkMetadata=>({title:"",description:"",tags:[],tagVocabulary:"skos"});
type Context={id:string;metadata:BookmarkMetadata;error:string;clock:MaestroOperationClock|null};
type Event={type:"OPEN";id:string;clock?:MaestroOperationClock}|{type:"CHANGE";metadata:BookmarkMetadata}|{type:"SAVE";clock?:MaestroOperationClock}|{type:"CLOSE"};
const initial=():Context=>({id:"",metadata:blank(),error:"",clock:null});
const failure=(e:unknown)=>e instanceof Error?e.message:String(e);
async function request(body:object,signal:AbortSignal,clock:MaestroOperationClock|null){
 clock?.start();
 try { const response=await clientQueryFavorites({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal});
 const data=await response.json();if(!response.ok)throw new Error(data.error??`HTTP ${response.status}`);return data;
 } finally { clock?.complete(); }
}
export const bookmarkMetadataMachine=setup({types:{context:{} as Context,events:{} as Event},actors:{
 read:fromPromise(async({input,signal}:{input:{id:string;clock:MaestroOperationClock|null};signal:AbortSignal}):Promise<BookmarkMetadata>=>{const data=await runActorQuery("bookmark-metadata",signal,owned=>request({action:"read",historyId:input.id},owned,input.clock));if(!data.savedBookmark)throw new Error("Bookmark no longer exists.");return {title:data.title||input.id,description:data.description??"",tags:data.tags??[],tagVocabulary:data.tagVocabulary??"skos"};}),
 write:fromPromise(async({input,signal}:{input:Context;signal:AbortSignal})=>{const data=await runActorQuery("bookmark-metadata",signal,owned=>request({action:"updateMetadata",historyId:input.id,...input.metadata},owned,input.clock));if(!data.updated||data.historyId!==input.id)throw new Error("Bookmark update was not confirmed.");}),
}}).createMachine({id:"bookmark-metadata",initial:"closed",context:initial,on:{CLOSE:{target:".closed",actions:assign(({context})=>{context.clock?.dispose();return initial();})}},states:{
 closed:{on:{OPEN:{target:"reading",actions:assign(({event})=>({...initial(),id:event.id,clock:event.clock??null}))}}},
 reading:{invoke:{src:"read",input:({context})=>({id:context.id,clock:context.clock}),onDone:{target:"editing",actions:assign(({context,event})=>{context.clock?.dispose();return {metadata:event.output,error:""};})},onError:{target:"readFailed",actions:assign(({context,event})=>{context.clock?.dispose();return {error:failure(event.error)};})}}},
 readFailed:{},
 editing:{on:{CHANGE:{actions:assign(({event})=>({metadata:event.metadata,error:""}))},SAVE:{target:"saving",guard:({context})=>Boolean(context.metadata.title.trim()),actions:assign(({event})=>({clock:event.clock??null}))}}},
 saving:{invoke:{src:"write",input:({context})=>context,onDone:{target:"updated",actions:assign(({context})=>{context.clock?.dispose();return {};})},onError:{target:"editing",actions:assign(({context,event})=>{context.clock?.dispose();return {error:failure(event.error)};})}}},
 updated:{},
}});
const fresh=()=>createActor(bookmarkMetadataMachine);
export function createBookmarkMetadataController(){
 let actor:ReturnType<typeof fresh>|null=null;let snapshot=fresh().getSnapshot();let subscription:{unsubscribe():void}|null=null;
 const listeners=new Set<()=>void>();const publish=()=>{for(const listener of listeners)listener();};
 return {start(){if(actor)return;actor=fresh();subscription=actor.subscribe(next=>{snapshot=next;publish();});actor.start();},stop(){snapshot.context.clock?.dispose();subscription?.unsubscribe();subscription=null;actor?.stop();actor=null;snapshot=fresh().getSnapshot();publish();},send(event:Event){if(!actor)return;if(event.type==="OPEN"){if(!snapshot.matches("closed"))return;const clock=createMaestroOperationClock();actor.send({...event,clock});return;}if(event.type==="SAVE"){if(!snapshot.matches("editing")||!snapshot.context.metadata.title.trim())return;const clock=createMaestroOperationClock();actor.send({...event,clock});return;}if(event.type==="CLOSE")snapshot.context.clock?.dispose();actor.send(event);},getClock:()=>snapshot.context.clock,getSnapshot:()=>snapshot,subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}};
}

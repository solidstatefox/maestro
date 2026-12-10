import type {CustomAggregation} from "./axis-specification";
import type {CustomAggregationPreview} from "./executor";
import type {SankeyCoverageGraph} from "../sankey-coverage";
export type CorrespondenceSnapshot={selectedKey:string;queryXml:string;read:(branchId:string)=>Promise<SankeyCoverageGraph>;previewAggregation:(branchId:string,selectedKey:string,custom:CustomAggregation)=>Promise<CustomAggregationPreview>};
const snapshots=new WeakMap<AbortSignal,CorrespondenceSnapshot>();
const listeners=new WeakMap<AbortSignal,Set<()=>void>>();
export function publishCorrespondence(signal:AbortSignal,snapshot:CorrespondenceSnapshot){if(signal.aborted)return;snapshots.set(signal,snapshot);listeners.get(signal)?.forEach(cb=>cb());}
export function correspondenceSnapshot(signal?:AbortSignal){return signal&&!signal.aborted?snapshots.get(signal):undefined;}
export function subscribeCorrespondence(signal:AbortSignal|undefined,cb:()=>void){if(!signal||signal.aborted)return ()=>{};const set=listeners.get(signal)??new Set();listeners.set(signal,set);set.add(cb);signal.addEventListener("abort",cb,{once:true});return ()=>{set.delete(cb);signal.removeEventListener("abort",cb);};}

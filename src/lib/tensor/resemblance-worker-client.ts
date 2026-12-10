import type {TensorWorkerCommand,TensorWorkerCommands,TensorWorkerReply,RemoteComparisonRequest} from "./worker-protocol";
/** The approved XState mount's AbortSignal remains authoritative. A busy
 * worker is terminated on cancellation; completed computations can survive
 * a focus-only remount through the existing workspace-scoped memo. */
type RemoteExecutor=(entry:string,pairs:RemoteComparisonRequest["pairs"],metadata:RemoteComparisonRequest["metadata"])=>Promise<number[]>;
export class ResemblanceWorkerClient {
  private worker:Worker;
  private sequence=0;
  private pending=new Map<number,{resolve:(value:unknown)=>void;reject:(error:Error)=>void;detach:()=>void;phase:(name:string,ms:number)=>void;remote?:RemoteExecutor;signal:AbortSignal}>();
  alive=true;
  constructor(){
    this.worker=new Worker(new URL("./resemblance.worker.ts",import.meta.url),{type:"module",name:"maestro-resemblance"});
    this.worker.onmessage=(event:MessageEvent<TensorWorkerReply>)=>{const reply=event.data,pending=this.pending.get(reply.id);if(!pending)return;
      if("comparisonId" in reply){
        const send=(message:unknown)=>{if(this.alive&&this.pending.get(reply.id)===pending&&!pending.signal.aborted)this.worker.postMessage(message);};
        if(!pending.remote){send({comparisonId:reply.comparisonId,error:"Remote comparison is not authorized"});return;}
        void Promise.resolve().then(()=>{pending.signal.throwIfAborted();return pending.remote!(reply.entry,reply.pairs,reply.metadata);}).then(values=>send({comparisonId:reply.comparisonId,values}),error=>send({comparisonId:reply.comparisonId,error:error instanceof Error?error.message:String(error)}));return;
      }
      if("phase" in reply){pending.phase(reply.phase,reply.milliseconds);return;}
      this.pending.delete(reply.id);pending.detach();if(reply.ok)pending.resolve(reply.value);else pending.reject(new Error(reply.error));};
    this.worker.onerror=event=>this.dispose(new Error(event.message||"Tensor worker failed."));
    this.worker.onmessageerror=()=>this.dispose(new Error("Tensor worker message could not be decoded."));
  }
  // Even preflight cancellation must reject the Promise, never throw into a React effect.
  async call<K extends TensorWorkerCommand>(command:K,input:TensorWorkerCommands[K]["input"],signal:AbortSignal,phase:(name:string,ms:number)=>void,transfer:Transferable[]=[],remote?:RemoteExecutor):Promise<TensorWorkerCommands[K]["output"]>{
    signal.throwIfAborted();if(!this.alive)return Promise.reject(new Error("Tensor worker is no longer available."));
    const id=++this.sequence;
    return new Promise((resolve,reject)=>{
      const abort=()=>{const error=new DOMException("Tensor computation cancelled","AbortError");if(command==="page"||command==="child"||command==="project"||command==="correspondence"){const pending=this.pending.get(id);this.pending.delete(id);pending?.detach();reject(error);}else this.dispose(error);};
      signal.addEventListener("abort",abort,{once:true});
      this.pending.set(id,{resolve:value=>resolve(value as TensorWorkerCommands[K]["output"]),reject,detach:()=>signal.removeEventListener("abort",abort),phase,remote,signal});
      try{this.worker.postMessage({id,command,input},transfer);}catch(error){this.dispose(error instanceof Error?error:new Error(String(error)));}
    });
  }
  dispose(error:Error=new DOMException("Tensor computation disposed","AbortError")){
    if(!this.alive)return;this.alive=false;this.worker.terminate();
    for(const p of this.pending.values()){p.detach();p.reject(error);}this.pending.clear();
  }
}

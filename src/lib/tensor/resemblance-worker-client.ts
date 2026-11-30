import type {TensorWorkerCommand,TensorWorkerCommands,TensorWorkerReply} from "./worker-protocol";
/** The approved XState mount's AbortSignal remains authoritative. A busy
 * worker is terminated on cancellation; completed computations can survive
 * a focus-only remount through the existing workspace-scoped memo. */
export class ResemblanceWorkerClient {
  private worker:Worker;
  private sequence=0;
  private pending=new Map<number,{resolve:(value:unknown)=>void;reject:(error:Error)=>void;detach:()=>void;phase:(name:string,ms:number)=>void}>();
  alive=true;
  constructor(){
    this.worker=new Worker(new URL("./resemblance.worker.ts",import.meta.url),{type:"module",name:"maestro-resemblance"});
    this.worker.onmessage=(event:MessageEvent<TensorWorkerReply>)=>{const reply=event.data,pending=this.pending.get(reply.id);if(!pending)return;
      if("phase" in reply){pending.phase(reply.phase,reply.milliseconds);return;}
      this.pending.delete(reply.id);pending.detach();if(reply.ok)pending.resolve(reply.value);else pending.reject(new Error(reply.error));};
    this.worker.onerror=event=>this.dispose(new Error(event.message||"Tensor worker failed."));
    this.worker.onmessageerror=()=>this.dispose(new Error("Tensor worker message could not be decoded."));
  }
  // Even preflight cancellation must reject the Promise, never throw into a React effect.
  async call<K extends TensorWorkerCommand>(command:K,input:TensorWorkerCommands[K]["input"],signal:AbortSignal,phase:(name:string,ms:number)=>void,transfer:Transferable[]=[]):Promise<TensorWorkerCommands[K]["output"]>{
    signal.throwIfAborted();if(!this.alive)return Promise.reject(new Error("Tensor worker is no longer available."));
    const id=++this.sequence;
    return new Promise((resolve,reject)=>{
      const abort=()=>this.dispose(new DOMException("Tensor computation cancelled","AbortError"));
      signal.addEventListener("abort",abort,{once:true});
      this.pending.set(id,{resolve:value=>resolve(value as TensorWorkerCommands[K]["output"]),reject,detach:()=>signal.removeEventListener("abort",abort),phase});
      try{this.worker.postMessage({id,command,input},transfer);}catch(error){this.dispose(error instanceof Error?error:new Error(String(error)));}
    });
  }
  dispose(error:Error=new DOMException("Tensor computation disposed","AbortError")){
    if(!this.alive)return;this.alive=false;this.worker.terminate();
    for(const p of this.pending.values()){p.detach();p.reject(error);}this.pending.clear();
  }
}

/** The isolated transport VM loads without dependencies. This stub models the
 * public invoked-view contract; the production app uses XState v5 directly. */
const initial = { tab:"browse", viewPanel:"perspectives", viewProvider:null,
  selectedViewUri:"", selectedAnalysisUri:"", histogram:false };
function owner(selection){
  if(selection.tab==="browse")return {key:"browse",tab:"browse",ribbon:"browse"};
  if(selection.tab==="view"){
    const ribbon=selection.viewPanel==="providers"?`providers:${selection.viewProvider||"catalog"}`:
      `perspectives:${selection.selectedViewUri||"default"}`;
    return {key:`view:${ribbon}`,tab:"view",ribbon};
  }
  const ribbon=`${selection.selectedAnalysisUri||"default"}${selection.histogram?":histogram":""}`;
  return {key:`analyze:${ribbon}`,tab:"analyze",ribbon};
}
const offstage=()=>new DOMException('View actor inactive','AbortError');
module.exports={
  maestroOffstageError:offstage,
  createMaestroQueryViewCoordinator(){
    let selection={...initial},active=owner(selection),generation=0,cancelled=false,stopped=false;
    const controllers=new Map(),listeners=new Set(),scopes=new Map();
    const emit=()=>{for(const cb of listeners)cb()};
    const abort=(key)=>{for(const [c,claim] of controllers)if(!key||key===claim){c.abort();controllers.delete(c)}};
    const snapshot=()=>({context:{selection,owner:active,generation,cancelled},matches:state=>state==="cancelled"?cancelled:state==="foreground"?!cancelled&&!stopped:false});
    const requiresPresentation=name=>["record","results","groups"].includes(name);
    const claimFor=name=>name==="shared"?"shared:query":name==="record"||name==="personal"?`${name}:session`:`${name}:presentation`;
    const scopeReady=name=>{const s=scopes.get(name);return Boolean(s?.ready&&s?.key&&!cancelled&&!stopped&&(!requiresPresentation(name)||s.token));};
    return {
      start(){stopped=false;emit()},getSnapshot:snapshot,getActive:()=>active,getSelection:()=>selection,getGeneration:()=>generation,
      subscribe(cb){listeners.add(cb);return()=>listeners.delete(cb)},
      select(next){const updated=owner(next),changed=updated.key!==active.key;selection={...next};
        if(changed){abort(active.key);for(const [name,s] of scopes)if(requiresPresentation(name)){s.token=null;abort(claimFor(name));}active=updated;generation++}emit();return changed},
      observeScope(name,key,ready){const old=scopes.get(name);const claim=claimFor(name);if(old?.key===key&&old.ready===ready)return;abort(claim);scopes.set(name,{key,ready,token:old?.token});emit()},
      ownsPendingKey(key){const name=key.split(':')[0];return ['shared','record','personal','results','groups'].includes(name)?scopeReady(name):key===active.key&&!cancelled&&!stopped},
      isScopeReady:scopeReady,
      mountPresentation(name,ownerKey){if(ownerKey!==active.key||!requiresPresentation(name))return()=>{};const s=scopes.get(name)||{key:"",ready:false};const token=Symbol(name);abort(claimFor(name));s.token=token;scopes.set(name,s);emit();return()=>{if(scopes.get(name)?.token===token){scopes.get(name).token=null;abort(claimFor(name));emit();}};},
      cancel(){cancelled=true;abort();emit()},resume(){cancelled=false;generation++;emit()},
      stop(){stopped=true;abort();emit()},
      execute(scope,run,signal){
        const claimed=scope.tab==='browse' && scope.ribbon==='browse' ? 'browse' : `${scope.tab}:${scope.ribbon}`;
        if(stopped||cancelled||signal?.aborted||!this.ownsPendingKey(claimed))return Promise.reject(offstage());
        const c=new AbortController();controllers.set(c,claimed);
        const onAbort=()=>c.abort();signal?.addEventListener('abort',onAbort,{once:true});
        return new Promise((resolve,reject)=>{
          const abortOne=()=>reject(offstage());c.signal.addEventListener('abort',abortOne,{once:true});
          Promise.resolve().then(()=>{if(c.signal.aborted)throw offstage();return run(c.signal)}).then(result=>{
            if(c.signal.aborted)reject(offstage());else resolve(result);
          },reject).finally(()=>{controllers.delete(c);signal?.removeEventListener('abort',onAbort);});
        });
      },
    };
  },
};

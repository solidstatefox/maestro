"use client";
import {useEffect,useRef,useState} from "react";
import {Download,Upload} from "lucide-react";
import {Button} from "@/components/ui/button";
import {toast} from "@/components/ui/toast";
import {exportHistoryTurtle,importHistoryTurtle} from "@/lib/client-history-transfer";
/** The authenticated personal-session XState worker owns all transport. This
 * component holds only file-selection and presentation state. */
export function HistoryTransferControls({disabled,onImported,onBusyChange}:{disabled:boolean;onImported:()=>void;onBusyChange:(busy:boolean)=>void}){
  const [busy,setBusy]=useState<"import"|"export"|null>(null);
  const fileRef=useRef<HTMLInputElement>(null);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;onBusyChange(false);},[onBusyChange]);
  async function run(action:"import"|"export",file?:File){
    if(disabled||pending.current)return;
    const controller=new AbortController();pending.current=controller;setBusy(action);onBusyChange(true);
    try{
      if(action==="import"){
        if(!file)throw new Error("Select a History Turtle file.");
        if(file.size>8_000_000)throw new Error("History file exceeds the archive safety limit.");
        const count=await importHistoryTurtle(await file.text(),controller.signal);
        controller.signal.throwIfAborted();onImported();
        toast.add({title:"History imported",description:`${count} new RDF triples merged. Existing History and Bookmarks preserved.`,type:"success"});
      }else{
        const result=await exportHistoryTurtle(controller.signal);controller.signal.throwIfAborted();
        const url=URL.createObjectURL(new Blob([result.content],{type:"text/turtle;charset=utf-8"}));
        try{const link=document.createElement("a");link.href=url;link.download=`maestro-history-${new Date().toISOString().slice(0,10)}.ttl`;document.body.appendChild(link);link.click();link.remove();}finally{URL.revokeObjectURL(url);}
        toast.add({title:"History exported",description:`${result.count} RDF triples exported.`,type:"success"});
      }
    }catch(error){if(!controller.signal.aborted)toast.add({title:`Could not ${action} History`,description:error instanceof Error?error.message:String(error),type:"error"});}
    finally{if(pending.current===controller){pending.current=null;setBusy(null);onBusyChange(false);}}
  }
  return <>
    <Button type="button" variant="outline" disabled={disabled||busy!==null} onClick={()=>fileRef.current?.click()}><Upload className="mr-1 size-4" aria-hidden="true"/>{busy==="import"?"Importing…":"Import"}</Button>
    <Button type="button" variant="outline" disabled={disabled||busy!==null} onClick={()=>void run("export")}><Download className="mr-1 size-4" aria-hidden="true"/>{busy==="export"?"Exporting…":"Export"}</Button>
    <input ref={fileRef} type="file" accept=".ttl,text/turtle" className="hidden" aria-label="Choose History Turtle export" onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void run("import",file);}}/>
  </>;
}

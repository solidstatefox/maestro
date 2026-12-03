"use client";

import { useEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { ClockFading } from "lucide-react";
import { retryMaestroComponent } from "@/lib/maestro-component-retry";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getMaestroIncompleteResults, subscribeMaestroIncompleteResults } from "@/lib/maestro-incomplete-results";

/** Display an Anytime result marker only for a widget whose most recent query was incomplete. */

export function IncompleteWidgetIndicator({ source, inheritColor = false, localStatus, onRetry }: { source: string; inheritColor?: boolean; localStatus?: {incomplete:boolean;message:string;requestId?:string}; onRetry?:()=>void }) {
  const [status, setStatus] = useState(() => getMaestroIncompleteResults(source));
  useEffect(() => {
    setStatus(getMaestroIncompleteResults(source));
    return subscribeMaestroIncompleteResults(() => setStatus(getMaestroIncompleteResults(source)));
  }, [source]);
  const shown = localStatus ?? status;
  if (!shown?.incomplete) return null;
  return (
    <Tooltip>
      <TooltipTrigger render={<button type="button" className={`inline-flex shrink-0 cursor-pointer items-center rounded-sm ${inheritColor ? "text-inherit hover:opacity-80" : "hover:text-primary"} focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring`} onClick={(event) => { event.stopPropagation(); if(onRetry)onRetry();else retryMaestroComponent(source); }} aria-label={`Retry only ${source} query`} title={`Retry only ${source} query`}>
        <ClockFading className="size-4" aria-hidden="true" />
      </button>} />
      <TooltipContent className="z-[100] max-w-xs break-words">
        <span className="font-medium">Incomplete Virtuoso Anytime results · Click to retry this component only</span>
        <span className="mt-1 block">{shown.message || "The graph server stopped the query before completion. Available rows are shown."}</span>
        {shown.requestId && <span className="mt-1 block">Request: {shown.requestId}</span>}
      </TooltipContent>
    </Tooltip>
  );
}



/** One toolbar indicator, multiple independently retryable query states. */
export function CombinedIncompleteWidgetIndicator({ sources }: {sources:readonly string[]}) {
  const [revision,setRevision]=useState(0);
  useEffect(()=>subscribeMaestroIncompleteResults(()=>setRevision(value=>value+1)),[]);
  void revision;
  const incomplete=sources.flatMap(source=>{const state=getMaestroIncompleteResults(source);return state?.incomplete?[state]:[];});
  if(!incomplete.length)return null;
  return <Popover.Root><Popover.Trigger aria-label="Incomplete Results queries" className="inline-flex shrink-0 items-center rounded-sm hover:text-primary"><ClockFading className="size-4" aria-hidden="true"/></Popover.Trigger><Popover.Portal><Popover.Positioner side="bottom" sideOffset={5} className="z-[220]">
    <Popover.Popup className="w-80 space-y-2 rounded-md border bg-popover p-3 text-xs shadow-lg"><strong>Incomplete Virtuoso Anytime results</strong>{incomplete.map(state=><div key={state.source} className="space-y-1 border-t pt-2"><div className="font-medium">{state.source}</div><div className="break-words">{state.message||"The graph server stopped the query before completion."}</div>{state.requestId&&<div>Request: {state.requestId}</div>}<button type="button" className="rounded border px-2 py-1" onClick={()=>retryMaestroComponent(state.source)}>Retry {state.source}</button></div>)}</Popover.Popup></Popover.Positioner></Popover.Portal></Popover.Root>;
}

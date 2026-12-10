"use client";
import { ChevronLeft,ChevronRight } from "lucide-react";
import { useEffect,useRef,useState,type ReactNode } from "react";
/** View/Analyze ribbon viewport. Its controls appear only on *measured*
 * overflow, not an arbitrary number of buttons. Scrolling never selects a
 * provider and never starts an XState execution context. */
export function ResponsiveRibbonCarousel({children,label}:{children:ReactNode;label:string}) {
  const viewport=useRef<HTMLDivElement>(null),track=useRef<HTMLDivElement>(null);
  const [state,setState]=useState({overflow:false,left:false,right:false});
  useEffect(()=>{
    const measure=()=>{
      const el=viewport.current;if(!el)return;
      const overflow=el.scrollWidth>el.clientWidth+2;
      setState(previous=>{
        const next={overflow,left:overflow&&el.scrollLeft>1,right:overflow&&el.scrollLeft+el.clientWidth<el.scrollWidth-2};
        return previous.overflow===next.overflow&&previous.left===next.left&&previous.right===next.right?previous:next;
      });
    };
    measure();
    const observer=new ResizeObserver(measure);
    if(viewport.current)observer.observe(viewport.current);
    if(track.current)observer.observe(track.current);
    return ()=>observer.disconnect();
  },[children]);
  useEffect(()=>{
    const el=viewport.current, selected=track.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if(!el||!selected)return;
    const left=selected.offsetLeft, right=left+selected.offsetWidth;
    if(left<el.scrollLeft)el.scrollTo({left:Math.max(0,left-12),behavior:"smooth"});
    else if(right>el.scrollLeft+el.clientWidth)el.scrollTo({left:right-el.clientWidth+12,behavior:"smooth"});
  },[children]);
  const scroll=(dir:-1|1)=>viewport.current?.scrollBy({left:dir*Math.max(120,(viewport.current?.clientWidth||240)*.7),behavior:"smooth"});
  return <div className="flex h-full min-w-0 w-full items-center gap-1" data-maestro-ribbon-overflow={state.overflow?"scroll":"fit"}>
    {state.overflow&&<button type="button" aria-label={`Scroll ${label} left`} title={`Previous ${label}`} disabled={!state.left}
      className="shrink-0 rounded border p-1.5 text-muted-foreground hover:bg-accent disabled:opacity-30" onClick={()=>scroll(-1)}><ChevronLeft className="size-4"/></button>}
    <div ref={viewport} onScroll={()=>{
      const el=viewport.current;if(!el)return;
      setState(prev=>({...prev,left:el.scrollLeft>1,right:el.scrollLeft+el.clientWidth<el.scrollWidth-2}));
    }} className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label={`${label} carousel`}>
      <div ref={track} className="flex min-w-max flex-nowrap items-center gap-1" role="toolbar" aria-label={label}>{children}</div>
    </div>
    {state.overflow&&<button type="button" aria-label={`Scroll ${label} right`} title={`Next ${label}`} disabled={!state.right}
      className="shrink-0 rounded border p-1.5 text-muted-foreground hover:bg-accent disabled:opacity-30" onClick={()=>scroll(1)}><ChevronRight className="size-4"/></button>}
  </div>;
}

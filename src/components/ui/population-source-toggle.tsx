"use client";
import {InputGroupButton,InputGroupAddon} from "@/components/ui/input-group";
import {Tooltip,TooltipTrigger,TooltipContent} from "@/components/ui/tooltip";
import {ProviderIcon,isProviderIconName} from "@/components/ui/provider-icon";
import {populationSourceEnabled,type PopulationSourceToggle} from "@/lib/population-source";
export function PopulationSourceToggles({toggles,attributes,onToggle,placement}:{toggles:readonly PopulationSourceToggle[];attributes:Readonly<Record<string,string>>;onToggle:(provider:string,source:string)=>void;placement:"breadcrumb"|"query-tree"}){
  const controls=toggles.filter(t=>isProviderIconName(t.icon)).map(t=>{
    const pressed=populationSourceEnabled(attributes,t.source);
    const props={type:"button" as const,"aria-label":t.source.label,"aria-pressed":pressed,onClick:(event:React.MouseEvent)=>{event.stopPropagation();onToggle(t.provider,t.source.iri);}};
    const icon=<ProviderIcon name={t.icon} fallbackName="database" className="size-4" aria-hidden="true"/>;
    const control=placement==="breadcrumb"?<InputGroupButton {...props} variant="ghost" size="icon-sm" className="h-9 w-8 rounded-none bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 aria-pressed:text-foreground">{icon}</InputGroupButton>:<button {...props} className="mt-0.5 inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:text-foreground">{icon}</button>;
    return <Tooltip key={t.source.iri}><TooltipTrigger render={control}/><TooltipContent>{t.source.label}: {pressed?"On":"Off"}</TooltipContent></Tooltip>;
  });
  return placement==="breadcrumb"&&controls.length?<InputGroupAddon align="inline-start" className="h-full gap-0 bg-background px-0">{controls}</InputGroupAddon>:<>{controls}</>;
}

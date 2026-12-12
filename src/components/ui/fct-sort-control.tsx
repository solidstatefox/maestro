"use client";

import { useState, type FocusEvent } from "react";
import {
  ArrowDownAZ, ArrowDownZA, ArrowDown01, ArrowDown10,
  ClockArrowUp, ClockArrowDown, CalendarArrowUp, CalendarArrowDown, ArrowDown01, ArrowDown10, CableCar,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FctSortKind } from "@/lib/fct-sort-kind";
import type { SortToggleDefinition } from "@/lib/sparql-builder-catalogue-store";

const SORT_ICONS: Record<FctSortKind, { asc: LucideIcon; desc: LucideIcon; label: string }> = {
  text: { asc: ArrowDownAZ, desc: ArrowDownZA, label: "text" },
  numeric: { asc: ArrowDown01, desc: ArrowDown10, label: "numeric" },
  time: { asc: ClockArrowUp, desc: ClockArrowDown, label: "time" },
  date: { asc: CalendarArrowUp, desc: CalendarArrowDown, label: "date" },
};

/** Shared server-side FCT sort direction control. The active state stays visible; hover/focus reveals both directions. */
export function FctSortControl({ kind, desc, onChange }: {
  kind: FctSortKind;
  desc: boolean;
  onChange: (desc: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const icons = SORT_ICONS[kind];
  const ActiveIcon = desc ? icons.desc : icons.asc;
  const expand = () => setExpanded(true);
  const collapse = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setExpanded(false);
  };
  return (
    <div
      data-maestro-sort-control={kind}
      className="relative inline-flex items-center"
      onMouseEnter={expand}
      onMouseLeave={() => setExpanded(false)}
      onFocusCapture={expand}
      onBlurCapture={collapse}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label={`Sort by ${icons.label} ${desc ? "descending" : "ascending"}`}
        aria-pressed="true"
        title={`Sort by ${icons.label} ${desc ? "descending" : "ascending"}`}
        onClick={() => onChange(!desc)}
      >
        <ActiveIcon className="size-4" aria-hidden="true" />
      </Button>
      {expanded && (
        <div className="absolute left-full top-0 z-50 ml-1 inline-flex items-center gap-1 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          <Button type="button" variant="ghost" size="icon" className="size-8"
            aria-label={`Sort ${icons.label} ascending`} aria-pressed={!desc}
            title={`Sort ${icons.label} ascending`} onClick={() => onChange(false)}>
            <icons.asc className="size-4" aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="size-8"
            aria-label={`Sort ${icons.label} descending`} aria-pressed={desc}
            title={`Sort ${icons.label} descending`} onClick={() => onChange(true)}>
            <icons.desc className="size-4" aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
}

const PROFILE_SORT_ICONS:Record<string,LucideIcon>={
  "arrow-down-0-1":ArrowDown01,"arrow-down-1-0":ArrowDown10,"cable-car":CableCar,
};
export function FctSortToggleGroup({definitions,activeSort,activeDirection}:{
  definitions:readonly SortToggleDefinition[];activeSort?:string;activeDirection?:"ASC"|"DESC";
}){
  const groups=new Map<string,SortToggleDefinition[]>();
  for(const definition of definitions){const group=groups.get(definition.type)??[];group.push(definition);groups.set(definition.type,group);}
  return <div className="inline-flex items-center gap-1" data-maestro-profile-sort>
    {[...groups.entries()].map(([type,items])=><div key={type} className="inline-flex items-center gap-0.5">
      {items.map(definition=>{
        const Icon=PROFILE_SORT_ICONS[definition.icon];
        if(!Icon)return null;
        const selected=activeSort===definition.sparql&&activeDirection===definition.direction;
        return <Button key={definition.id} type="button" variant={selected?"secondary":"ghost"} size="icon"
          className="size-8" aria-label={definition.label} aria-pressed={selected}
          title={definition.label} onClick={()=>definition.onSort(definition.sparql,definition.direction)}>
          <Icon className="size-4" aria-hidden="true"/>
        </Button>;
      })}
    </div>)}
  </div>;
}

"use client";

import { useState, useSyncExternalStore, type FocusEvent } from "react";
import {
  ArrowDownAZ, ArrowDownZA, ArrowDown01, ArrowDown10,
  ClockArrowUp, ClockArrowDown, CalendarArrowUp, CalendarArrowDown,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FctSortKind } from "@/lib/fct-sort-kind";
import {getActiveSparqlBuilderCatalogue,subscribeSparqlBuilderCatalogue} from "@/lib/sparql-builder-catalogue-store";

const SORT_ICON_COMPONENTS:Record<string,LucideIcon>={
  "arrow-down-a-z":ArrowDownAZ,"arrow-down-z-a":ArrowDownZA,
  "arrow-down-0-1":ArrowDown01,"arrow-down-1-0":ArrowDown10,
  "clock-arrow-up":ClockArrowUp,"clock-arrow-down":ClockArrowDown,
  "calendar-arrow-up":CalendarArrowUp,"calendar-arrow-down":CalendarArrowDown,
};

/** Shared server-side FCT sort direction control. The active state stays visible; hover/focus reveals both directions. */
export function FctSortControl({ kind, desc, onChange }: {
  kind: FctSortKind;
  desc: boolean;
  onChange: (desc: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const catalogue=useSyncExternalStore(subscribeSparqlBuilderCatalogue,getActiveSparqlBuilderCatalogue,()=>null);
  const metadata=catalogue?.sortMetadata.find(item=>item.kind===kind);
  const AscIcon=metadata?SORT_ICON_COMPONENTS[metadata.ascendingIcon]:undefined;
  const DescIcon=metadata?SORT_ICON_COMPONENTS[metadata.descendingIcon]:undefined;
  if(!metadata||!AscIcon||!DescIcon)return null;
  const ActiveIcon = desc ? DescIcon : AscIcon;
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
        aria-label={`Sort by ${metadata.label.toLowerCase()} ${desc ? "descending" : "ascending"}`}
        aria-pressed="true"
        title={`Sort by ${metadata.label.toLowerCase()} ${desc ? "descending" : "ascending"}`}
        onClick={() => onChange(!desc)}
      >
        <ActiveIcon className="size-4" aria-hidden="true" />
      </Button>
      {expanded && (
        <div className="absolute left-full top-0 z-50 ml-1 inline-flex items-center gap-1 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          <Button type="button" variant="ghost" size="icon" className="size-8"
            aria-label={metadata.ascendingLabel} aria-pressed={!desc}
            title={metadata.ascendingLabel} onClick={() => onChange(false)}>
            <AscIcon className="size-4" aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="size-8"
            aria-label={metadata.descendingLabel} aria-pressed={desc}
            title={metadata.descendingLabel} onClick={() => onChange(true)}>
            <DescIcon className="size-4" aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
}


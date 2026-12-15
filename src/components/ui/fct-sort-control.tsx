"use client";

import { useState, type FocusEvent } from "react";
import {
  ArrowDownAZ, ArrowDownZA, ArrowDown01, ArrowDown10,
  ClockArrowUp, ClockArrowDown, CalendarArrowUp, CalendarArrowDown,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FctSortKind } from "@/lib/fct-sort-kind";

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


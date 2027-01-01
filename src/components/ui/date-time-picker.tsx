"use client";

import { useEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { CalendarDays, Clock3 } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { fctQueryTreeApi } from "@/lib/fct-query-api";

const pad = (value: number) => String(value).padStart(2, "0");
const localDateTime = (value: string) => {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const localToUtc = (value: string) => value ? new Date(value).toISOString() : "";

export function DateTimePicker({ label, value, onChange, minDate, maxDate, disabled = false, showTime = true }: {
  label: string; value: string; onChange: (next: string) => void; minDate?: string; maxDate?: string; disabled?: boolean; showTime?: boolean;
}) {
  const selected = /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";
  const [shown, setShown] = useState<Date>(() => selected ? new Date(`${selected}T12:00:00`) : new Date());
  const [time, setTime] = useState(() => value.slice(11, 16) || "00:00");

  useEffect(() => {
    if (selected) setShown(new Date(`${selected}T12:00:00`));
    if (value.length >= 16) setTime(value.slice(11, 16));
  }, [selected, value]);

  const isAllowed = (date: Date) => {
    const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    return !disabled && (!minDate || day >= minDate.slice(0, 10)) && (!maxDate || day <= maxDate.slice(0, 10));
  };
  const emit = (day: string, nextTime = time) => {
    const date = new Date(`${day}T12:00:00`);
    if (isAllowed(date)) onChange(showTime ? `${day}T${nextTime}` : day);
  };
  const selectedDate = selected ? new Date(`${selected}T12:00:00`) : undefined;

  return <div className="flex min-w-0 flex-col gap-1">
    <span className="text-xs text-muted-foreground">{label}</span>
    <Popover.Root>
      <Popover.Trigger disabled={disabled} aria-label={`Choose ${label.toLowerCase()} date${showTime ? " and time" : ""}`} className="flex h-9 min-w-0 items-center gap-2 rounded-md border bg-background px-2 text-left text-xs hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40">
        <CalendarDays className="size-4 shrink-0"/><span className="truncate">{value ? value.replace("T", " · ") : (showTime ? "Select date and time" : "Select date")}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} className="z-50">
          <Popover.Popup className="w-auto rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg outline-none">
            <Calendar
              mode="single"
              selected={selectedDate}
              month={shown}
              onMonthChange={setShown}
              onSelect={date => { if (date) emit(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`); }}
              disabled={date => !isAllowed(date)}
              className="p-0"
            />
            {showTime && <div className="mt-3 flex items-center gap-2 border-t pt-3">
              <Clock3 className="size-4 text-muted-foreground"/>
              <label className="flex flex-1 items-center gap-2 text-xs text-muted-foreground">
                Time
                <Input type="time" step="60" value={time} onChange={event => { setTime(event.target.value); if (selected) emit(selected, event.target.value); }} className="h-8 min-w-0"/>
              </label>
            </div>}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  </div>;
}

const XSD_DATE_TIME = "http://www.w3.org/2001/XMLSchema#dateTime";

/** Calendar provider's bounded date-time range control. Both pickers share
 * the population domain and respect the other selected endpoint. */
export function CalendarDateRangePicker({ nodeId, minDate, maxDate, start, end }: {
  nodeId: string;
  minDate: string;
  maxDate: string;
  start: string;
  end: string;
}) {
  const localStart = localDateTime(start);
  const localEnd = localDateTime(end);
  const commit = (nextStart: string, nextEnd: string) => {
    if (!nextStart || !nextEnd || nextStart > nextEnd) return;
    fctQueryTreeApi.setPropertyRange(undefined, nodeId, localToUtc(nextStart), localToUtc(nextEnd), XSD_DATE_TIME);
  };
  return <div className="flex min-w-0 flex-col gap-2 px-2 py-2">
    <DateTimePicker
      label="From"
      value={localStart}
      minDate={minDate}
      maxDate={localEnd ? localEnd.slice(0, 10) : maxDate}
      onChange={value => commit(value, localEnd)}
    />
    <DateTimePicker
      label="To"
      value={localEnd}
      minDate={localStart ? localStart.slice(0, 10) : minDate}
      maxDate={maxDate}
      onChange={value => commit(localStart, value)}
    />
  </div>;
}

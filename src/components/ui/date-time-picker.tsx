"use client";

import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
import type { DateRange } from "react-day-picker";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fctQueryTreeApi } from "@/lib/fct-query-api";

const pad = (value: number) => String(value).padStart(2, "0");
const localDateTime = (value: string) => {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const localToUtc = (value: string) => value ? new Date(value).toISOString() : "";
const dateOnly = (value: string) => /^\\d{4}-\\d{2}-\\d{2}/.test(value) ? value.slice(0, 10) : "";
const toCalendarDate = (value: string) => value ? new Date(`${value}T12:00:00`) : undefined;
const toDateKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function DateTimePicker({ label, value, onChange, minDate, maxDate, disabled = false, showTime = true }: {
  label: string; value: string; onChange: (next: string) => void; minDate?: string; maxDate?: string; disabled?: boolean; showTime?: boolean;
}) {
  const selected = /^\\d{4}-\\d{2}-\\d{2}/.test(value) ? value.slice(0, 10) : "";
  const [shown, setShown] = useState<Date>(() => selected ? new Date(`${selected}T12:00:00`) : new Date());
  const [time, setTime] = useState(() => value.slice(11, 16) || "00:00");
  const [open, setOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(selected);
  const [draftTime, setDraftTime] = useState(time);

  useEffect(() => {
    if (selected) setShown(new Date(`${selected}T12:00:00`));
    if (value.length >= 16) setTime(value.slice(11, 16));
    if (!open) {
      setDraftDate(selected);
      setDraftTime(value.slice(11, 16) || "00:00");
    }
  }, [selected, value, open]);

  const isAllowed = (date: Date) => {
    const day = toDateKey(date);
    return !disabled && (!minDate || day >= minDate.slice(0, 10)) && (!maxDate || day <= maxDate.slice(0, 10));
  };
  const emit = (day: string, nextTime = draftTime) => {
    const date = new Date(`${day}T12:00:00`);
    if (isAllowed(date)) setDraftDate(day);
  };
  const selectedDate = draftDate ? new Date(`${draftDate}T12:00:00`) : undefined;

  return <div className="flex min-w-0 flex-col gap-1">
    <span className="text-xs text-muted-foreground">{label}</span>
    <Popover open={open} onOpenChange={nextOpen => {
      if (nextOpen) {
        setDraftDate(selected);
        setDraftTime(value.slice(11, 16) || "00:00");
        setOpen(true);
        return;
      }
      if (draftDate) {
        const next = showTime ? `${draftDate}T${draftTime}` : draftDate;
        onChange(next);
        setTime(draftTime);
      }
      setOpen(false);
    }}>
      <PopoverTrigger disabled={disabled} aria-label={`Choose ${label.toLowerCase()} date${showTime ? " and time" : ""}`} className="flex h-9 min-w-0 items-center gap-2 rounded-md border bg-background px-2 text-left text-xs hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40">
        <CalendarDays className="size-4 shrink-0"/><span className="truncate">{value ? value.replace("T", " · ") : (showTime ? "Select date and time" : "Select date")}</span>
      </PopoverTrigger>
      <PopoverContent sideOffset={6} className="w-auto p-3">
        <Calendar
          mode="single"
          selected={selectedDate}
          month={shown}
          startMonth={toCalendarDate(minDate?.slice(0, 10) ?? "")}
          endMonth={toCalendarDate(maxDate?.slice(0, 10) ?? "")}
          onMonthChange={setShown}
          onSelect={date => { if (date) emit(toDateKey(date)); }}
          disabled={date => !isAllowed(date)}
          className="p-0"
        />
        {showTime && <div className="mt-3 flex items-center gap-2 border-t pt-3">
          <label className="flex flex-1 items-center gap-2 text-xs text-muted-foreground">
            Time
            <Input type="time" step="60" value={draftTime} onChange={event => setDraftTime(event.target.value)} className="h-8 min-w-0"/>
          </label>
        </div>}
      </PopoverContent>
    </Popover>
  </div>;
}

const XSD_DATE_TIME = "http://www.w3.org/2001/XMLSchema#dateTime";

/** Calendar provider's bounded date-time range control. */
export function CalendarDateRangePicker({ nodeId, minDate, maxDate, start, end }: {
  nodeId: string;
  minDate: string;
  maxDate: string;
  start: string;
  end: string;
}) {
  const localStart = localDateTime(start);
  const localEnd = localDateTime(end);
  const startDay = dateOnly(localStart);
  const endDay = dateOnly(localEnd);
  const [shown, setShown] = useState<Date>(() => toCalendarDate(startDay) ?? new Date());
  const [selectedRange, setSelectedRange] = useState<DateRange | undefined>(() => ({
    from: toCalendarDate(startDay),
    to: toCalendarDate(endDay),
  }));

  useEffect(() => {
    setSelectedRange({ from: toCalendarDate(startDay), to: toCalendarDate(endDay) });
    if (startDay) setShown(toCalendarDate(startDay)!);
  }, [startDay, endDay]);

  const commit = (nextStart: string, nextEnd: string) => {
    if (!nextStart || !nextEnd || nextStart > nextEnd) return;
    fctQueryTreeApi.setPropertyRange(undefined, nodeId, localToUtc(nextStart), localToUtc(nextEnd), XSD_DATE_TIME);
  };
  const isAllowed = (date: Date) => {
    const day = toDateKey(date);
    return (!minDate || day >= minDate.slice(0, 10)) && (!maxDate || day <= maxDate.slice(0, 10));
  };
  const updateRange = (range: DateRange | undefined) => {
    setSelectedRange(range);
    if (range?.from && range.to) {
      const nextStart = `${toDateKey(range.from)}T${localStart.slice(11, 16) || "00:00"}`;
      const nextEnd = `${toDateKey(range.to)}T${localEnd.slice(11, 16) || "00:00"}`;
      commit(nextStart, nextEnd);
    }
  };
  const updateTime = (endpoint: "start" | "end", time: string) => {
    if (endpoint === "start" && startDay) {
      commit(`${startDay}T${time}`, localEnd);
    } else if (endpoint === "end" && endDay) {
      commit(localStart, `${endDay}T${time}`);
    }
  };

  return <div className="min-w-0 px-2 py-2">
    <Popover>
      <PopoverTrigger aria-label="Choose date and time range" className="flex h-9 w-full min-w-0 items-center gap-2 rounded-md border bg-background px-2 text-left text-xs hover:bg-accent">
        <CalendarDays className="size-4 shrink-0"/>
        <span className="truncate">{startDay && endDay ? `${startDay} ${localStart.slice(11, 16)} – ${endDay} ${localEnd.slice(11, 16)}` : "Select date and time range"}</span>
      </PopoverTrigger>
      <PopoverContent sideOffset={6} className="w-auto p-3">
        <Calendar
          mode="range"
          selected={selectedRange}
          month={shown}
          startMonth={toCalendarDate(minDate.slice(0, 10))}
          endMonth={toCalendarDate(maxDate.slice(0, 10))}
          onMonthChange={setShown}
          onSelect={updateRange}
          disabled={date => !isAllowed(date)}
          className="p-0"
        />
        <div className="mt-3 grid grid-cols-2 gap-3 border-t pt-3">
          <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
            Start Time
            <Input type="time" step="60" value={localStart.slice(11, 16) || "00:00"} onChange={event => updateTime("start", event.target.value)} className="h-8 min-w-0"/>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
            End Time
            <Input type="time" step="60" value={localEnd.slice(11, 16) || "00:00"} onChange={event => updateTime("end", event.target.value)} className="h-8 min-w-0"/>
          </label>
        </div>
      </PopoverContent>
    </Popover>
  </div>;
}

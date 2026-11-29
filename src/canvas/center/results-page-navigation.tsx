"use client";
/** Shared Results pagination presentation; the owning controller supplies
 * page position and transitions. Never acquires or sorts data itself. */
export function ResultsPageNavigation({position,previousDisabled,nextDisabled,onPrevious,onNext}: {
  position: string; previousDisabled: boolean; nextDisabled: boolean; onPrevious: () => void; onNext: () => void;
}) {
  return <div className="flex min-h-[42px] shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2 text-xs">
    <span className="text-muted-foreground" aria-live="polite">{position}</span>
    <div className="flex shrink-0 items-center gap-2">
      <button type="button" className="rounded-md border border-input px-2 py-1 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40" onClick={onPrevious} disabled={previousDisabled}>Previous</button>
      <button type="button" className="rounded-md border border-input px-2 py-1 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40" onClick={onNext} disabled={nextDisabled}>Next</button>
    </div>
  </div>;
}

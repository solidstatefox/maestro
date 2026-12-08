"use client";
import { ErrorDetails } from "@/components/ui/error-details";
import { Star, EyeOff, Eye, EyeClosed } from "lucide-react";
import type { PersonalStatusPage } from "@/canvas/controllers/personal-record-status";
export function RecordStarButton({ statuses }: { statuses: PersonalStatusPage }) {
  if (!statuses.enabled) return null;
  const starred = statuses.selectedRecordStatuses.includes("Starred");
  return <button type="button" aria-label={starred ? "Remove star" : "Star Record"} title={starred ? "Unstar" : "Star"}
    aria-pressed={starred} disabled={statuses.recordBusy} onClick={() => void statuses.toggleRecordStatus("Starred", !starred)}
    className={`inline-flex size-7 items-center justify-center rounded-md border border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 ${starred ? "border-amber-500/40 bg-amber-500/10 text-amber-600 hover:bg-amber-500/15 hover:text-amber-600 dark:border-amber-400/40 dark:bg-amber-400/10 dark:text-amber-300 dark:hover:bg-amber-400/15 dark:hover:text-amber-300" : ""}`}>
      <Star className={`size-4 ${starred ? "fill-current" : ""}`} aria-hidden="true" />
  </button>;
}
export function RecordStatusButtons({ statuses }: { statuses: PersonalStatusPage }) {
  if (!statuses.enabled) return null;
  const seen = statuses.selectedRecordStatuses.includes("Seen");
  const hidden = statuses.selectedRecordHidden;
  return <div className="flex w-full flex-wrap items-center gap-2 pt-1" role="group" aria-label="Personal Record status">
    <button type="button" disabled={statuses.recordBusy} aria-pressed={seen} onClick={() => void statuses.toggleRecordStatus("Seen", !seen)}
      className={`inline-flex min-h-7 items-center gap-1 rounded-md border px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50 ${seen ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15" : "border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground"}`}
      title={seen ? "Mark Record Unseen" : "Mark Record Seen"}>
      {seen ? <Eye className="size-4" aria-hidden="true" /> : <EyeOff className="size-4" aria-hidden="true" />}{seen ? "Seen" : "Unseen"}
    </button>
    <button type="button" disabled={statuses.recordBusy} aria-pressed={hidden} onClick={() => void statuses.toggleHidden(!hidden)}
      className={`inline-flex min-h-7 items-center gap-1 rounded-md border px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50 ${hidden ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15" : "border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground"}`}
      title={hidden ? "Unhide Record" : "Hide Record"}>
      {hidden ? <Eye className="size-4" aria-hidden="true" /> : <EyeClosed className="size-4" aria-hidden="true" />}{hidden ? "Unhide" : "Hide"}
    </button>
    {statuses.error && <ErrorDetails prefix="Record Status" error={statuses.error} />}
  </div>;
}

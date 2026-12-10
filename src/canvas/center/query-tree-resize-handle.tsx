"use client";
import type { Dispatch, RefObject, SetStateAction } from "react";
export function QueryTreeResizeHandle({ centralPaneRef, queryTreeHeightPercent, setQueryTreeHeightPercent }: {centralPaneRef: RefObject<HTMLElement | null>; queryTreeHeightPercent: number; setQueryTreeHeightPercent: Dispatch<SetStateAction<number>>}) {
  return <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize Query Tree height"
                aria-valuemin={15}
                aria-valuemax={75}
                aria-valuenow={Math.round(queryTreeHeightPercent)}
                tabIndex={0}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  if (!(event.buttons & 1) || !centralPaneRef.current) return;
                  const bounds = centralPaneRef.current.getBoundingClientRect();
                  if (bounds.height <= 0) return;
                  const next = Math.max(15, Math.min(75, ((bounds.bottom - event.clientY) / bounds.height) * 100));
                  setQueryTreeHeightPercent(Math.round(next * 10) / 10);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                  event.preventDefault();
                  setQueryTreeHeightPercent((height) => Math.max(15, Math.min(75, height + (event.key === "ArrowUp" ? 2 : -2))));
                }}
                className="z-10 flex h-2 shrink-0 cursor-row-resize touch-none items-center justify-center border-y border-border bg-muted/70 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              ><span className="h-0.5 w-10 rounded-full bg-muted-foreground/60" /></div>;
}

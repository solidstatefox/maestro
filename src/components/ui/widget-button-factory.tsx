"use client";

import type { ReactNode } from "react";

/** Shared widget-button anatomy: optional icon-only actions, one primary
 * icon-and-label action, and an optional count/progress tally. The factory
 * owns layout only; each supplied control owns its behavior and semantics. */
export function WidgetButtonFactory({
  iconButtons = [],
  mainButton,
  counter,
  after,
  dataLeftWidgetButtonTray = false,
  className = "",
}: {
  iconButtons?: ReactNode[];
  mainButton?: ReactNode;
  counter?: ReactNode;
  after?: ReactNode;
  dataLeftWidgetButtonTray?: boolean;
  className?: string;
}) {
  return <div data-widget-button-factory data-left-widget-button-tray={dataLeftWidgetButtonTray || undefined}
    className={`inline-flex shrink-0 items-center gap-1 ${className}`}>
    {iconButtons.map((button, index) => <span key={index} data-widget-icon-action className="inline-flex shrink-0">{button}</span>)}
    {mainButton != null && <span data-widget-main-action className="inline-flex shrink-0">{mainButton}</span>}
    {counter != null && <span data-widget-counter className="inline-flex shrink-0">{counter}</span>}
    {after}
  </div>;
}

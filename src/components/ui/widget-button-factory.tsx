"use client";

import type { ReactNode } from "react";
import { ButtonGroup } from "@/components/ui/button-group";

/** Shared header-button anatomy: icon actions, a labeled primary action,
 * and an adjoining count/tally button. Button behavior stays with each slot. */
export function WidgetButtonFactory({
  iconButtons = [],
  mainButton,
  counter,
  after,
  ariaLabel = "Widget actions",
  grouped = true,
  dataLeftWidgetButtonTray = false,
  className = "",
}: {
  iconButtons?: ReactNode[];
  mainButton?: ReactNode;
  counter?: ReactNode;
  after?: ReactNode;
  ariaLabel?: string;
  grouped?: boolean;
  dataLeftWidgetButtonTray?: boolean;
  className?: string;
}) {
  const children = <>
    {iconButtons}
    {mainButton}
    {counter}
    {after}
  </>;
  if (grouped) return <ButtonGroup aria-label={ariaLabel} data-widget-button-factory
    data-left-widget-button-tray={dataLeftWidgetButtonTray || undefined} className={className}>
    {children}
  </ButtonGroup>;
  return <div data-widget-button-factory data-left-widget-button-tray={dataLeftWidgetButtonTray || undefined}
    className={`inline-flex shrink-0 items-center gap-1 ${className}`}>
    {iconButtons.map((button, index) => <span key={index} data-widget-icon-action className="inline-flex shrink-0">{button}</span>)}
    {mainButton != null && <span data-widget-main-action className="inline-flex shrink-0">{mainButton}</span>}
    {counter != null && <span data-widget-counter className="inline-flex shrink-0">{counter}</span>}
    {after}
  </div>;
}

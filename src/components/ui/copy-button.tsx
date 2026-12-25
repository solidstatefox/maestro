"use client";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

type CopyButtonProps = {
  text: string;
  disabled?: boolean;
  className?: string;
  onCopied?: (text: string) => void;
  onError?: (error: unknown) => void;
  /** Opt into the shared shadcn Button styling instead of caller-owned native styling. */
  buttonVariant?: ComponentProps<typeof Button>["variant"];
  buttonSize?: ComponentProps<typeof Button>["size"];
};

/**
 * Build a copy button from its icon pair. The factory owns clipboard feedback
 * and its reset timer; callers own presentation. When buttonVariant is set,
 * presentation is delegated to the shared Button component.
 */
export function createCopyButton(
  copyIcon: ReactNode,
  successIcon: ReactNode,
  labels?: readonly [copyLabel: string, successLabel: string],
  resetAfterMs = 1800,
) {
  return function CopyButton({
    text,
    disabled = false,
    className = "",
    onCopied,
    onError,
    buttonVariant,
    buttonSize = "default",
  }: CopyButtonProps) {
    const [copied, setCopied] = useState(false);
    const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (resetTimer.current) clearTimeout(resetTimer.current); }, []);
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        onCopied?.(text);
        if (resetTimer.current) clearTimeout(resetTimer.current);
        resetTimer.current = setTimeout(() => { resetTimer.current = null; setCopied(false); }, resetAfterMs);
      } catch (error) {
        if (resetTimer.current) clearTimeout(resetTimer.current);
        resetTimer.current = null;
        setCopied(false);
        onError?.(error);
      }
    };
    const accessibleLabel = labels?.[copied ? 1 : 0] ?? (copied ? "Copied" : "Copy");
    const content = <>
      {copied ? successIcon : copyIcon}
      {labels && <span>{labels[copied ? 1 : 0]}</span>}
    </>;
    const onClick = () => void copy();
    return buttonVariant
      ? <Button type="button" variant={buttonVariant} size={buttonSize} disabled={disabled}
          onClick={onClick} className={className} aria-label={accessibleLabel} aria-live="polite">{content}</Button>
      : <button type="button" disabled={disabled} onClick={onClick} className={className}
          aria-label={accessibleLabel} aria-live="polite">{content}</button>;
  };
}

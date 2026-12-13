"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

type CopyButtonProps = {
  text: string;
  disabled?: boolean;
  className?: string;
  onCopied?: (text: string) => void;
  onError?: (error: unknown) => void;
};

/**
 * Build an unstyled copy button from its icon pair. The factory owns only
 * clipboard feedback and its reset timer; the caller owns all presentation.
 * Pass the optional label pair for accessible copy/success names.
 */
export function createCopyButton(
  copyIcon: ReactNode,
  successIcon: ReactNode,
  labels?: readonly [copyLabel: string, successLabel: string],
  resetAfterMs = 1800,
) {
  return function CopyButton({ text, disabled = false, className = "", onCopied, onError }: CopyButtonProps) {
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
    return <button type="button" disabled={disabled} onClick={() => void copy()} className={className}
      aria-label={accessibleLabel} aria-live="polite">
      {copied ? successIcon : copyIcon}
      {labels && <span>{labels[copied ? 1 : 0]}</span>}
    </button>;
  };
}

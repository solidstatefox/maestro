"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
export function CopyButton({ text, variant = "icon", className = "", label = "Copy" }: {
  text: string; variant?: "icon" | "label"; className?: string; label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (resetTimer.current) clearTimeout(resetTimer.current); }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => { resetTimer.current = null; setCopied(false); }, 1800);
    } catch { setCopied(false); }
  };
  return <button type="button" onClick={() => void copy()}
    className={className || (variant === "icon"
      ? "inline-flex size-7 items-center justify-center rounded border border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      : "inline-flex h-7 items-center gap-1 rounded border border-input bg-background px-2 text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
    aria-label={copied ? "Copied" : label} title={copied ? "Copied" : label} aria-live="polite">
    {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
    {variant === "label" && <span>{copied ? "Copied" : label}</span>}
  </button>;
}

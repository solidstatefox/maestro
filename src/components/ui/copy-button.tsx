"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";

type CopyButtonSize = "xs" | "sm" | "icon-sm";
export function CopyButton({ text, variant = "icon", size, className, label = "Copy", disabled = false, onCopied, onError }: {
  text: string; variant?: "icon" | "label"; size?: CopyButtonSize; className?: string; label?: string; disabled?: boolean; onCopied?: (text: string) => void; onError?: (error: unknown) => void;
}) {
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (resetTimer.current) clearTimeout(resetTimer.current); }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onCopied?.(text);
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => { resetTimer.current = null; setCopied(false); }, 1800);
    } catch (error) {
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = null;
      setCopied(false);
      onError?.(error);
    }
  };
  return <button type="button" data-slot="button" data-variant="outline"
    data-size={size ?? (variant === "icon" ? "icon-sm" : "sm")}
    disabled={disabled}
    onClick={() => void copy()}
    className={cn(buttonVariants({ variant: "outline", size: size ?? (variant === "icon" ? "icon-sm" : "sm") }), className)}
    aria-label={copied ? "Copied" : label} title={copied ? "Copied" : label} aria-live="polite">
    {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    {variant === "label" && <span>{copied ? "Copied" : label}</span>}
  </button>;
}

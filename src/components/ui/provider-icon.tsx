"use client";

import { DynamicIcon, iconNames, type IconName } from "lucide-react/dynamic";
import type { ComponentProps } from "react";
import { ICON_STROKE_WIDTH } from "@/constants";

// Use Lucide's actual catalog, never a per-provider allowlist. RDF names are
// data: validate before asking the library to load an icon module.
const availableIcons = new Set<string>(iconNames);
export function isProviderIconName(value: unknown): value is IconName {
  return typeof value === "string" && availableIcons.has(value);
}
export function resolveProviderIconName(name: string | undefined, secondaryName: string | undefined, fallbackName: IconName): IconName {
  for (const value of [name, secondaryName]) {
    const candidate = value?.trim();
    if (isProviderIconName(candidate)) return candidate;
  }
  return fallbackName;
}

type ProviderIconProps = Omit<ComponentProps<typeof DynamicIcon>, "name" | "strokeWidth"> & {
  name?: string;
  secondaryName?: string;
  fallbackName: IconName;
};
/** The caller owns visual size and accessibility; RDF owns identity. */
export function ProviderIcon({name, secondaryName, fallbackName, ...props}: ProviderIconProps) {
  return <DynamicIcon {...props} strokeWidth={ICON_STROKE_WIDTH} name={resolveProviderIconName(name, secondaryName, fallbackName)} />;
}

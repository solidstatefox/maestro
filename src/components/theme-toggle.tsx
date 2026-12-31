"use client";

import { useEffect, useState } from "react";
import { ChevronDown, SwatchBook } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MaestroSelect } from "@/components/ui/maestro-select";
import {
  MAESTRO_VISUAL_THEMES, MAESTRO_VISUAL_THEME_LABELS, isMaestroColorMode,
  useMaestroVisualTheme, useMaestroColorMode, type MaestroVisualTheme,
} from "@/components/theme-provider";

type ThemePreviewPalette = {
  background: string; foreground: string; card: string; primary: string;
  primaryForeground: string; secondary: string; muted: string; accent: string;
  border: string; charts: readonly string[];
};
const palette = (
  background: string, foreground: string, card: string, primary: string,
  primaryForeground: string, secondary: string, muted: string, accent: string,
  border: string, charts: readonly string[],
): ThemePreviewPalette => ({
  background, foreground, card, primary, primaryForeground, secondary, muted, accent, border, charts,
});
const THEME_PREVIEW_PALETTES: Record<MaestroVisualTheme, Record<"light" | "dark", ThemePreviewPalette>> = {
  default: {
    light: palette("oklch(1 0 0)", "oklch(0.145 0 0)", "oklch(1 0 0)", "oklch(0.205 0 0)", "oklch(0.985 0 0)", "oklch(0.97 0 0)", "oklch(0.97 0 0)", "oklch(0.97 0 0)", "oklch(0.922 0 0)", ["oklch(0.87 0 0)", "oklch(0.556 0 0)", "oklch(0.439 0 0)", "oklch(0.371 0 0)", "oklch(0.269 0 0)"]),
    dark: palette("oklch(0.145 0 0)", "oklch(0.985 0 0)", "oklch(0.205 0 0)", "oklch(0.922 0 0)", "oklch(0.205 0 0)", "oklch(0.269 0 0)", "oklch(0.269 0 0)", "oklch(0.269 0 0)", "oklch(1 0 0 / 10%)", ["oklch(0.87 0 0)", "oklch(0.556 0 0)", "oklch(0.439 0 0)", "oklch(0.371 0 0)", "oklch(0.269 0 0)"]),
  },
  nexus: {
    light: palette("#F4F7FC", "#15243B", "#FFFFFF", "#2563EB", "#FFFFFF", "#E8EFF8", "#E8EFF8", "#DCE8F7", "#C9D6E7", ["#2563EB", "#0891B2", "#7C3AED", "#0D9488", "#D97706"]),
    dark: palette("#080F20", "#E5ECF7", "#172641", "#5B9BFF", "#071326", "#101B32", "#101B32", "#233653", "#263954", ["#5B9BFF", "#67D5E8", "#A78BFA", "#5EE0B5", "#FBBF72"]),
  },
  tally: {
    light: palette("#F5F6F8", "#182536", "#FFFFFF", "#234A70", "#FFFFFF", "#E8EDF2", "#E8EDF2", "#DCE7F0", "#CBD5DF", ["#234A70", "#3F789B", "#7C8D68", "#B58B4C", "#8C6B83"]),
    dark: palette("#111923", "#E8EEF4", "#1B2938", "#83B5E2", "#102033", "#253648", "#253648", "#30475E", "#3A4C5E", ["#83B5E2", "#65B7B0", "#C5A66D", "#B28BAA", "#A6B77C"]),
  },
  moxie: {
    light: palette("#FFF9F0", "#30243A", "#FFFFFF", "#6B4BC3", "#FFFFFF", "#F3EAFB", "#F3EAFB", "#FFE7C7", "#E6D8E9", ["#7453CF", "#E47B58", "#2C9A91", "#D4A52F", "#D56C9A"]),
    dark: palette("#201B2B", "#F5EDF9", "#2D253B", "#B49AFF", "#241A3A", "#3A304B", "#3A304B", "#59415B", "#51445F", ["#B49AFF", "#FF9A75", "#67D2C4", "#F2CA69", "#F08AB7"]),
  },
  muse: {
    light: palette("#FBF8F4", "#2C2833", "#FFFFFF", "#A23E67", "#FFFFFF", "#F1E8E8", "#F1E8E8", "#F7E0D2", "#DED1D4", ["#A23E67", "#D47A4C", "#547F77", "#7561A8", "#C5A34D"]),
    dark: palette("#1D1B22", "#F1EAF0", "#29252F", "#E58CAE", "#321B2A", "#39313E", "#39313E", "#51404D", "#514753", ["#E58CAE", "#F0A16F", "#83C2B1", "#B5A0E8", "#E3C878"]),
  },
  quanta: {
    light: palette("#F4F9FC", "#142C3B", "#FFFFFF", "#087E9B", "#FFFFFF", "#E3F0F5", "#E3F0F5", "#D3EAF2", "#C8DCE5", ["#087E9B", "#536FC2", "#219B82", "#B47C35", "#8B65B8"]),
    dark: palette("#0E1C29", "#E3F1F7", "#172B3B", "#57C6DF", "#08202A", "#20394B", "#20394B", "#285064", "#345365", ["#57C6DF", "#9C9BFF", "#61D2A8", "#E6B96B", "#C39AE8"]),
  },
  wander: {
    light: palette("#FAF8F1", "#30352E", "#FFFFFF", "#557B57", "#FFFFFF", "#EDEFE4", "#EDEFE4", "#E5EBD8", "#D9DDCF", ["#557B57", "#C18B53", "#5B91A0", "#A47791", "#A4A85D"]),
    dark: palette("#1A211B", "#E9EFE3", "#252F25", "#A4C68C", "#1D2A1C", "#344234", "#344234", "#455A43", "#4B5B47", ["#A4C68C", "#E0B47A", "#7DB8C1", "#C49BB6", "#D0CE7D"]),
  },
  snoopy: {
    light: palette("#FFFCF0", "#100F0F", "#FFFCF0", "#205EA6", "#FFFFFF", "#E6E4D9", "#F2F0E5", "#DAD8CE", "#CECDC3", ["#205EA6", "#24837B", "#66800B", "#AD8301", "#5E409D"]),
    dark: palette("#100F0F", "#CECDC3", "#1C1B1A", "#4385BE", "#101A24", "#282726", "#282726", "#343331", "#403E3C", ["#4385BE", "#3AA99F", "#879A39", "#D0A215", "#8B7EC8"]),
  },
  lassie: {
    light: palette("#FFFCF0", "#100F0F", "#FFFCF0", "#AF3029", "#FFFFFF", "#E6E4D9", "#F2F0E5", "#DAD8CE", "#CECDC3", ["#AF3029", "#BC5215", "#AD8301", "#66800B", "#A02F6F"]),
    dark: palette("#100F0F", "#CECDC3", "#1C1B1A", "#D14D41", "#261312", "#282726", "#282726", "#343331", "#403E3C", ["#D14D41", "#DA702C", "#D0A215", "#879A39", "#CE5D97"]),
  },
  toto: {
    light: palette("#FFFCF0", "#100F0F", "#FFFCF0", "#BC5215", "#FFFFFF", "#E6E4D9", "#F2F0E5", "#DAD8CE", "#CECDC3", ["#BC5215", "#AD8301", "#66800B", "#24837B", "#5E409D"]),
    dark: palette("#100F0F", "#CECDC3", "#1C1B1A", "#DA702C", "#27180E", "#282726", "#282726", "#343331", "#403E3C", ["#DA702C", "#D0A215", "#879A39", "#3AA99F", "#8B7EC8"]),
  },
};

function ThemePreview({ palette: colors }: { palette: ThemePreviewPalette }) {
  const heights = [35, 65, 45, 82, 56];
  return (
    <span aria-hidden="true" className="flex h-20 w-28 shrink-0 overflow-hidden rounded border"
      style={{ backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }}>
      <span className="flex w-5 shrink-0 flex-col gap-1 p-1"
        style={{ backgroundColor: colors.secondary, borderRight: `1px solid ${colors.border}` }}>
        <span className="h-2 rounded-sm" style={{ backgroundColor: colors.primary }} />
        <span className="h-1.5 rounded-sm" style={{ backgroundColor: colors.accent }} />
        <span className="h-1.5 rounded-sm" style={{ backgroundColor: colors.muted }} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1 p-1.5">
        <span className="flex items-center justify-between gap-1">
          <span className="h-1.5 w-8 rounded-full" style={{ backgroundColor: colors.foreground, opacity: 0.72 }} />
          <span className="h-3 w-6 rounded-sm" style={{ backgroundColor: colors.primary, color: colors.primaryForeground }}>
            <span className="mx-auto mt-1 block h-0.5 w-3 rounded-full" style={{ backgroundColor: colors.primaryForeground }} />
          </span>
        </span>
        <span className="flex min-h-0 flex-1 gap-1">
          <span className="flex min-w-0 flex-1 items-end gap-0.5 rounded-sm border p-1"
            style={{ backgroundColor: colors.card, borderColor: colors.border }}>
            {colors.charts.map((color, index) => (
              <span key={index} className="min-w-0 flex-1 rounded-t-sm"
                style={{ height: `${heights[index]}%`, backgroundColor: color }} />
            ))}
          </span>
          <span className="flex w-5 shrink-0 flex-col gap-1 rounded-sm border p-1"
            style={{ backgroundColor: colors.card, borderColor: colors.border }}>
            <span className="h-2 rounded-sm" style={{ backgroundColor: colors.accent }} />
            <span className="h-1.5 rounded-sm" style={{ backgroundColor: colors.muted }} />
          </span>
        </span>
        <span className="flex gap-1">
          <span className="h-1 flex-1 rounded" style={{ backgroundColor: colors.muted }} />
          <span className="h-1 w-4 rounded" style={{ backgroundColor: colors.accent }} />
        </span>
      </span>
    </span>
  );
}

export function ThemeToggle() {
  const { colorMode, setColorMode } = useMaestroColorMode();
  const { visualTheme, setVisualTheme } = useMaestroVisualTheme();
  const [mounted, setMounted] = useState(false);
  const [systemDark, setSystemDark] = useState(false);
  useEffect(() => {
    setMounted(true);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncPreviewMode = () => setSystemDark(media.matches);
    syncPreviewMode();
    if (colorMode !== "system") return;
    media.addEventListener("change", syncPreviewMode);
    return () => media.removeEventListener("change", syncPreviewMode);
  }, [colorMode]);
  const previewDark = mounted && (colorMode === "dark" || (colorMode === "system" && systemDark));

  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <div className="flex items-center gap-2 rounded-md border px-2.5 py-1.5">
        <label htmlFor="maestro-visual-theme" className="whitespace-nowrap text-xs text-muted-foreground">Theme</label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button id="maestro-visual-theme" type="button" aria-label="Visual theme"
              className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <SwatchBook className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <span>{MAESTRO_VISUAL_THEME_LABELS[visualTheme]}</span>
              <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-2rem))]">
            <div className="px-2 py-1 text-xs font-semibold text-muted-foreground">Choose a visual theme</div>
            {MAESTRO_VISUAL_THEMES.map(theme => {
              const selected = theme === visualTheme;
              return (
                <DropdownMenuItem key={theme} onSelect={() => setVisualTheme(theme)} className="flex items-center gap-3 py-2.5">
                  <ThemePreview palette={THEME_PREVIEW_PALETTES[theme][previewDark ? "dark" : "light"]} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 font-medium">
                      {MAESTRO_VISUAL_THEME_LABELS[theme]}
                      {selected && <SwatchBook className="size-4 shrink-0 text-primary" aria-label="Selected theme" />}
                    </span>
                    <span className="block text-xs text-muted-foreground">Workspace palette preview</span>
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex items-center gap-2 rounded-md border px-2.5 py-1.5">
        <label htmlFor="maestro-color-mode" className="whitespace-nowrap text-xs text-muted-foreground">Mode</label>
        <MaestroSelect id="maestro-color-mode" aria-label="Color mode"
          value={mounted ? colorMode : "system"}
          onChange={event => { const next=event.currentTarget.value; if(isMaestroColorMode(next)) setColorMode(next); }}
          className="rounded-sm bg-background text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="system">System</option>
        </MaestroSelect>
      </div>
    </div>
  );
}

"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export const MAESTRO_VISUAL_THEMES = ["default","nexus","tally","moxie","muse","quanta","wander"] as const;
export type MaestroVisualTheme = (typeof MAESTRO_VISUAL_THEMES)[number];
export const MAESTRO_VISUAL_THEME_LABELS: Record<MaestroVisualTheme,string> = {default:"Default",nexus:"NEXUS",tally:"Tally",moxie:"Moxie",muse:"Muse",quanta:"Quanta",wander:"Wander"};
export function isMaestroVisualTheme(value:string|null|undefined):value is MaestroVisualTheme { return !!value && (MAESTRO_VISUAL_THEMES as readonly string[]).includes(value); }
const MAESTRO_VISUAL_THEME_STORAGE_KEY = "maestro:visual-theme:v1";

type MaestroVisualThemeContextValue = {
  visualTheme: MaestroVisualTheme;
  setVisualTheme: (theme: MaestroVisualTheme) => void;
};
const MaestroVisualThemeContext = createContext<MaestroVisualThemeContextValue | null>(null);

export function useMaestroVisualTheme() {
  const context = useContext(MaestroVisualThemeContext);
  if (!context) throw new Error("useMaestroVisualTheme must be used within ThemeProvider");
  return context;
}

export function ThemeProvider({ children, ...props }: ComponentProps<typeof NextThemesProvider>) {
  const [visualTheme, setVisualThemeState] = useState<MaestroVisualTheme>("default");

  useEffect(() => {
    let stored: string | null = null;
    try { stored = window.localStorage.getItem(MAESTRO_VISUAL_THEME_STORAGE_KEY); } catch { /* session-only fallback */ }
    const initial: MaestroVisualTheme = isMaestroVisualTheme(stored) ? stored : "default";
    document.documentElement.dataset.maestroTheme = initial;
    setVisualThemeState(initial);
  }, []);

  const setVisualTheme = useCallback((next: MaestroVisualTheme) => {
    setVisualThemeState(next);
    document.documentElement.dataset.maestroTheme = next;
    try { window.localStorage.setItem(MAESTRO_VISUAL_THEME_STORAGE_KEY, next); } catch { /* active session still updates */ }
  }, []);
  const contextValue = useMemo(() => ({ visualTheme, setVisualTheme }), [visualTheme, setVisualTheme]);

  return <NextThemesProvider {...props}>
    <MaestroVisualThemeContext.Provider value={contextValue}>{children}</MaestroVisualThemeContext.Provider>
  </NextThemesProvider>;
}

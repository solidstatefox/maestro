"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type MaestroVisualTheme = "default" | "nexus";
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
    const initial: MaestroVisualTheme = stored === "nexus" ? "nexus" : "default";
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

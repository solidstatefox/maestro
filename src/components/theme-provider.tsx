"use client";

import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes";
import type { ComponentProps } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { initializeMaestroStorage, maestroStorageGet } from "@/lib/maestro-storage";

export const MAESTRO_VISUAL_THEMES = ["default","nexus","tally","moxie","muse","quanta","wander"] as const;
export type MaestroVisualTheme = (typeof MAESTRO_VISUAL_THEMES)[number];
export const MAESTRO_VISUAL_THEME_LABELS: Record<MaestroVisualTheme,string> = {default:"Default",nexus:"NEXUS",tally:"Tally",moxie:"Moxie",muse:"Muse",quanta:"Quanta",wander:"Wander"};
export function isMaestroVisualTheme(value:string|null|undefined):value is MaestroVisualTheme { return !!value && (MAESTRO_VISUAL_THEMES as readonly string[]).includes(value); }
const MAESTRO_VISUAL_THEME_STORAGE_KEY = "maestro:visual-theme:v1";
const COLOR_MODE_STORAGE_KEY = "theme";

let markThemeSettingsRestored!: () => void;
export const maestroThemeSettingsRestored = new Promise<void>(resolve => { markThemeSettingsRestored = resolve; });
let themeSettingsRestoreStarted = false;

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

/** Restore both Maestro's visual theme and next-themes color mode from the
 * hydrated browser store. The readiness promise gates browser-layout
 * preferences so no layout preference can become visible ahead of the theme.
 */
function ThemeSettingsRestorer({ setVisualThemeState }: { setVisualThemeState: (theme: MaestroVisualTheme) => void }) {
  const { theme: colorMode, setTheme } = useTheme();
  useEffect(() => {
    if (themeSettingsRestoreStarted) return;
    themeSettingsRestoreStarted = true;
    void initializeMaestroStorage().then(() => {
      const storedVisual = maestroStorageGet(MAESTRO_VISUAL_THEME_STORAGE_KEY);
      const visualTheme = isMaestroVisualTheme(storedVisual) ? storedVisual : "default";
      const storedColorMode = maestroStorageGet(COLOR_MODE_STORAGE_KEY);
      const root = document.documentElement;
      if (root.dataset.maestroTheme !== visualTheme) root.dataset.maestroTheme = visualTheme;
      setVisualThemeState(visualTheme);
      if ((storedColorMode === "light" || storedColorMode === "dark" || storedColorMode === "system") &&
          colorMode !== undefined && colorMode !== storedColorMode) {
        setTheme(storedColorMode);
      }
    }).catch(() => {
      // Keep the already-bootstrapped theme and allow startup to continue if
      // browser storage is unavailable.
    }).finally(() => {
      markThemeSettingsRestored();
    });
  }, [colorMode, setTheme, setVisualThemeState]);
  return null;
}

export function ThemeProvider({ children, ...props }: ComponentProps<typeof NextThemesProvider>) {
  const [visualTheme, setVisualThemeState] = useState<MaestroVisualTheme>("default");

  const setVisualTheme = useCallback((next: MaestroVisualTheme) => {
    setVisualThemeState(next);
    document.documentElement.dataset.maestroTheme = next;
    try { window.localStorage.setItem(MAESTRO_VISUAL_THEME_STORAGE_KEY, next); } catch { /* active session still updates */ }
  }, []);
  const contextValue = useMemo(() => ({ visualTheme, setVisualTheme }), [visualTheme, setVisualTheme]);

  return <NextThemesProvider {...props}>
    <MaestroVisualThemeContext.Provider value={contextValue}>
      <ThemeSettingsRestorer setVisualThemeState={setVisualThemeState} />
      {children}
    </MaestroVisualThemeContext.Provider>
  </NextThemesProvider>;
}

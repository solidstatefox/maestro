"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { initializeMaestroStorage, maestroStorageGet, maestroStorageSet } from "@/lib/maestro-storage";

export const MAESTRO_VISUAL_THEMES = ["default","nexus","tally","moxie","muse","quanta","wander","snoopy","lassie","toto"] as const;
export type MaestroVisualTheme = (typeof MAESTRO_VISUAL_THEMES)[number];
export const MAESTRO_VISUAL_THEME_LABELS: Record<MaestroVisualTheme,string> = {default:"Default",nexus:"NEXUS",tally:"Tally",moxie:"Moxie",muse:"Muse",quanta:"Quanta",wander:"Wander",snoopy:"Snoopy",lassie:"Lassie",toto:"Toto"};
export function isMaestroVisualTheme(value:string|null|undefined):value is MaestroVisualTheme { return !!value && (MAESTRO_VISUAL_THEMES as readonly string[]).includes(value); }

export type MaestroColorMode = "light" | "dark" | "system";
export function isMaestroColorMode(value:string|null|undefined):value is MaestroColorMode {
  return value === "light" || value === "dark" || value === "system";
}
const MAESTRO_VISUAL_THEME_STORAGE_KEY = "maestro:visual-theme:v1";
const COLOR_MODE_STORAGE_KEY = "theme";

let markThemeSettingsRestored!: () => void;
export const maestroThemeSettingsRestored = new Promise<void>(resolve => { markThemeSettingsRestored = resolve; });
let themeSettingsRestoreStarted = false;

type MaestroThemeContextValue = {
  visualTheme: MaestroVisualTheme;
  setVisualTheme: (theme: MaestroVisualTheme) => void;
  colorMode: MaestroColorMode;
  resolvedColorMode: "light" | "dark";
  setColorMode: (mode: MaestroColorMode) => void;
};
const MaestroThemeContext = createContext<MaestroThemeContextValue | null>(null);

export function useMaestroVisualTheme() {
  const context = useContext(MaestroThemeContext);
  if (!context) throw new Error("useMaestroVisualTheme must be used within ThemeProvider");
  return { visualTheme: context.visualTheme, setVisualTheme: context.setVisualTheme };
}
export function useMaestroColorMode() {
  const context = useContext(MaestroThemeContext);
  if (!context) throw new Error("useMaestroColorMode must be used within ThemeProvider");
  return { colorMode: context.colorMode, resolvedColorMode: context.resolvedColorMode, setColorMode: context.setColorMode };
}

function resolveColorMode(mode: MaestroColorMode): "light" | "dark" {
  return mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
}
function applyColorMode(mode: MaestroColorMode): void {
  const dark = resolveColorMode(mode) === "dark";
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
}

/** IndexedDB is hydrated once. The pre-React bootstrap has already applied
 * these same values to the document; this component restores React state only.
 */
function ThemeSettingsRestorer({
  setVisualThemeState, setColorModeState, setResolvedColorMode, setReady,
}: {
  setVisualThemeState: (theme: MaestroVisualTheme) => void;
  setColorModeState: (mode: MaestroColorMode) => void;
  setResolvedColorMode: (mode: "light" | "dark") => void;
  setReady: (ready: boolean) => void;
}) {
  useEffect(() => {
    if (themeSettingsRestoreStarted) return;
    themeSettingsRestoreStarted = true;
    const restoreFromIndexedDb = () => {
      void initializeMaestroStorage().then(() => {
        const storedVisual = maestroStorageGet(MAESTRO_VISUAL_THEME_STORAGE_KEY);
        const storedMode = maestroStorageGet(COLOR_MODE_STORAGE_KEY);
        const mode = isMaestroColorMode(storedMode) ? storedMode : "dark";
        setVisualThemeState(isMaestroVisualTheme(storedVisual) ? storedVisual : "moxie");
        setColorModeState(mode);
        setResolvedColorMode(resolveColorMode(mode));
        setReady(true);
      }).catch(() => {
        setVisualThemeState("moxie");
        setColorModeState("dark");
        setResolvedColorMode("dark");
        setReady(true);
      }).finally(() => {
        markThemeSettingsRestored();
      });
    };
    const root = document.documentElement;
    if (root.dataset.maestroThemeReady === "true") {
      restoreFromIndexedDb();
    } else {
      window.addEventListener("maestro-theme-bootstrap-ready", restoreFromIndexedDb, { once: true });
    }
  }, [setColorModeState, setResolvedColorMode, setReady, setVisualThemeState]);
  return null;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [visualTheme, setVisualThemeState] = useState<MaestroVisualTheme>("moxie");
  const [colorMode, setColorModeState] = useState<MaestroColorMode>("dark");
  const [resolvedColorMode, setResolvedColorMode] = useState<"light" | "dark">("dark");
  const [ready, setReady] = useState(false);

  const setVisualTheme = useCallback((next: MaestroVisualTheme) => {
    setVisualThemeState(next);
    document.documentElement.dataset.maestroTheme = next;
    maestroStorageSet(MAESTRO_VISUAL_THEME_STORAGE_KEY, next);
  }, []);
  const setColorMode = useCallback((next: MaestroColorMode) => {
    if (!isMaestroColorMode(next)) return;
    setColorModeState(next);
    setResolvedColorMode(resolveColorMode(next));
    applyColorMode(next);
    maestroStorageSet(COLOR_MODE_STORAGE_KEY, next);
  }, []);

  // Do not let React apply a provisional default before IndexedDB has restored
  // the mode already applied by the pre-React document bootstrap.
  useEffect(() => {
    if (!ready) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      applyColorMode(colorMode);
      setResolvedColorMode(resolveColorMode(colorMode));
    };
    apply();
    if (colorMode !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [colorMode, ready]);

  const contextValue = useMemo(() => ({ visualTheme, setVisualTheme, colorMode, resolvedColorMode, setColorMode }),
    [visualTheme, setVisualTheme, colorMode, resolvedColorMode, setColorMode]);

  return (
    <MaestroThemeContext.Provider value={contextValue}>
      <ThemeSettingsRestorer setVisualThemeState={setVisualThemeState}
        setColorModeState={setColorModeState} setResolvedColorMode={setResolvedColorMode} setReady={setReady} />
      {children}
    </MaestroThemeContext.Provider>
  );
}

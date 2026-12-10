"use client";

import { MaestroSelect } from "@/components/ui/maestro-select";
import { MAESTRO_VISUAL_THEMES, MAESTRO_VISUAL_THEME_LABELS, isMaestroVisualTheme, isMaestroColorMode, useMaestroVisualTheme, useMaestroColorMode } from "@/components/theme-provider";
import { useEffect, useState } from "react";

export function ThemeToggle() {
  const { colorMode, setColorMode } = useMaestroColorMode();
  const { visualTheme, setVisualTheme } = useMaestroVisualTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <div className="flex items-center gap-2 rounded-md border px-2.5 py-1.5">
        <label htmlFor="maestro-visual-theme" className="whitespace-nowrap text-xs text-muted-foreground">Theme</label>
        <MaestroSelect id="maestro-visual-theme" aria-label="Visual theme"
          value={mounted ? visualTheme : "default"}
          onChange={event => { const next=event.currentTarget.value; if(isMaestroVisualTheme(next)) setVisualTheme(next); }}
          className="rounded-sm bg-background text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {MAESTRO_VISUAL_THEMES.map(theme=><option key={theme} value={theme}>{MAESTRO_VISUAL_THEME_LABELS[theme]}</option>)}
        </MaestroSelect>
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

import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import { ICON_STROKE_WIDTH } from "@/constants";
import Script from "next/script";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import "@glideapps/glide-data-grid/dist/index.css";
import { DisableNativeTooltips } from "@/components/ui/disable-native-tooltips";
import { ThemeProvider } from "@/components/theme-provider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "maestro",
  description: "Virtuoso Faceted Browser",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      style={{ "--maestro-icon-stroke-width": ICON_STROKE_WIDTH } as CSSProperties}
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full overflow-hidden antialiased`}
    >
      <head><style>{`html:not([data-maestro-theme-ready="true"]) body { visibility: hidden; }`}</style></head>
      <body className="h-full min-h-0 flex flex-col overflow-hidden font-sans">
        <Script src="/vendor/saxon-js/SaxonJS2.js" strategy="beforeInteractive" />
        <Script id="maestro-theme-bootstrap" strategy="beforeInteractive">
          {`const root = document.documentElement;
          const validThemes = ["default","nexus","tally","moxie","muse","quanta","wander","snoopy","lassie","toto"];
          const validModes = ["light","dark","system"];
          const apply = (storedTheme, storedMode) => {
            const visualTheme = validThemes.includes(storedTheme) ? storedTheme : "moxie";
            const mode = validModes.includes(storedMode) ? storedMode : "dark";
            const dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
            root.dataset.maestroTheme = visualTheme;
            root.classList.toggle("dark", dark);
            root.style.colorScheme = dark ? "dark" : "light";
            root.dataset.maestroThemeReady = "true";
            window.dispatchEvent(new Event("maestro-theme-bootstrap-ready"));
          };
          const fallback = () => apply(null, null);
          try {
            const request = window.indexedDB.open("maestro-storage", 1);
            request.onupgradeneeded = () => {
              const db = request.result;
              if (!db.objectStoreNames.contains("key-value")) db.createObjectStore("key-value");
            };
            request.onsuccess = () => {
              const db = request.result;
              try {
                const read = db.transaction("key-value", "readonly");
                const store = read.objectStore("key-value");
                const visual = store.get("maestro:visual-theme:v1");
                const mode = store.get("theme");
                const migrated = store.get("maestro:theme-localstorage-migrated:v1");
                read.oncomplete = () => {
                  let visualValue = validThemes.includes(visual.result) ? visual.result : null;
                  let modeValue = validModes.includes(mode.result) ? mode.result : null;
                  if (migrated.result === "1") {
                    apply(visualValue, modeValue);
                    db.close();
                    return;
                  }
                  // One-time migration only: after the preferences are copied
                  // into IndexedDB, the legacy localStorage keys are removed.
                  let legacyVisual = null;
                  let legacyMode = null;
                  try {
                    legacyVisual = window.localStorage.getItem("maestro:visual-theme:v1");
                    legacyMode = window.localStorage.getItem("theme");
                  } catch { /* IndexedDB remains the sole preference authority. */ }
                  if (!visualValue && validThemes.includes(legacyVisual)) visualValue = legacyVisual;
                  if (!modeValue && validModes.includes(legacyMode)) modeValue = legacyMode;
                  try {
                    const write = db.transaction("key-value", "readwrite");
                    const target = write.objectStore("key-value");
                    if (visualValue) target.put(visualValue, "maestro:visual-theme:v1");
                    if (modeValue) target.put(modeValue, "theme");
                    target.put("1", "maestro:theme-localstorage-migrated:v1");
                    write.oncomplete = () => {
                      try {
                        window.localStorage.removeItem("maestro:visual-theme:v1");
                        window.localStorage.removeItem("theme");
                      } catch { /* Old values are no longer read after this migration marker. */ }
                      apply(visualValue, modeValue);
                      db.close();
                    };
                    write.onerror = () => {
                      fallback();
                      db.close();
                    };
                    write.onabort = () => {
                      fallback();
                      db.close();
                    };
                  } catch {
                    fallback();
                    db.close();
                  }
                };
                read.onerror = () => {
                  fallback();
                  db.close();
                };
                read.onabort = () => {
                  fallback();
                  db.close();
                };
              } catch {
                fallback();
                db.close();
              }
            };
            request.onerror = fallback;
          } catch {
            fallback();
          }`}
        </Script>
        <ThemeProvider>
          <DisableNativeTooltips />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}

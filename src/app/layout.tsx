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
          const validThemes = ["default","nexus","tally","moxie","muse","quanta","wander"];
          const apply = (storedTheme, storedMode) => {
            const visualTheme = validThemes.includes(storedTheme) ? storedTheme : "default";
            const mode = storedMode === "light" || storedMode === "dark" || storedMode === "system" ? storedMode : "system";
            const dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
            root.dataset.maestroTheme = visualTheme;
            root.classList.toggle("dark", dark);
            root.style.colorScheme = dark ? "dark" : "light";
            root.dataset.maestroThemeReady = "true";
          };
          try {
            const request = window.indexedDB.open("maestro-storage", 1);
            request.onupgradeneeded = () => {
              const db = request.result;
              if (!db.objectStoreNames.contains("key-value")) db.createObjectStore("key-value");
            };
            request.onsuccess = () => {
              const db = request.result;
              try {
                const transaction = db.transaction("key-value", "readonly");
                const store = transaction.objectStore("key-value");
                const visual = store.get("maestro:visual-theme:v1");
                const mode = store.get("theme");
                transaction.oncomplete = () => {
                  apply(typeof visual.result === "string" ? visual.result : null,
                    typeof mode.result === "string" ? mode.result : null);
                  db.close();
                };
                transaction.onerror = () => {
                  apply(null, null);
                  db.close();
                };
                transaction.onabort = () => {
                  apply(null, null);
                  db.close();
                };
              } catch {
                apply(null, null);
                db.close();
              }
            };
            request.onerror = () => apply(null, null);
          } catch {
            apply(null, null);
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

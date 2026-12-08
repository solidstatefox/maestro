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
      <body className="h-full min-h-0 flex flex-col overflow-hidden font-sans">
        <Script src="/vendor/saxon-js/SaxonJS2.js" strategy="beforeInteractive" />
        <Script id="maestro-visual-theme-bootstrap" strategy="beforeInteractive">
          {`try {
            const savedTheme = window.localStorage.getItem("maestro:visual-theme:v1");
            document.documentElement.dataset.maestroTheme = ["default","nexus","tally","moxie","muse","quanta","wander"].includes(savedTheme) ? savedTheme : "default";
          } catch {
            document.documentElement.dataset.maestroTheme = "default";
          }`}
        </Script>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <DisableNativeTooltips />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}

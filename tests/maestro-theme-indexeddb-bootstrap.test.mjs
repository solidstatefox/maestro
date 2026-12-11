import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(path, "utf8");

test("theme bootstrap reads IndexedDB before revealing the workspace and migrates legacy keys once", () => {
  const layout = read("src/app/layout.tsx");
  assert.match(layout, /indexedDB\.open\("maestro-storage", 1\)/);
  assert.match(layout, /maestro:visual-theme:v1/);
  assert.match(layout, /store\.get\("theme"\)/);
  assert.match(layout, /data-maestro-theme-ready/);
  assert.match(layout, /visibility: hidden/);
  assert.match(layout, /maestro:theme-localstorage-migrated:v1/);
  assert.match(layout, /localStorage\.removeItem\("maestro:visual-theme:v1"\)/);
  assert.match(layout, /localStorage\.removeItem\("theme"\)/);
});

test("theme and color-mode controls persist only through Maestro IndexedDB storage", () => {
  const provider = read("src/components/theme-provider.tsx");
  const toggle = read("src/components/theme-toggle.tsx");
  assert.doesNotMatch(provider, /next-themes|localStorage/);
  assert.doesNotMatch(toggle, /next-themes|localStorage/);
  assert.match(provider, /maestroStorageSet\(MAESTRO_VISUAL_THEME_STORAGE_KEY, next\)/);
  assert.match(provider, /maestroStorageSet\(COLOR_MODE_STORAGE_KEY, next\)/);
  assert.match(toggle, /useMaestroColorMode/);
  assert.match(provider, /if \(!ready\) return/);
});

test("theme restoration restores React state without a second competing persistence authority", () => {
  const provider = read("src/components/theme-provider.tsx");
  assert.match(provider, /initializeMaestroStorage\(\)/);
  assert.match(provider, /maestroStorageGet\(MAESTRO_VISUAL_THEME_STORAGE_KEY\)/);
  assert.match(provider, /maestroStorageGet\(COLOR_MODE_STORAGE_KEY\)/);
  assert.doesNotMatch(provider, /NextThemesProvider|useTheme\(/);
});


test("shared Maestro storage waits for theme bootstrap before opening IndexedDB", () => {
  const storage = read("src/lib/maestro-storage.ts");
  assert.match(storage, /function waitForThemeBootstrap\(\)/);
  assert.match(storage, /maestro-theme-bootstrap-ready/);
  assert.match(storage, /databasePromise = waitForThemeBootstrap\(\)/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Theme selector is a Record-format-style menu with a full workspace palette preview", () => {
  const source = read("src/components/theme-toggle.tsx");
  assert.match(source, /<DropdownMenu>/);
  assert.match(source, /<DropdownMenuContent align="end"/);
  assert.match(source, /<ThemePreview palette=\{THEME_PREVIEW_PALETTES\[theme\]/);
  assert.match(source, /colors\.charts\.map/);
  assert.match(source, /backgroundColor: colors\.secondary/);
  assert.match(source, /backgroundColor: colors\.primary/);
  assert.match(source, /backgroundColor: colors\.accent/);
  assert.match(source, /backgroundColor: colors\.muted/);
  assert.match(source, /maestro-color-mode/);
  assert.match(source, /<option value="system">System<\/option>/);
});

test("every visual theme has light and dark preview palettes", () => {
  const source = read("src/components/theme-toggle.tsx");
  for (const theme of ["default", "nexus", "tally", "moxie", "muse", "quanta", "wander"]) {
    assert.match(source, new RegExp(theme + ":\\s*\\{\\s*light: palette\\([\\s\\S]*?dark: palette\\("));
  }
  for (const color of ["#080F20", "#101B32", "#172641", "#233653", "#263954", "#E5ECF7"]) {
    assert.ok(source.includes('"' + color + '"'), "missing NEXUS palette color " + color);
  }
});

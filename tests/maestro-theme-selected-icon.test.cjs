const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../src/components/theme-toggle.tsx'), 'utf8');

test('selected visual theme uses the swatch-book Lucide icon', () => {
  assert.match(source, /import \{[^}]*SwatchBook[^}]*\} from "lucide-react"/);
  assert.match(source, /selected && <SwatchBook className="size-4 shrink-0 text-primary" aria-label="Selected theme" \/>/);
});

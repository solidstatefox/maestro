import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const providers=fs.readFileSync("src/lib/client-facet-providers.ts","utf8");
const sanitizer=fs.readFileSync("src/lib/maestro-log-sanitize.ts","utf8");
const logging=fs.readFileSync("src/lib/maestro-client-logging.ts","utf8");
const pane=fs.readFileSync("src/canvas/right/pane.tsx","utf8");
test("Date and Numeric discovery has numbered, visibly labeled checkpoints",()=>{
 for(const id of ["01.DISCOVERY_START","02.PROVIDER_QUERY","03.PROVIDER_RESPONSE","04.SHAPE_READ","05.CANDIDATE_VALIDATION","06.APPROVAL_RESULT","07.DISCOVERY_COMPLETE"]) assert.ok(providers.includes(id),id);
 assert.match(providers,/invalidReason/);
 assert.match(sanitizer,/"candidateCount"/);
 assert.match(providers,/logMaestroBrowserCheckpoint\(`MAESTRO-FP-/);
 assert.match(logging,/console\.info\(\`\[\$\{safeEvent\}\]\`/);
});
test("Record buttons restore the December 8 styling and pin remains joined to Format",()=>{
 assert.match(pane,/aria-label="Validate record"[^>]*className="inline-flex min-h-8 items-center gap-1 rounded-md border border-input bg-background px-3 py-1\.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground/);
 assert.match(pane,/const recordActionButtonBaseClass = "inline-flex min-h-8 items-center justify-center gap-1 rounded-md border border-input py-1\.5 text-sm font-medium text-foreground/);
 assert.match(pane,/const recordFormatPinButtonClass = `\$\{recordActionButtonBaseClass\}/);
 assert.match(pane,/<ButtonGroup aria-label="Record format and pin"[\s\S]*?aria-label="Format record"[\s\S]*?aria-label=\{recordFormatPinned \? "Unpin Format" : "Pin Format"\}[\s\S]*?<\/ButtonGroup>/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const text = (path: string) => readFileSync(path, 'utf8');
const calendar = text('graph/shacl-policies/maestro-personal-perspectives.ttl');
const xsl = text('graph/eu-data/record.xsl');
const ttl = text('graph/eu-data/provider.ttl');
const pages = text('src/components/ui/record-value-pages.tsx');
const browse = text('src/canvas/tab/browse/results-view.tsx');
const controller = text('src/canvas/utils/workspace-controller.tsx');
const focus = (from: string, to: string, domain: {min:string,max:string}|null = null) =>
  restoredCalendarDate(from,to,domain,new Date('2026-11-21T00:00:00Z')).toISOString().slice(0,10);

test('Calendar restores From first, To second, then today, and clamps to the complete XSLT domain', () => {
 assert.match(calendar,/const chosen = parseDay\(savedStart\) \|\| parseDay\(savedEnd\) \|\| new Date\(\)/);
 assert.match(calendar,/if \(min && value < min\) value = min/);
 assert.match(calendar,/if \(max && value > max\) value = max/);
 assert.match(calendar,/const monday = date => new Date\(date\.getTime\(\) - \(\(date\.getUTCDay\(\)\+6\)%7\)\*DAY\)/);
 assert.match(calendar,/const focus = restoredFocus\(\)/);
});
test('Calendar uses the restored viewport only after its domain has been established', () => {
 assert.match(calendar,/const domainResult = await execute\('domain'\)/);
 assert.match(calendar,/Every value in this facet population must have a supported valid date\/time lexical form/);
 assert.match(calendar,/const focus = restoredFocus\(\)/);
 assert.match(calendar,/fromInput\.value = localDate\(savedStart\)/);
 assert.match(calendar,/toInput\.value = localDate\(savedEnd\)/);
});
test('Project Participants are real list items; termination pin label stays in bounds', () => {
 assert.match(xsl, /<ul id="eu-project-participants-list"/);
 assert.match(xsl, /<li id="eu-project-participant-\{position\(\)\}"/);
 assert.match(xsl, /terminationPinPosition ge 80/);
 assert.match(xsl, /transform: translateX\(\{if \(\$terminationPinPosition ge 80\) then '-100%'/);
 assert.match(xsl, /id="eu-project-termination-value" datetime="\{\$terminationValue\}"/);
});
test('Results retain per-Result DOI only and Maestro native controls', () => {
 assert.match(xsl, /select="\$allDescribeRows\[normalize-space\(string\(fct:column\[1\]\)\) = normalize-space\(\$resultUri\)\]"/);
 assert.match(xsl, /<xsl:if test="\$doiRow and matches\(\$doi,/);
 assert.match(xsl, /id="eu-project-doi-link-\{\$n\}"/);
 assert.match(pages, /variant="outline" size="icon-sm"/);
 assert.match(pages, /Per page/);
 assert.doesNotMatch(browse, /<thead>/);
 assert.match(browse, /className=\{matchIndex \? "border-t border-border" : ""\}/);
 const embedded = [...ttl.matchAll(/mui:templateContent """([\s\S]*?)"""/g)];
 const unescape = (source: string) => source.replace(/\\\\/g, '\\');
 const recordWidget = ttl.match(/<gttp:\/\/ggg\.maestro\.ecosys\/eu-data\/widget#Record> a mui:RecordViewerWidget\s*;[\s\S]*?mui:templateContent """([\s\S]*?)"""/);
 const perspectiveWidget = ttl.match(/<gttp:\/\/ggg\.maestro\.ecosys\/eu-data\/widget#Perspective> a mui:PerspectiveWidget\s*;[\s\S]*?mui:templateContent """([\s\S]*?)"""/);
 assert.ok(recordWidget && perspectiveWidget, 'Both EURIO widgets must have a stylesheet');
 assert.equal(unescape(recordWidget[1]), xsl);
 assert.equal(embedded.filter(template => unescape(template[1]) === xsl).length, 1);
 assert.match(perspectiveWidget[1], /match="\/results"/);
 assert.doesNotMatch(perspectiveWidget[1], /<xsl:template name="RecordResult">/);
});

test('Record enrichment does not arbitrarily restrict All graphs to the first DESCRIBE graph', () => {
  const segment = controller.slice(controller.indexOf('const activeGraph = selectedRecordAuthor'),
    controller.indexOf('const originalAddr = enrichmentRoot.getAttribute'));
  assert.doesNotMatch(segment, /recordGraphs\[0\]/);
  assert.match(segment, /selectedRecordAuthor \|\| \(selectedRecordGraph/);
  assert.match(segment, /: ""\)/);
  assert.match(pages, /layout === "groups" \|\| isResultList/);
});

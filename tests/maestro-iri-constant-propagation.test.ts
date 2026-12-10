import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compileFctXmlToSparql,compileFctScopeToSparql} from '../src/lib/fct-sparql-translator';
const fixture=readFileSync('tests/fixtures/stock-john-idaho.xml','utf8');
for(const view of ['properties','properties-in','classes','ask'])test(`stock scope binds mandatory IRIs in ${view}`,()=>{
 const xml=fixture.replace('type="properties"',`type="${view}"`);
 const a=compileFctXmlToSparql(xml).query,b=compileFctScopeToSparql(xml).query;
 assert.match(a,/<http:\/\/dbpedia.org\/ontology\/birthPlace> <http:\/\/dbpedia.org\/resource\/Idaho>/);
 assert.match(a,/<http:\/\/dbpedia.org\/resource\/Idaho> <http:\/\/dbpedia.org\/property\/governor> <http:\/\/dbpedia.org\/resource\/Brad_Little>/);
 assert.match(a,/<http:\/\/www.w3.org\/2000\/01\/rdf-schema#label> \?a_text_value/);
 assert.match(a,/FILTER \(\?\w+ = "83571"\^\^<http:\/\/www.w3.org\/2001\/XMLSchema#integer>\)/);
 assert.doesNotMatch(a,/FILTER \(\?\w+ = <http:\/\/dbpedia.org\/resource\/Idaho>\)/);
 assert.match(b,/FILTER \(\?\w+ = <http:\/\/dbpedia.org\/resource\/Idaho>\)/);
});
test('directives disable substitution; literal equality is preserved',()=>{
 const xml=fixture.replace('same-as=""','same-as="yes"');
 assert.match(compileFctXmlToSparql(xml).query,/FILTER \(\?\w+ = <http:\/\/dbpedia.org\/resource\/Idaho>\)/);
});

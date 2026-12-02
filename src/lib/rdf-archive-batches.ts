import {HISTORY_ARCHIVE_CHARS,historyTripleLine,type HistoryTriple} from './history-archive';
import {RDF_EXPORT_BATCH} from './paged-rdf-archive';
type Entry={name:string;content:string};
export function historyBatchEntries(triples:readonly HistoryTriple[]):Entry[]{
  const entries:Entry[]=[];let lines:string[]=[],size=0;
  const flush=()=>{entries.push({name:`history-${String(entries.length+1).padStart(5,'0')}.ttl`,content:lines.join('\n')+'\n'});lines=[];size=0;};
  for(const t of triples){const line=historyTripleLine(t);if(line.length>HISTORY_ARCHIVE_CHARS)throw new Error('One History triple exceeds the archive entry size limit.');if(lines.length>=RDF_EXPORT_BATCH||size+line.length+1>HISTORY_ARCHIVE_CHARS)flush();lines.push(line);size+=line.length+1;}
  if(lines.length||!entries.length)flush();return entries;
}
export function bookmarkBatchEntries(triples:readonly HistoryTriple[]):Entry[]{
  const entries:Entry[]=[];let lines:string[]=[],size=0;
  const flush=()=>{entries.push({name:`bookmarks-${String(entries.length+1).padStart(5,'0')}.json`,content:`{"format":"maestro-bookmarks-rdf-json","version":1,"triples":[${lines.join(',')}]}\n`});lines=[];size=0;};
  for(const t of triples){const line=JSON.stringify(t);const bytes=new TextEncoder().encode(line).length;if(bytes>3_900_000)throw new Error('One Bookmark triple exceeds the archive entry size limit.');if(lines.length>=RDF_EXPORT_BATCH||size+bytes+1>3_900_000)flush();lines.push(line);size+=bytes+1;}
  if(lines.length||!entries.length)flush();return entries;
}

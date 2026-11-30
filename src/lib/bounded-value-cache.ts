/** Retained serialized-size estimate, not a browser heap measurement. */
export class BoundedValueCache<T> {
  private entries=new Map<string,{value:T;bytes:number}>();
  private bytes=0;
  constructor(private readonly maxEntries:number,private readonly maxBytes:number) {}
  get size(){return this.entries.size;}
  get retainedBytes(){return this.bytes;}
  get(key:string){return this.entries.get(key)?.value;}
  has(key:string){return this.entries.has(key);}
  keys(){return this.entries.keys();}
  *[Symbol.iterator](): IterableIterator<[string,T]>{for(const [key,entry] of this.entries)yield [key,entry.value];}
  delete(key:string){const entry=this.entries.get(key);if(!entry)return false;this.bytes-=entry.bytes;return this.entries.delete(key);}
  clear(){this.entries.clear();this.bytes=0;}
  set(key:string,value:T){
    this.delete(key);
    let bytes=128+4*key.length;
    const pending:unknown[]=[value],seen=new WeakSet<object>();
    while(pending.length&&bytes<=this.maxBytes){
      const part=pending.pop();
      if(typeof part==="string"){bytes+=64+2*part.length;continue;}
      if(!part||typeof part!=="object"){bytes+=16;continue;}
      if(seen.has(part)){bytes+=8;continue;}
      seen.add(part);bytes+=64;
      for(const key in part){if(!Object.prototype.hasOwnProperty.call(part,key))continue;bytes+=32+2*key.length;if(bytes>this.maxBytes)break;pending.push((part as Record<string,unknown>)[key]);}
    }
    if(bytes>this.maxBytes)return this;
    this.entries.set(key,{value,bytes});this.bytes+=bytes;
    while(this.entries.size>this.maxEntries||this.bytes>this.maxBytes){const oldest=this.entries.keys().next().value;if(oldest===undefined)break;this.delete(oldest);}
    return this;
  }
}

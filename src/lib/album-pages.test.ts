import { describe, test, expect } from "bun:test";
import { collectAlbumPages } from "./album-pages";

describe("pagination of complete album",()=>{
  test("collects more than Supabase's default 1000-row cap",async()=>{
    const items=Array.from({length:1107},(_,i)=>({id:i}));
    const result=await collectAlbumPages(async(from,to)=>({data:items.slice(from,to+1),error:null}),200);
    expect(result.length).toBe(1107);
    expect(result.at(-1)).toEqual({id:1106});
  });
  test("does not swallow database failures",async()=>{
    expect(collectAlbumPages(async()=>({data:null,error:{message:"Sin acceso"}}))).rejects.toThrow("Sin acceso");
  });
  test("returns empty sets cleanly",async()=>{
    expect(await collectAlbumPages(async()=>({data:[],error:null}))).toEqual([]);
  });
  test("detects unexpectedly large collections instead of silently dropping rows",async()=>{
    expect(collectAlbumPages(async()=>({data:[1,2],error:null}),2,2)).rejects.toThrow("demasiados");
  });
});

import { collectVerifiedAlbumPages } from "./album-pages";
test("verified pages require consistent exact totals and bounded complete unique rows",async()=>{
 const items=Array.from({length:201},(_,i)=>({id:String(i)}));
 expect(await collectVerifiedAlbumPages(async(from,to)=>({data:items.slice(from,to+1),error:null,count:items.length}),100,300)).toEqual(items);
 expect(collectVerifiedAlbumPages(async()=>({data:[{id:"a"}],error:null,count:null}),100,300)).rejects.toThrow();
 expect(collectVerifiedAlbumPages(async()=>({data:[{id:"a"}],error:null,count:201}),100,300)).rejects.toThrow();
 expect(collectVerifiedAlbumPages(async()=>({data:[{id:"a"}],error:null,count:301}),100,300)).rejects.toThrow();
 expect(collectVerifiedAlbumPages(async()=>({data:[{id:"a"},{id:"a"}],error:null,count:2}),100,300)).rejects.toThrow();
 expect(collectVerifiedAlbumPages(async(from)=>({data:[{id:String(from)}],error:null,count:from===0?3:2}),1,300)).rejects.toThrow();
});

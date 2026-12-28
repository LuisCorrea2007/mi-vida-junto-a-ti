import {test,expect} from "bun:test";
import {libraryKey,romEntry,mergeLibrary,MAX_LIBRARY_BYTES,MAX_LIBRARY_ITEMS,type LocalRom} from "./retro-library";
function rom(name="test.gba", length=192){const a=new Uint8Array(length);a[0xb2]=0x96;return new File([a],name);}
test("library is unique to the account and never stores raw account identifier",async()=>{
  const a=await libraryKey("user-one"), b=await libraryKey("user-two");
  expect(a).not.toBe(b); expect(a).not.toContain("user-one");
});
test("valid cartouche digest deduplicates identical bytes; malformed file is rejected",async()=>{
  const a=await romEntry(rom("one.gba")),b=await romEntry(rom("two.gba"));
  expect(a.id).toBe(b.id);expect(mergeLibrary([a],b)).toHaveLength(1);
  expect(await romEntry(new File([new Uint8Array(192)],"bad.gba")).catch(()=>null)).toBeNull();
});
test("library rejects overflowing capacity without silently evicting existing games",async()=>{
  const valid=await romEntry(rom());
  const items=Array.from({length:MAX_LIBRARY_ITEMS},(_,i)=>({...valid,id:String(i)}));
  expect(()=>mergeLibrary(items,{...valid,id:"new"})).toThrow();
  const huge={...valid,id:"huge",bytes:new Blob([new Uint8Array(1)]),size:MAX_LIBRARY_BYTES} as LocalRom;
  expect(()=>mergeLibrary([huge],valid)).toThrow();
});
import {decodeLibrary} from "./retro-library";
test("malformed persistent records fail closed, no invalid blob rendered or overwritten",async()=>{
 const entry=await romEntry(rom());
 expect(decodeLibrary(undefined)).toEqual([]);
 expect(decodeLibrary([entry])).toEqual([entry]);
 expect(()=>decodeLibrary({items:[entry]})).toThrow();
 expect(()=>decodeLibrary([{...entry,bytes:"not-a-blob"}])).toThrow();
 expect(()=>decodeLibrary([{...entry,size:123456}])).toThrow();
 expect(()=>decodeLibrary([entry,entry])).toThrow();
});

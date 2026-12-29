import {useCallback,useRef,useState} from "react";
const callbacks=new WeakMap<Element,(near:boolean)=>void>();
let observer:IntersectionObserver|undefined;
function shared(){
 if(!observer)observer=new IntersectionObserver(entries=>{
   for(const entry of entries)callbacks.get(entry.target)?.(entry.isIntersecting);
 },{rootMargin:"240px"});
 return observer;
}
/** Unlike gallery's sticky lazy load, private history thumbnails are released
 * again when scrolled out of the near viewport. Browser without an observer
 * keeps placeholders rather than decoding an unbounded collection. */
export function useHistoryViewport<T extends HTMLElement>(){
 const previous=useRef<T|null>(null);
 const [near,setNear]=useState(false);
 const ref=useCallback((node:T|null)=>{
   const old=previous.current;
   if(old===node)return;
   if(old){observer?.unobserve(old);callbacks.delete(old);}
   previous.current=node;setNear(false);
   if(!node||typeof IntersectionObserver==="undefined")return;
   const io=shared();callbacks.set(node,setNear);io.observe(node);
 },[]);
 return {ref,near};
}

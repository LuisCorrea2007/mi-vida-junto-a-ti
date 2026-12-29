import {useLayoutEffect,useRef} from "react";
import {chatDockPlan} from "@/lib/chat-dock";

/** Measure only layout rectangles. The dock, composer, and top chrome can
 * change with font scaling, safe areas, banner, keyboard and device rotation.
 * ResizeObserver work is coalesced and idempotent; no message data inspected. */
export function useChatDock(){
 const ref=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
   const page=ref.current,nav=document.querySelector<HTMLElement>(".area-nav");
   if(!page||!nav)return;
   const composer=page.querySelector<HTMLElement>(".chat-composer");
   const reading=page.querySelector<HTMLElement>(".chat-reading");
   if(!composer||!reading)return;
   const main=page.closest<HTMLElement>("main");
   const shell=main?.parentElement;
   let frame=0,active=true,last="";
   const observedPreceding=new Set<Element>();
   const measure=()=>{
     if(!active)return;
     const dock=nav.getBoundingClientRect(),body=page.getBoundingClientRect(),viewport=window.visualViewport;
     const plan=chatDockPlan({
       horizontalDock:window.innerWidth<1100&&!window.matchMedia("(orientation:landscape) and (max-height:500px) and (min-width:540px)").matches,
       layoutHeight:window.innerHeight,
       visibleTop:viewport?.offsetTop??0,
       visibleBottom:viewport?Math.min(window.innerHeight,viewport.offsetTop+viewport.height):window.innerHeight,
       dockTop:dock.top,
       pageTop:body.top+window.scrollY,
       composerHeight:composer.getBoundingClientRect().height,
     });
     const signature=[plan.mode,plan.height,plan.reserve].join(":");
     if(signature===last)return;
     last=signature;
     page.dataset["chatLayout"]=plan.mode;
     page.style.setProperty("--chat-dock-height",plan.height+"px");
     page.style.setProperty("--chat-dock-reserve",plan.reserve+"px");
     reading.tabIndex=plan.mode==="dock"?0:-1;
   };
   const schedule=()=>{
     if(!active||frame)return;
     frame=requestAnimationFrame(()=>{frame=0;measure();});
   };
   measure();
   const observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(schedule):null;
   for(const element of [nav,composer,page.parentElement,main,shell?.querySelector(".glass-header"),main?.querySelector(".feature-navigation")]){
     if(element)observer?.observe(element);
   }
   const preceding=()=>{
     const next=new Set<Element>();
     for(let element=main?.previousElementSibling??null;element;element=element.previousElementSibling)next.add(element);
     for(const element of observedPreceding)if(!next.has(element)){observer?.unobserve(element);observedPreceding.delete(element);}
     for(const element of next)if(!observedPreceding.has(element)){observer?.observe(element);observedPreceding.add(element);}
     schedule();
   };
   preceding();
   const mutations=typeof MutationObserver!=="undefined"?new MutationObserver(preceding):null;
   if(shell)mutations?.observe(shell,{childList:true});
   window.addEventListener("resize",schedule);
   window.addEventListener("orientationchange",schedule);
   window.visualViewport?.addEventListener("resize",schedule);
   window.visualViewport?.addEventListener("scroll",schedule);
   void document.fonts?.ready.then(schedule).catch(()=>{});
   return()=>{
     active=false;if(frame)cancelAnimationFrame(frame);
     observer?.disconnect();mutations?.disconnect();
     window.removeEventListener("resize",schedule);
     window.removeEventListener("orientationchange",schedule);
     window.visualViewport?.removeEventListener("resize",schedule);
     window.visualViewport?.removeEventListener("scroll",schedule);
     delete page.dataset["chatLayout"];
     page.style.removeProperty("--chat-dock-height");page.style.removeProperty("--chat-dock-reserve");
     reading.tabIndex=-1;
   };
 },[]);
 return ref;
}

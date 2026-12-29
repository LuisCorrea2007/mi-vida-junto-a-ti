export type ChatDockPlan={mode:"dock"|"scroll"|"rail";height:number;reserve:number};
type Geometry={horizontalDock:boolean;layoutHeight:number;visibleTop:number;visibleBottom:number;dockTop:number;pageTop:number;composerHeight:number};
/** A real CSS-pixel dock boundary, not a guessed DPI or fixed header height.
 * Keep the composer in normal flow. If reading pane + composer do not fit,
 * allow the whole page to scroll so keyboard and enlarged text stay usable. */
export function chatDockPlan(g:Geometry):ChatDockPlan{
 if(!g.horizontalDock)return {mode:"rail",height:0,reserve:0};
 const reserve=Number.isFinite(g.layoutHeight)&&Number.isFinite(g.dockTop)?Math.max(0,Math.ceil(g.layoutHeight-g.dockTop+8)):100;
 const height=Math.floor(Math.min(g.visibleBottom,g.dockTop)-Math.max(g.pageTop,g.visibleTop)-8);
 if(g.visibleTop>g.pageTop+1||!Number.isFinite(height)||!Number.isFinite(g.composerHeight)||g.composerHeight<0||height<g.composerHeight+96)
   return {mode:"scroll",height:0,reserve};
 return {mode:"dock",height,reserve};
}

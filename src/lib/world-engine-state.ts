import { type Point, type Scene, type DecorId, type WorldDoc, WORLD_H, WORLD_W, canWalk, canPlace, findPath, pointKey } from "./couple-world";

export function isAdjacentStep(from:Point,to:Point) {
  return Math.abs(from.x-to.x)+Math.abs(from.y-to.y)===1;
}
export function chooseNextStep(scene:Scene,from:Point,target:Point,decor:Record<string,DecorId>,cached?:Point):Point|null {
  if(!canWalk(scene,target.x,target.y,decor))return null;
  if(cached && isAdjacentStep(from,cached) && canWalk(scene,cached.x,cached.y,decor))return cached;
  return findPath(scene,from,target,decor)[0]??null;
}
export function safeSpawn(scene:Scene,preferred:Point,decor:Record<string,DecorId>):Point {
  if(canWalk(scene,preferred.x,preferred.y,decor))return {...preferred};
  let best:Point={x:13,y:scene==="garden"?13:18}, distance=Infinity;
  for(let y=0;y<WORLD_H;y++)for(let x=0;x<WORLD_W;x++){
    if(!canWalk(scene,x,y,decor))continue;
    const d=Math.abs(x-preferred.x)+Math.abs(y-preferred.y);
    if(d<distance){best={x,y};distance=d;}
  }
  return best;
}
export function doorApproach(scene:Scene):Point {return {x:13,y:scene==="garden"?13:18};}
export function withinDoorReach(scene:Scene,hero:Point):boolean {
  const door=doorApproach(scene);
  return Math.abs(hero.x-door.x)+Math.abs(hero.y-door.y)<=1;
}
export function shouldAdvanceSimulation(visibility:string,editing:boolean) {return visibility==="visible"&&!editing;}
export function presenceRetryMs(failures:number) {return Math.min(30_000,5_000*2**Math.max(0,Math.min(4,failures-1)));}
export function interpolatePosition(current:Point,target:Point,deltaMs:number,reducedMotion:boolean,maxJump=5):Point {
  if(reducedMotion||Math.hypot(target.x-current.x,target.y-current.y)>maxJump)return {...target};
  const amount=1-Math.exp(-Math.max(0,deltaMs)/65);
  const next={x:current.x+(target.x-current.x)*amount,y:current.y+(target.y-current.y)*amount};
  return Math.hypot(target.x-next.x,target.y-next.y)<.015?{...target}:next;
}

type EditResult={ok:true;world:WorldDoc}|{ok:false;reason:string};
export function nextWorldEdit(world:WorldDoc,scene:Scene,point:Point,hero:Point,item:DecorId|null,peer?:Point):EditResult {
  const key=pointKey(point.x,point.y),existing=world[scene][key];
  if(item===null&&!existing)return {ok:false,reason:"No hay un objeto que retirar aquí"};
  if(item!==null && !canPlace(scene,point.x,point.y,item))return {ok:false,reason:"Ese objeto no cabe aquí"};
  if(item!==null && [hero,peer].some(p=>p?.x===point.x&&p.y===point.y))return {ok:false,reason:"Muévete antes de decorar esa casilla"};
  if(item===existing)return {ok:false,reason:"Ese objeto ya está colocado"};
  const decor={...world[scene]};
  if(item===null)delete decor[key]; else decor[key]=item;
  return {ok:true,world:{...world,[scene]:decor}};
}
export function worldEquals(a:WorldDoc,b:WorldDoc):boolean {
  if(a===b)return true;
  if(a.version!==b.version||a.name!==b.name)return false;
  for(const scene of ["garden","home"] as const){
    const aKeys=Object.keys(a[scene]),bKeys=Object.keys(b[scene]);
    if(aKeys.length!==bKeys.length||aKeys.some(key=>a[scene][key]!==b[scene][key]))return false;
  }
  return true;
}
export function ackWorldSave(snapshot:WorldDoc,current:WorldDoc,version:string) {
  return {world:current,base:snapshot,version,dirty:!worldEquals(snapshot,current)};
}

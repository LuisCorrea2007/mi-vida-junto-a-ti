/**
 * Browser-only Phaser scene. The game renderer is Canvas (no WebGL requirement),
 * with cached terrain/decoration textures and animated sprite actors.
 * This module must be loaded via dynamic import after the route mounts.
 */
import "@tanstack/react-start/client-only";
import Phaser from "phaser";
import { TILE,WORLD_W,WORLD_H, type Scene, type Skin, type HairStyle, type Emote, type Point, type DecorId, canPlace, pointKey } from "./couple-world";
import { drawSpringTerrain, drawSpringDecor, drawSpringCharacter } from "./world-spring-art";
import { interpolatePosition } from "./world-engine-state";

const WIDTH=WORLD_W*TILE, HEIGHT=WORLD_H*TILE;
type WorldPlayer={id:string;x:number;y:number;skin:Skin;hair:HairStyle;emote?:Emote|null;name:string};
export type WorldRenderState={
  scene:Scene;decor:Record<string,DecorId>;hero:Point;skin:Skin;hair:HairStyle;emote?:Emote|null;
  partner?:WorldPlayer;editing:boolean;selected:DecorId|null;night:boolean;zoom:number;reducedMotion:boolean;
  onTile:(point:Point)=>void;
};
type DecorSprite={id:DecorId;x:number;y:number;image:Phaser.GameObjects.Image;keys:string[]};
const spriteWidth=64,spriteHeight=96,originX=24,originY=64;
const animatedDecor=new Set<DecorId>(["lamp","fountain"]);
const validPoint=(p:Point)=>p.x>=0&&p.x<WORLD_W&&p.y>=0&&p.y<WORLD_H;

class CoupleScene extends Phaser.Scene {
  private terrain?:Phaser.GameObjects.Image;
  private heroImage?:Phaser.GameObjects.Image;
  private peerImage?:Phaser.GameObjects.Image;
  private marker?:Phaser.GameObjects.Graphics;
  private cursor?:Phaser.GameObjects.Graphics;
  private petals:Phaser.GameObjects.Rectangle[]=[];
  private decorSprites=new Map<string,DecorSprite>();
  private sceneName?:Scene;
  private night?:boolean;
  private lastDecor:Record<string,DecorId>|undefined;
  private localPosition:Point={x:13,y:14};
  private peerPosition:Point={x:0,y:0};
  private peerId="";
  private currentZoom=0;
  private terrainFrames:string[]=[];
  private pointerTile:Point|undefined;
  private nonce=0;
  private created=false;
  constructor(private readonly read:()=>WorldRenderState,private readonly onReady:()=>void) {super({key:"couple-world"});}
  create(){
    const state=this.read();
    this.input.mouse?.disableContextMenu();
    this.cameras.main.setBounds(0,0,WIDTH,HEIGHT).setRoundPixels(true);
    this.terrain=this.add.image(0,0,"__WHITE").setOrigin(0).setDepth(-10);
    this.heroImage=this.add.image(0,0,"__WHITE").setOrigin(originX/spriteWidth,originY/spriteHeight);
    this.peerImage=this.add.image(0,0,"__WHITE").setOrigin(originX/spriteWidth,originY/spriteHeight).setVisible(false);
    this.marker=this.add.graphics().setDepth(-1);
    this.cursor=this.add.graphics().setDepth(10000);
    this.petals=Array.from({length:14},(_,n)=>this.add.rectangle(0,0,n%4===0?3:2,2,n%2?0xffd3e8:0xcfa9ed).setDepth(11000).setAlpha(.78));
    this.localPosition={...state.hero};this.created=true;
    this.input.on("pointerdown",(pointer:Phaser.Input.Pointer)=>{
      const tile=this.tileAt(pointer);
      if(tile)this.read().onTile(tile);
    });
    this.input.on("pointermove",(pointer:Phaser.Input.Pointer)=>{this.pointerTile=this.tileAt(pointer);});
    this.input.on("pointerout",()=>{this.pointerTile=undefined;});
    this.events.once(Phaser.Scenes.Events.SHUTDOWN,()=>{
      this.created=false;this.input.off("pointerdown");this.input.off("pointermove");this.input.off("pointerout");
    });
    this.refreshScene(state);
    this.update(0,16.7);
    this.onReady();
  }
  private tileAt(pointer:Phaser.Input.Pointer):Point|undefined {
    const p=this.cameras.main.getWorldPoint(pointer.x,pointer.y);
    const tile={x:Math.floor(p.x/TILE),y:Math.floor(p.y/TILE)};
    return validPoint(tile)?tile:undefined;
  }
  private texture(key:string,width:number,height:number,draw:(ctx:CanvasRenderingContext2D)=>void) {
    if(this.textures.exists(key))return key;
    const texture=this.textures.createCanvas(key,width,height);
    if(!texture)throw Error("No se pudo crear una textura del Mundo");
    const ctx=texture.getContext();ctx.imageSmoothingEnabled=false;draw(ctx);
    // Canvas renderer reads the source directly; do not read back or re-upload each frame.
    texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return key;
  }
  private refreshScene(state:WorldRenderState) {
    this.sceneName=state.scene;this.night=state.night;
    this.localPosition={...state.hero};this.peerId="";this.lastDecor=undefined;
    const frames=state.scene==="garden"?4:1;
    this.terrainFrames=Array.from({length:frames},(_,frame)=>this.texture(
      "terrain-"+state.scene+"-"+Number(state.night)+"-"+frame,WIDTH,HEIGHT,
      ctx=>drawSpringTerrain(ctx,state.scene,frame*260,state.night)
    ));
    this.terrain?.setTexture(this.terrainFrames[0]!);
    this.cameras.main.centerOn((state.hero.x+.5)*TILE,(state.hero.y+.5)*TILE);
  }
  private refreshDecor(decor:Record<string,DecorId>){
    for(const [position,sprite] of this.decorSprites){
      if(decor[position]!==sprite.id){
        sprite.image.destroy();this.decorSprites.delete(position);
        for(const key of sprite.keys)this.textures.remove(key);
      }
    }
    for(const [position,id] of Object.entries(decor)){
      if(this.decorSprites.has(position))continue;
      const [x=-1,y=-1]=position.split(",").map(Number);
      if(!validPoint({x,y}))continue;
      const count=animatedDecor.has(id)?4:1;
      const keyBase="decor-"+(this.nonce++)+"-"+id;
      const keys=Array.from({length:count},(_,frame)=>this.texture(
        keyBase+"-"+frame,spriteWidth,spriteHeight,
        ctx=>{ctx.translate(originX-x*TILE,originY-y*TILE);drawSpringDecor(ctx,id,x,y,frame*280);}
      ));
      const image=this.add.image(x*TILE,y*TILE,keys[0]!).setOrigin(originX/spriteWidth,originY/spriteHeight).setDepth(y*10+(id==="rug"?-4:0));
      this.decorSprites.set(position,{id,x,y,image,keys});
    }
    this.lastDecor=decor;
  }
  private avatarTexture(state:{skin:Skin;hair:HairStyle;emote?:Emote|null},peer:boolean,time:number,moving:boolean) {
    const frame=moving?Math.floor(time/110)%2:0;
    const gestureFrame=state.emote?Math.floor(time/130)%4:0;
    const t=frame*210+gestureFrame*480;
    const key=["avatar",peer?"peer":"hero",state.skin,state.hair,state.emote??"none",frame,gestureFrame].join("-");
    return this.texture(key,spriteWidth,spriteHeight,ctx=>{
      ctx.translate(originX,originY);
      drawSpringCharacter(ctx,{x:0,y:0,skin:state.skin,hair:state.hair,emote:state.emote??null,partner:peer},t);
    });
  }
  override update(time:number,delta:number){
    if(!this.created||document.visibilityState!=="visible")return;
    const state=this.read(),t=state.reducedMotion?0:time;
    if(state.scene!==this.sceneName||state.night!==this.night)this.refreshScene(state);
    if(state.decor!==this.lastDecor)this.refreshDecor(state.decor);
    this.terrain?.setTexture(this.terrainFrames[Math.floor(t/260)%this.terrainFrames.length]!);
    for(const sprite of this.decorSprites.values())if(sprite.keys.length>1)sprite.image.setTexture(sprite.keys[Math.floor(t/280)%sprite.keys.length]!);
    const prev=this.localPosition;
    const moving=Math.hypot(prev.x-state.hero.x,prev.y-state.hero.y)>.025;
    this.localPosition=interpolatePosition(prev,state.hero,Math.min(delta,100),state.reducedMotion);
    const local=this.localPosition;
    this.heroImage?.setTexture(this.avatarTexture(state,false,t,moving)).setPosition(Math.round(local.x*TILE),Math.round(local.y*TILE)).setDepth(local.y*10+3);
    if(state.partner&&validPoint(state.partner)){
      const peer=state.partner;
      if(peer.id!==this.peerId){this.peerPosition={x:peer.x,y:peer.y};this.peerId=peer.id;}
      const peerMoving=Math.hypot(peer.x-this.peerPosition.x,peer.y-this.peerPosition.y)>.025;
      this.peerPosition=interpolatePosition(this.peerPosition,peer,Math.min(delta,100),state.reducedMotion,7);
      this.peerImage?.setVisible(true).setTexture(this.avatarTexture(peer,true,t,peerMoving))
        .setPosition(Math.round(this.peerPosition.x*TILE),Math.round(this.peerPosition.y*TILE)).setDepth(this.peerPosition.y*10+2);
    }else {this.peerImage?.setVisible(false);this.peerId="";}
    // The camera stays centred at 1× and follows the hero at closer zoom.
    const camera=this.cameras.main;
    if(this.currentZoom!==state.zoom){camera.setZoom(state.zoom);this.currentZoom=state.zoom;}
    camera.centerOn(state.zoom===1?WIDTH/2:(local.x+.5)*TILE,state.zoom===1?HEIGHT/2:(local.y+.5)*TILE);
    // Distinct rings help spot the hero or the current editor target in a tiny map.
    this.marker?.clear();
    if(state.editing)this.marker?.fillStyle(0xfff1d9,.35).fillRect(state.hero.x*TILE,state.hero.y*TILE,TILE,TILE);
    this.cursor?.clear();
    if(state.editing&&this.pointerTile){
      const p=this.pointerTile;
      const ok=state.selected===null?!!state.decor[pointKey(p.x,p.y)]:canPlace(state.scene,p.x,p.y,state.selected);
      this.cursor?.lineStyle(2,ok?0xfff1d9:0xfb7185,.95).strokeRect(p.x*TILE+1,p.y*TILE+1,TILE-2,TILE-2);
    }
    for(let n=0;n<this.petals.length;n++){
      this.petals[n]!.setVisible(state.scene==="garden"&&!state.reducedMotion).setPosition(
        Math.round((n*97+t/(65+n*3))%WIDTH),Math.round((n*71+t/(110+n*2))%HEIGHT));
    }
  }
}

export function startWorldEngine(host:HTMLElement,read:()=>WorldRenderState,onReady:()=>void) {
  const scene=new CoupleScene(read,onReady);
  const game=new Phaser.Game({
    type:Phaser.CANVAS,parent:host,width:WIDTH,height:HEIGHT,
    backgroundColor:"#8bb477",pixelArt:true,roundPixels:true,antialias:false,
    banner:false,audio:{noAudio:true},input:{keyboard:false,touch:{capture:false}},
    fps:{target:60,smoothStep:true},
    scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},
    scene
  });
  return {
    destroy:()=>game.destroy(true),
    setVisible:(visible:boolean)=>{if(visible)game.loop.wake();else game.loop.sleep();}
  };
}

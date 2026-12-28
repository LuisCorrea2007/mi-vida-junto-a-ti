import { describe, expect, test } from "bun:test";
import { initialWorld, type WorldDoc } from "./couple-world";
import {
  safeSpawn, isAdjacentStep, chooseNextStep, doorApproach, withinDoorReach,
  nextWorldEdit, ackWorldSave, interpolatePosition, shouldAdvanceSimulation, worldEquals, presenceRetryMs,
} from "./world-engine-state";

describe("pixel scene simulation", () => {
  test("a newly blocked cell triggers a new path rather than walking through furniture", () => {
    const from={x:4,y:5}, goal={x:6,y:5};
    const blocked={"5,5":"tree" as const};
    const next=chooseNextStep("garden",from,goal,blocked,{x:5,y:5});
    expect(next).not.toEqual({x:5,y:5});
    expect(next!==null && isAdjacentStep(from,next)).toBe(true);
  });
  test("cannot teleport when cached path is stale",()=>{
    expect(isAdjacentStep({x:2,y:2},{x:5,y:5})).toBe(false);
    expect(chooseNextStep("garden",{x:2,y:2},{x:3,y:2},{},{x:11,y:16})).toEqual({x:3,y:2});
  });
  test("saved furniture at spawn does not trap a player",()=>{
    const spawn=safeSpawn("garden",{x:13,y:14},{"13,14":"tree"});
    expect(spawn).not.toEqual({x:13,y:14});
    expect(isAdjacentStep({x:13,y:14},spawn)).toBe(true);
  });
  test("door approach is reachable and entrance requires proximity",()=>{
    expect(doorApproach("garden")).toEqual({x:13,y:13});
    expect(withinDoorReach("garden",{x:13,y:13})).toBe(true);
    expect(withinDoorReach("garden",{x:7,y:6})).toBe(false);
    expect(withinDoorReach("home",{x:13,y:18})).toBe(true);
    expect(withinDoorReach("home",{x:12,y:14})).toBe(false);
  });
  test("failed presence operations back off to a bounded interval",()=>{
    expect([1,2,3,4,30].map(presenceRetryMs)).toEqual([5000,10000,20000,30000,30000]);
  });
  test("a hidden tab does not continue simulation",()=>{
    expect(shouldAdvanceSimulation("hidden",false)).toBe(false);
    expect(shouldAdvanceSimulation("visible",false)).toBe(true);
    expect(shouldAdvanceSimulation("visible",true)).toBe(false);
  });
  test("interpolation is delta based and snaps on reduced motion / scene jump",()=>{
    const p={x:0,y:0}, target={x:1,y:0};
    const single=interpolatePosition(p,target,100,false);
    const two=interpolatePosition(interpolatePosition(p,target,50,false),target,50,false);
    expect(single.x).toBeCloseTo(two.x,8);
    expect(interpolatePosition(p,target,10,true)).toEqual(target);
    expect(interpolatePosition(p,{x:9,y:0},10,false)).toEqual({x:9,y:0});
  });
});

describe("world editor and save acknowledgements",()=>{
  test("explicit erase removes any item (not only the selected type), and empty erase makes no change",()=>{
    const original=initialWorld();
    const result=nextWorldEdit(original,"garden",{x:3,y:3},{x:13,y:14},null);
    expect(result.ok).toBe(true);
    if(result.ok)expect(result.world.garden["3,3"]).toBeUndefined();
    expect(nextWorldEdit(original,"garden",{x:2,y:2},{x:13,y:14},null).ok).toBe(false);
  });
  test("placing never blocks a current avatar or door corridor",()=>{
    const base=initialWorld();
    expect(nextWorldEdit(base,"garden",{x:13,y:14},{x:13,y:14},"tree").ok).toBe(false);
    expect(nextWorldEdit(base,"garden",{x:13,y:13},{x:12,y:14},"tree").ok).toBe(false);
  });
  test("placing retains both map scenes and does not mutate original",()=>{
    const base=initialWorld();
    const result=nextWorldEdit(base,"garden",{x:2,y:2},{x:13,y:14},"flowers");
    expect(result.ok).toBe(true);
    if(result.ok){
      expect(result.world.home).toEqual(base.home);
      expect(base.garden["2,2"]).toBeUndefined();
      expect(result.world.garden["2,2"]).toBe("flowers");
    }
  });
  test("acknowledgement only clears dirty when current is exactly acknowledged content",()=>{
    const sent = initialWorld();
    const current:WorldDoc = {...sent,name:"Edición hecha en vuelo"};
    const ack = ackWorldSave(sent,current,"v2");
    expect(ack.base).toEqual(sent);
    expect(ack.dirty).toBe(true);
    expect(ack.world).toEqual(current);
    expect(ack.version).toBe("v2");
    expect(ackWorldSave(sent,structuredClone(sent),"v2").dirty).toBe(false);
  });
  test("world equality ignores record insertion order",()=>{
    const world=initialWorld();
    expect(worldEquals(world,{...world,garden:Object.fromEntries(Object.entries(world.garden).reverse())})).toBe(true);
  });
});

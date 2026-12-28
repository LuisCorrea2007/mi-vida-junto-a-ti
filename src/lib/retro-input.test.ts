import { test, expect } from "bun:test";
import { RetroInput, dpadDirections } from "./retro-input";
test("multi-source controls survive an independent release", () => {
  let events: string[] = [];
  const p = new RetroInput((k, down) => events.push(`${k}:${down}`));
  p.set("touch1", ["a"]);
  p.set("touch2", ["a", "b"]);
  p.release("touch1");
  expect(events).toEqual(["a:true", "b:true"]);
  p.release("touch2");
  expect(events).toEqual(["a:true", "b:true", "a:false", "b:false"]);
});
test("slide only releases obsolete axes and clears safely", () => {
  let events: string[] = [];
  const p = new RetroInput((k, down) => events.push(`${k}:${down}`));
  p.set("finger", ["up", "left"]);
  p.set("finger", ["left"]);
  p.set("finger", ["down", "right"]);
  p.clear();
  p.clear();
  expect(events).toEqual([
    "up:true",
    "left:true",
    "up:false",
    "left:false",
    "down:true",
    "right:true",
    "down:false",
    "right:false",
  ]);
});
test("dpad center dead zone and diagonals", () => {
  expect(dpadDirections(0.5, 0.5)).toEqual([]);
  expect(dpadDirections(0.5, 0.1)).toEqual(["up"]);
  expect(dpadDirections(0.1, 0.1)).toEqual(["left", "up"]);
  expect(dpadDirections(0.9, 0.9)).toEqual(["right", "down"]);
  expect(dpadDirections(0.1, 0.45)).toEqual(["left"]);
});

import { standardGamepadControls, resolveKeyboardProfile } from "./retro-input";

const padState = (pressed: number[], axes: number[] = [0, 0], mapping: GamepadMappingType = "standard") => ({
  connected: true, mapping, axes,
  buttons: Array.from({length: 17},(_,i)=>({pressed:pressed.includes(i), value:pressed.includes(i)?1:0})),
});
test("standard controller maps physical right and bottom, shoulders and diagonal", () => {
  expect(standardGamepadControls(padState([0,1,4,5,8,9],[-.8,.7]))).toEqual(
    ["down","left","a","b","l","r","start","select"]);
});
test("deadzone and opposing d-pad directions never produce simultaneous opposing movement",()=>{
  expect(standardGamepadControls(padState([12,13,14,15],[.12,-.19]))).toEqual([]);
  expect(standardGamepadControls(padState([],[.29,-.3]))).toEqual([]);
});
test("disconnected unsupported pads yield no keys and swapped face buttons are explicit",()=>{
  expect(standardGamepadControls({...padState([0]),connected:false})).toEqual([]);
  expect(standardGamepadControls(padState([0],[0,0],""))).toEqual([]);
  expect(standardGamepadControls(padState([0]),true)).toEqual(["a"]);
});
test("keyboard presets choose deterministic controls with no conflicted codes",()=>{
  expect(resolveKeyboardProfile("classic","KeyX")).toBe("a");
  expect(resolveKeyboardProfile("wasd","KeyW")).toBe("up");
  expect(resolveKeyboardProfile("wasd","KeyJ")).toBe("b");
  expect(resolveKeyboardProfile("wasd","ArrowUp")).toBeUndefined();
});
import {ndsGamepadInputs} from "./retro-input";
test("DS physical pad maps four face buttons and independent shoulder inputs",()=>{
 expect(ndsGamepadInputs(padState([0,1,2,3,4,5,8,9,12,14]))).toEqual([0,8,1,9,10,11,2,3,4,6]);
 expect(ndsGamepadInputs(padState([3],[.8,.8]))).toEqual([9,5,7]);
 expect(ndsGamepadInputs(padState([2]))).toEqual([1]);
 expect(ndsGamepadInputs(padState([3]))).toEqual([9]);
 expect(ndsGamepadInputs({...padState([0]),connected:false})).toEqual([]);
});

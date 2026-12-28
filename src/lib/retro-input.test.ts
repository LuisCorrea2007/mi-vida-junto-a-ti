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

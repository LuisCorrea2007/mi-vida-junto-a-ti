import type { GbaControl } from "./retro-gba";
/** Each pointer/key owns its own set; releasing one source never releases another. */
export class RetroInput {
  private sources = new Map<string, Set<GbaControl>>();
  private active = new Set<GbaControl>();
  constructor(
    private send: (control: GbaControl, down: boolean) => void,
    private changed: (controls: GbaControl[]) => void = () => {},
  ) {}
  set(source: string, controls: readonly GbaControl[]) {
    if (controls.length) this.sources.set(source, new Set(controls));
    else this.sources.delete(source);
    const next = new Set<GbaControl>();
    for (const values of this.sources.values()) for (const v of values) next.add(v);
    for (const c of this.active) if (!next.has(c)) this.send(c, false);
    for (const c of next) if (!this.active.has(c)) this.send(c, true);
    const differs = next.size !== this.active.size || [...next].some((c) => !this.active.has(c));
    this.active = next;
    if (differs) this.changed([...next]);
  }
  release(source: string) {
    this.set(source, []);
  }
  contains(source: string) {
    return this.sources.has(source);
  }
  clear() {
    this.sources.clear();
    for (const c of this.active) this.send(c, false);
    if (this.active.size) {
      this.active.clear();
      this.changed([]);
    }
  }
}
export function dpadDirections(x: number, y: number): GbaControl[] {
  const dx = x - 0.5,
    dy = y - 0.5,
    dead = 0.145;
  if (Math.abs(dx) < dead && Math.abs(dy) < dead) return [];
  const controls: GbaControl[] = [];
  if (Math.abs(dx) > dead && Math.abs(dx) >= Math.abs(dy) * 0.53)
    controls.push(dx < 0 ? "left" : "right");
  if (Math.abs(dy) > dead && Math.abs(dy) >= Math.abs(dx) * 0.53)
    controls.push(dy < 0 ? "up" : "down");
  return controls;
}

/** The browser's standard layout is physical, independent of pad brand lettering. */
type StandardPad = Pick<Gamepad, "connected" | "mapping" | "axes"> & {
  buttons: readonly Pick<GamepadButton, "pressed" | "value">[];
};
export function standardGamepadControls(pad: StandardPad, swapFace = false): GbaControl[] {
  if (!pad.connected || pad.mapping !== "standard") return [];
  const pressed = (i: number) => Boolean(pad.buttons[i]?.pressed || (pad.buttons[i]?.value ?? 0) > .55);
  const x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0;
  const up = pressed(12) || y < -.38, down = pressed(13) || y > .38;
  const left = pressed(14) || x < -.38, right = pressed(15) || x > .38;
  const ordered: [GbaControl, boolean][] = [
    ["up", up && !down], ["down", down && !up], ["left", left && !right], ["right", right && !left],
    ["a", pressed(swapFace ? 0 : 1)], ["b", pressed(swapFace ? 1 : 0)],
    ["l", pressed(4)], ["r", pressed(5)], ["start", pressed(9)], ["select", pressed(8)],
  ];
  return ordered.filter(([,on])=>on).map(([key])=>key);
}
export type KeyboardProfile = "classic" | "wasd";
const keyboardProfiles: Record<KeyboardProfile,Record<GbaControl,string>> = {
  classic: { up:"ArrowUp", down:"ArrowDown", left:"ArrowLeft", right:"ArrowRight", a:"KeyX", b:"KeyZ", l:"KeyA", r:"KeyS", start:"Enter", select:"ShiftRight" },
  wasd: { up:"KeyW", down:"KeyS", left:"KeyA", right:"KeyD", a:"KeyK", b:"KeyJ", l:"KeyQ", r:"KeyE", start:"Enter", select:"ShiftRight" },
};
export function resolveKeyboardProfile(profile: KeyboardProfile, code: string): GbaControl | undefined {
  const map = keyboardProfiles[profile];
  return (Object.keys(map) as GbaControl[]).find(key=>map[key]===code);
}
/** DS RetroPad indices; physical west/north map Y/X on Nintendo layouts. */
export function ndsGamepadInputs(pad:StandardPad):number[]{
  if(!pad.connected||pad.mapping!=="standard")return [];
  const push=(i:number)=>Boolean(pad.buttons[i]?.pressed||(pad.buttons[i]?.value??0)>.55);
  const basic=new Set(standardGamepadControls(pad));
  const bindings:[number,boolean][]=[
    [0,basic.has("b")],[8,basic.has("a")],[1,push(2)],[9,push(3)],
    [10,basic.has("l")],[11,basic.has("r")],[2,basic.has("select")],[3,basic.has("start")],
    [4,basic.has("up")],[5,basic.has("down")],[6,basic.has("left")],[7,basic.has("right")],
  ];
  return bindings.filter(([,on])=>on).map(([i])=>i);
}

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

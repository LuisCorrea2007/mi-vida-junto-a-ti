import { test, expect } from "bun:test";
import {
  detectRetroSystem,
  validateRomFile,
  validateRomBytes,
  romNamespace,
  controlFromKey,
  ROM_MAX_BYTES,
} from "./retro-gba";
test("allows only bounded GBA files", () => {
  expect(validateRomFile({ name: "test.GBA", size: 192 })).toBeNull();
  expect(validateRomFile({ name: "test.zip", size: 192 })).not.toBeNull();
  expect(validateRomFile({ name: "test.gba", size: 1 })).not.toBeNull();
  expect(validateRomFile({ name: "test.gba", size: ROM_MAX_BYTES + 1 })).not.toBeNull();
});
test("checks GBA fixed byte without demanding proprietary logo", () => {
  const buffer = new ArrayBuffer(192);
  expect(validateRomBytes(buffer)).toBeFalse();
  new Uint8Array(buffer)[0xb2] = 0x96;
  expect(validateRomBytes(buffer)).toBeTrue();
});
test("namespaces separate different users and ROM content", async () => {
  const a = new Uint8Array([1, 2, 3]).buffer,
    b = new Uint8Array([3, 2, 1]).buffer;
  const first = await romNamespace("a", a);
  expect(first).toBe(await romNamespace("a", a));
  expect(first).not.toBe(await romNamespace("b", a));
  expect(first).not.toBe(await romNamespace("a", b));
  expect(first).toMatch(/^ne-retro-[a-f0-9]{64}-[a-f0-9]{64}$/);
});
test("only explicit keyboard bindings map", () => {
  expect(controlFromKey("ArrowUp")).toBe("up");
  expect(controlFromKey("KeyX")).toBe("a");
  expect(controlFromKey("Space")).toBeUndefined();
});

test("only verified platforms dispatch to mGBA", () => {
  expect(detectRetroSystem("qa.GB")).toBe("gb");
  expect(detectRetroSystem("qa.gbc")).toBe("gbc");
  expect(detectRetroSystem("qa.nds")).toBe("nds");
  expect(detectRetroSystem("qa.CSO")).toBe("psp");
  expect(validateRomFile({ name: "qa.nds", size: 1024 })).not.toBeNull();
  expect(validateRomFile({ name: "qa.gb", size: 32768 })).toBeNull();
  const h = new Uint8Array(32768);
  h[0x143] = 0x80;
  let c = 0;
  for (let i = 0x134; i <= 0x14c; i++) c = (c - (h[i] ?? 0) - 1) & 255;
  h[0x14d] = c;
  expect(validateRomBytes(h.buffer, "gbc")).toBeTrue();
  expect(validateRomBytes(h.buffer, "gb")).toBeTrue();
  expect(validateRomBytes(h.buffer, "nds")).toBeFalse();
});

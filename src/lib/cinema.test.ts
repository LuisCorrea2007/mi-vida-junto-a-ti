import { describe, expect, test } from "bun:test";
import {
  directCinemaUrl,
  validCinemaFolder,
  detectVideo,
  targetPosition,
  newerRoom,
  decodeRoom,
} from "./cinema";
const me = "11111111-1111-4111-8111-111111111111";
const partner = "22222222-2222-4222-8222-222222222222";
const cid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const movie = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const room = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  couple_id: cid,
  member_a: me,
  member_b: partner,
  movie_id: movie,
  revision: 2,
  position: 30,
  playing: true,
  language: "es",
  updated_at: "2026-12-28T12:00:00Z",
  actor_id: me,
};
describe("Cine privado", () => {
  test("allows HTTPS direct media only, without credentials, fragment, or private addresses", () => {
    expect(directCinemaUrl("https://media.example.com/film.mp4?token=abc")).toBe(
      "https://media.example.com/film.mp4?token=abc",
    );
    for (const input of [
      "http://media.example.com/film.mp4",
      "https://username:pass@media.example.com/movie.mp4",
      "https://127.0.0.1/a.mp4",
      "https://[::1]/a.mp4",
      "https://localhost/a.mp4",
      "https://foo.local/a.mp4",
      "https://media.example.com/video.html?name=.mp4",
      "https://media.example.com/a.mp4#fragment",
      "https://media.example.com:1234/a.webm",
      "javascript:alert(1)",
    ])
      expect(() => directCinemaUrl(input)).toThrow();
  });
  test("requires the precise private folder and known random asset path", () => {
    expect(validCinemaFolder(me, me + "/" + movie + ".mp4")).toBe(true);
    expect(validCinemaFolder(me, partner + "/" + movie + ".mp4")).toBe(false);
    expect(validCinemaFolder(me, me + "/../" + movie + ".mp4")).toBe(false);
  });
  test("distinguishes actual media signatures from arbitrary data", () => {
    expect(detectVideo(new Uint8Array([0, 0, 0, 20, 102, 116, 121, 112]))).toBe("video/mp4");
    expect(detectVideo(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]))).toBe("video/webm");
    expect(detectVideo(new Uint8Array([79, 103, 103, 83]))).toBe("video/ogg");
    expect(detectVideo(new Uint8Array([60, 115, 118, 103]))).toBe(null);
  });
  test("targets drift from server clock, never negative or past duration", () => {
    const t = Date.parse(room.updated_at) + 2000;
    expect(targetPosition(room, t, 100)).toBe(32);
    expect(targetPosition(room, t, 31)).toBe(31);
    expect(targetPosition({ ...room, playing: false }, t, 100)).toBe(30);
    expect(targetPosition(room, t - 10000, 100)).toBe(30);
  });
  test("rejects wrong pair or movie and invalid state; ignores stale revisions, but null revokes", () => {
    expect(decodeRoom(room, me, cid, partner, movie)).toEqual(room);
    expect(decodeRoom(room, me, cid, "other", movie)).toBe(null);
    expect(decodeRoom({ ...room, position: -1 }, me, cid, partner, movie)).toBe(null);
    expect(decodeRoom({ ...room, language: "bad" }, me, cid, partner, movie)).toBe(null);
    expect(newerRoom(room, { ...room, revision: 1 })).toEqual(room);
    expect(newerRoom(room, null)).toBe(null);
  });
});

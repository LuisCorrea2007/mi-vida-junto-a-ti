import { test, expect } from "bun:test";
import { playDuel, duelWinner, emptyDuelBoard } from "./duel";
test("server-equivalent rules reject occupied cells, wrong turn, invalid or finished board", () => {
  const b = emptyDuelBoard();
  expect(playDuel(b, "O", 0)).toBeNull();
  expect(playDuel(b, "X", 9)).toBeNull();
  const first = playDuel(b, "X", 0)!;
  expect(playDuel(first, "O", 0)).toBeNull();
  expect(playDuel(first, "X", 1)).toBeNull();
  expect(playDuel(["X", "X", "X", "O", "O", "", "", "", ""], "O", 7)).toBeNull();
});
test("winner detects diagonal and draw; turns do not mutate prior board", () => {
  expect(duelWinner(["X", "O", "", "O", "X", "", "", "", "X"])).toBe("X");
  expect(duelWinner(["X", "O", "X", "X", "O", "O", "O", "X", "X"])).toBe("draw");
  const original = emptyDuelBoard();
  expect(playDuel(original, "X", 4)?.[4]).toBe("X");
  expect(original[4]).toBe("");
});

import { decodePairDuel, duelQueryKey, newerDuel, type DuelMatch } from "./duel";
const pair: DuelMatch = {
  id: "m1",
  couple_id: "c1",
  player_x: "a",
  player_o: "b",
  board: emptyDuelBoard(),
  turn: "X",
  winner: null,
  revision: 0,
  round: 1,
  score_x: 0,
  score_o: 0,
  score_draw: 0,
};
test("pair key and decoded RPC/query result include both members, not only the couple", () => {
  expect(duelQueryKey("a", "c1", "b")).toEqual(["aurora_duels", "a", "c1", "b"]);
  expect(duelQueryKey("a", "c1", "b")).not.toEqual(duelQueryKey("a", "c1", "replacement"));
  expect(decodePairDuel(pair, "a", "c1", "b")).toEqual(pair);
  expect(decodePairDuel(pair, "b", "c1", "a")).toEqual(pair);
  expect(decodePairDuel(pair, "a", "c1", "replacement")).toBeNull();
  expect(decodePairDuel(pair, "a", "another-couple", "b")).toBeNull();
});
test("late SELECT cannot regress a confirmed revision; null remains authoritative revocation", () => {
  const next = { ...pair, board: playDuel(pair.board, "X", 0)!, turn: "O" as const, revision: 1 };
  expect(newerDuel(next, pair)).toBe(next);
  expect(newerDuel(pair, next)).toBe(next);
  expect(newerDuel(next, null)).toBeNull();
  expect(newerDuel(undefined, next)).toBe(next);
  expect(newerDuel(next, { ...pair, id: "m2" })).toEqual({ ...pair, id: "m2" });
});
import { decodeDuelMembership } from "./duel";
test("membership is valid only with exactly two distinct current members of the same couple", () => {
  const rows = [
    { user_id: "a", couple_id: "c1" },
    { user_id: "b", couple_id: "c1" },
    { user_id: "z", couple_id: "c2" },
  ];
  expect(decodeDuelMembership(rows, "a")).toEqual({ coupleId: "c1", partnerId: "b" });
  expect(decodeDuelMembership(rows, "other")).toBeNull();
  expect(
    decodeDuelMembership(
      rows.filter((x) => x.user_id !== "b"),
      "a",
    ),
  ).toBeNull();
  expect(decodeDuelMembership([...rows, { user_id: "new", couple_id: "c1" }], "a")).toBeNull();
  expect(decodeDuelMembership([...rows, { user_id: "a", couple_id: "c2" }], "a")).toBeNull();
});

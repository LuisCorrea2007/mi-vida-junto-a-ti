export type DuelMark = "X" | "O";
export type DuelCell = DuelMark | "";
export type DuelWinner = DuelMark | "draw" | null;
const lines = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
] as const;
export const emptyDuelBoard = (): DuelCell[] => Array<DuelCell>(9).fill("");
export function duelWinner(board: readonly DuelCell[]): DuelWinner {
  if (board.length !== 9) return null;
  for (const [a, b, c] of lines) {
    const mark = board[a];
    if (mark && mark === board[b] && mark === board[c]) return mark;
  }
  return board.every(Boolean) ? "draw" : null;
}
export function playDuel(
  board: readonly DuelCell[],
  mark: DuelMark,
  cell: number,
): DuelCell[] | null {
  if (
    board.length !== 9 ||
    !Number.isInteger(cell) ||
    cell < 0 ||
    cell > 8 ||
    board[cell] !== "" ||
    duelWinner(board) ||
    board.some((c) => c !== "" && c !== "X" && c !== "O")
  )
    return null;
  const x = board.filter((c) => c === "X").length,
    o = board.filter((c) => c === "O").length;
  if (!((mark === "X" && x === o) || (mark === "O" && x === o + 1))) return null;
  const next = [...board];
  next[cell] = mark;
  return next;
}
export type DuelMatch = {
  id: string;
  couple_id: string;
  player_x: string;
  player_o: string;
  board: DuelCell[];
  turn: DuelMark;
  winner: DuelWinner;
  revision: number;
  round: number;
  score_x: number;
  score_o: number;
  score_draw: number;
};
export function decodeDuel(value: unknown): DuelMatch | null {
  if (!value || typeof value !== "object") return null;
  const p = value as DuelMatch;
  if (
    ![p.id, p.couple_id, p.player_x, p.player_o].every((v) => typeof v === "string") ||
    !Array.isArray(p.board) ||
    p.board.length !== 9 ||
    p.board.some((c) => c !== "" && c !== "X" && c !== "O") ||
    (p.turn !== "X" && p.turn !== "O") ||
    p.winner !== duelWinner(p.board) ||
    ![p.revision, p.round, p.score_x, p.score_o, p.score_draw].every(
      (v) => Number.isSafeInteger(v) && v >= 0,
    )
  )
    return null;
  return p;
}

/** Couple IDs can remain unchanged when one member leaves and another joins. */
export function duelQueryKey(uid: string, cid: string, partner: string) {
  return ["aurora_duels", uid, cid, partner] as const;
}
export function decodePairDuel(
  value: unknown,
  uid: string,
  cid: string,
  partner: string,
): DuelMatch | null {
  const match = decodeDuel(value);
  if (!match || !uid || !partner || uid === partner || match.couple_id !== cid) return null;
  const expected =
    (match.player_x === uid && match.player_o === partner) ||
    (match.player_o === uid && match.player_x === partner);
  return expected ? match : null;
}
/** Only compare revisions of the same match. Null is important: it means the
 * server no longer grants access to a matching row; never retain a revoked board. */
export function newerDuel(
  previous: DuelMatch | null | undefined,
  next: DuelMatch | null,
): DuelMatch | null {
  if (previous && next && previous.id === next.id && previous.revision > next.revision)
    return previous;
  return next;
}

export type DuelMembership = { coupleId: string; partnerId: string };
export function decodeDuelMembership(value: unknown, uid: string): DuelMembership | null {
  if (!uid || !Array.isArray(value)) return null;
  const rows: { user_id: string; couple_id: string }[] = [];
  for (const row of value) {
    if (
      !row ||
      typeof row !== "object" ||
      typeof row.user_id !== "string" ||
      typeof row.couple_id !== "string" ||
      !row.user_id ||
      !row.couple_id
    )
      return null;
    rows.push({ user_id: row.user_id, couple_id: row.couple_id });
  }
  const mine = rows.filter((row) => row.user_id === uid);
  if (mine.length !== 1) return null;
  const coupleId = mine[0]!.couple_id,
    members = rows.filter((row) => row.couple_id === coupleId);
  const partner = members.find((row) => row.user_id !== uid);
  return members.length === 2 && partner ? { coupleId, partnerId: partner.user_id } : null;
}

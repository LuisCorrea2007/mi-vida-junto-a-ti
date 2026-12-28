import { describe, expect, test } from "bun:test";
import {
  decodeRitualScope,
  ritualHistoryWindow,
  groupRitualHistory,
  ritualMarkRequest,
  ritualCurrentStatus,
  ritualSearchFilter,
} from "./ritual-history";
const me = "11111111-1111-4111-8111-111111111111",
  partner = "22222222-2222-4222-8222-222222222222",
  old = "33333333-3333-4333-8333-333333333333",
  couple = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  ritual = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const row = (user_id: string, period: string, ritual_id = ritual) => ({
  ritual_id,
  user_id,
  period,
});
const scope = { uid: me, coupleId: couple, partnerId: partner };
describe("Rituals shared history", () => {
  test("refuses malformed or stale membership instead of guessing a pair", () => {
    expect(decodeRitualScope([], me)).toEqual({ uid: me, coupleId: null, partnerId: null });
    expect(decodeRitualScope([{ user_id: me, couple_id: couple }], me)).toEqual({
      uid: me,
      coupleId: couple,
      partnerId: null,
    });
    expect(
      decodeRitualScope(
        [
          { user_id: me, couple_id: couple },
          { user_id: partner, couple_id: couple },
        ],
        me,
      ),
    ).toEqual(scope);
    expect(decodeRitualScope([{ user_id: old, couple_id: couple }], me)).toBe(null);
    expect(
      decodeRitualScope(
        [
          { user_id: me, couple_id: couple },
          { user_id: partner, couple_id: couple },
          { user_id: old, couple_id: couple },
        ],
        me,
      ),
    ).toBe(null);
    expect(
      decodeRitualScope(
        [
          { user_id: me, couple_id: couple },
          { user_id: partner, couple_id: "other" },
        ],
        me,
      ),
    ).toBe(null);
  });
  test("bounded inclusive 30-day local calendar window across month/year and leap day", () => {
    expect(ritualHistoryWindow(new Date(2027, 0, 5, 23))).toEqual({
      from: "2026-12-07",
      through: "2027-01-05",
    });
    expect(ritualHistoryWindow(new Date(2028, 2, 1, 12))).toEqual({
      from: "2028-02-01",
      through: "2028-03-01",
    });
  });
  test("groups only exact ritual and current actors, deduplicates marks, excludes invalid/outside dates", () => {
    const data = [
      row(me, "2026-12-28"),
      row(me, "2026-12-28"),
      row(partner, "2026-12-28"),
      row(old, "2026-12-28"),
      row(old, "2026-12-27"),
      row(partner, "2026-12-26"),
      row(me, "2026-11-01"),
      row(me, "2026-02-31"),
      row(me, "2026-12-25", "different"),
    ];
    expect(
      groupRitualHistory(data, ritual, scope, { from: "2026-11-29", through: "2026-12-28" }),
    ).toEqual([
      { period: "2026-12-28", mine: true, partner: true },
      { period: "2026-12-26", mine: false, partner: true },
    ]);
    expect(
      groupRitualHistory(
        data,
        ritual,
        { uid: me, coupleId: null, partnerId: null },
        { from: "2026-11-29", through: "2026-12-28" },
      ),
    ).toEqual([{ period: "2026-12-28", mine: true, partner: false }]);
  });
  test("weekly mark reads Monday; daily mark reads current local date", () => {
    const data = [row(me, "2026-12-21"), row(partner, "2026-12-21"), row(old, "2026-12-27")];
    expect(ritualCurrentStatus(data, ritual, scope, "weekly", new Date(2026, 11, 27))).toEqual({
      period: "2026-12-21",
      mine: true,
      partner: true,
    });
    expect(ritualCurrentStatus(data, ritual, scope, "daily", new Date(2026, 11, 27))).toEqual({
      period: "2026-12-27",
      mine: false,
      partner: false,
    });
  });
  test("explicit idempotent set specifies actor, expected exact pair, owner and cadence", () => {
    const r = { id: ritual, user_id: partner, cadence: "weekly" };
    expect(ritualMarkRequest(r, scope, true, new Date(2026, 11, 27))).toEqual({
      _ritual: ritual,
      _owner: partner,
      _actor: me,
      _couple: couple,
      _partner: partner,
      _cadence: "weekly",
      _period: "2026-12-21",
      _done: true,
    });
    expect(ritualMarkRequest({ ...r, user_id: old }, scope, true, new Date(2026, 11, 27))).toBe(
      null,
    );
    expect(
      ritualMarkRequest(
        r,
        { uid: me, coupleId: null, partnerId: null },
        true,
        new Date(2026, 11, 27),
      ),
    ).toBe(null);
    expect(
      ritualMarkRequest({ ...r, cadence: "monthly" }, scope, true, new Date(2026, 11, 27)),
    ).toBe(null);
  });
});

test("search covers title/details and quotes literal PostgREST delimiters", () => {
  expect(ritualSearchFilter("  ")).toBe(null);
  expect(ritualSearchFilter("café")).toBe('title.ilike."%café%",detail.ilike."%café%"');
  const result = ritualSearchFilter('a,b(_%)"')!;
  expect(result).toContain('title.ilike."%a,b(');
  expect(result).toContain('detail.ilike."%a,b(');
  expect(result).toContain("\\");
});

import { expect, test } from "bun:test";
import {
  rankDateIdeas,
  createDateDraft,
  proposalPayload,
  saveDateProposal,
  createDateAttempt,
  type DateIdea,
} from "./date-ideas";
const item = (patch: Partial<DateIdea>): DateIdea => ({
  id: "x",
  owner: "a",
  name: "Idea",
  source: "recipes",
  preference: "home",
  minutes: null,
  budget: null,
  favorite: false,
  visited: false,
  votes: 0,
  location: "",
  ...patch,
});
const criteria = { preference: "any" as const, minutes: 90, budget: 20 };
test("bounded shortlist ranks known own/partner ideas without claiming unknown cost or time", () => {
  const rows = [
    item({ id: "expensive", source: "wishes", budget: 21 }),
    item({ id: "slow", minutes: 100 }),
    item({ id: "z", owner: "b", source: "watchlist" }),
    item({ id: "favorite", minutes: 30, favorite: true }),
    item({ id: "a", owner: "evil", name: "Not visible" }),
    item({ id: "known", minutes: 30, budget: 10 }),
  ];
  const result = rankDateIdeas(rows, criteria, ["a", "b"]);
  expect(result.map((i) => i.id)).toEqual(["known", "favorite", "z"]);
  expect(result[2]!.budget).toBeNull();
  expect(result[2]!.minutes).toBeNull();
  expect(rankDateIdeas([...rows].reverse(), criteria, ["a", "b"])).toEqual(result);
  expect(rankDateIdeas(rows, { ...criteria, preference: "out" }, ["a", "b"])).toEqual([]);
});
test("shared idea never copies another owner's text, location or identifier into a persistent proposal", () => {
  const own = createDateDraft(
    item({ id: "own", name: "Our pasta", location: "My house" }),
    "a",
    criteria,
    "2026-12-28",
    "uuid",
  );
  const other = createDateDraft(
    item({
      id: "partner",
      owner: "b",
      name: "Secret former partner place",
      location: "Secret address",
    }),
    "a",
    criteria,
    "2026-12-28",
    "uuid",
  );
  expect(own.title).toContain("Our pasta");
  expect(own.location).toBe("My house");
  expect(other.title).toBe("Nuestra próxima cita");
  expect(other.location).toBe("");
  expect(JSON.stringify(other)).not.toContain("Secret");
  expect(JSON.stringify(other)).not.toContain("partner");
  expect(other.description).toContain("Tope elegido");
});
test("calendar payload validates realistic explicit review values, no created expense, no recurrence", () => {
  const draft = createDateDraft(
    item({}),
    "a",
    criteria,
    "2026-12-28",
    "11111111-1111-4111-8111-111111111111",
  );
  const p = proposalPayload({ ...draft, time: "19:30" }, "a", "2026-12-28");
  expect(p).toMatchObject({
    user_id: "a",
    date: "2026-12-28",
    time: "19:30",
    category: "cita",
    is_recurring: false,
    recurrence_rule: null,
    reminder_minutes: null,
  });
  expect(p).not.toHaveProperty("budget");
  expect(() => proposalPayload({ ...draft, date: "2026-02-30" }, "a", "2026-12-28")).toThrow();
  expect(() => proposalPayload({ ...draft, time: "99:99" }, "a", "2026-12-28")).toThrow();
});
test("uncertain write can be verified by same owner and exact proposal, no duplicate or stale scope", async () => {
  const draft = createDateDraft(
    item({}),
    "a",
    criteria,
    "2026-12-28",
    "11111111-1111-4111-8111-111111111111",
  );
  const payload = proposalPayload(draft, "a", "2026-12-28");
  let row: typeof payload | null = null,
    writes = 0,
    valid = true;
  const deps = {
    current: () => valid,
    read: async () => row,
    insert: async () => {
      writes++;
      row = { ...payload };
      throw Error("connection");
    },
  };
  expect(await saveDateProposal(payload, deps)).toBe("verified");
  expect(await saveDateProposal(payload, deps)).toBe("verified");
  expect(writes).toBe(1);
  row = { ...payload, title: "different" };
  await expect(saveDateProposal(payload, deps)).rejects.toThrow();
  valid = false;
  await expect(saveDateProposal(payload, deps)).rejects.toThrow();
  expect(writes).toBe(1);
});
test("invalid filters do not generate a misleading shortlist and zero budget is a real ceiling", () => {
  const rows = [
    item({ id: "zero", budget: 0 }),
    item({ id: "paid", budget: 1 }),
    item({ id: "unknown", budget: null }),
  ];
  expect(rankDateIdeas(rows, { ...criteria, budget: 0 }, ["a"]).map((r) => r.id)).toEqual([
    "zero",
    "unknown",
  ]);
  expect(rankDateIdeas(rows, { ...criteria, budget: -1 }, ["a"])).toEqual([]);
  expect(rankDateIdeas(rows, { ...criteria, minutes: NaN }, ["a"])).toEqual([]);
});
test("scope loss before write or late verification must not repeat an insert", async () => {
  const draft = createDateDraft(
    item({}),
    "a",
    criteria,
    "2026-12-28",
    "11111111-1111-4111-8111-111111111111",
  );
  const payload = proposalPayload(draft, "a", "2026-12-28");
  let valid = true,
    writes = 0;
  await expect(
    saveDateProposal(payload, {
      current: () => valid,
      read: async () => {
        valid = false;
        return null;
      },
      insert: async () => {
        writes++;
      },
    }),
  ).rejects.toThrow();
  expect(writes).toBe(0);
  valid = true;
  await expect(
    saveDateProposal(payload, {
      current: () => valid,
      read: async () => null,
      insert: async () => {
        writes++;
        valid = false;
      },
    }),
  ).rejects.toThrow();
  expect(writes).toBe(1);
});
test("ambiguous recovery freezes exact reviewed payload even if an edited draft is proposed", () => {
  const first = proposalPayload(
    createDateDraft(item({}), "a", criteria, "2026-12-28", "11111111-1111-4111-8111-111111111111"),
    "a",
    "2026-12-28",
  );
  const attempt = createDateAttempt();
  expect(attempt.freeze(first)).toEqual(first);
  expect(
    attempt.freeze({ ...first, id: "22222222-2222-4222-8222-222222222222", title: "changed" }),
  ).toEqual(first);
  expect(attempt.pending()).toBe(true);
  expect(attempt.payload()).toEqual(first);
  attempt.clear();
  expect(attempt.pending()).toBe(false);
  expect(attempt.payload()).toBeNull();
});

import { describe, expect, test } from "bun:test";
import {
  parseScheduledBinding,
  parseScheduledDetail,
  parseScheduledPage,
  parseScheduledReceipt,
  parseScheduledTimeCandidates,
  scheduledScopeKey,
  keepScheduledDraft,
  validCivilMinute,
  validScheduledZone,
  validateTimeSelection,
} from "./scheduled-notes";

const id = "11111111-1111-4111-8111-111111111111";
const recipient = "22222222-2222-4222-8222-222222222222";
const mine = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const theirs = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const couple = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const binding = {
  couple_id: couple,
  owner_member_id: mine,
  recipient_member_id: theirs,
  recipient_id: recipient,
};
const local = "2027-11-07T01:30";
const serverNow = "2027-11-07T07:00:00.123456+00:00";
const original = "2027-11-07T05:30:00+00:00";
const received = {
  id,
  revision: 1,
  title: "Una sorpresa",
  category: "amor",
  release_at: original,
  original_release_at: original,
  local_time: local + ":00",
  zone_name: "America/New_York",
  created_at: "2027-10-01T10:00:00+00:00",
  updated_at: "2027-10-01T10:00:00+00:00",
  status: "available",
  is_owner: false,
};
const page = { server_now: serverNow, items: [received] };

describe("scheduled note contracts", () => {
  test("parses only complete binding tokens and scope changes when either row is regenerated", () => {
    expect(parseScheduledBinding(null)).toBeNull();
    expect(parseScheduledBinding(binding)).toEqual(binding);
    expect(() => parseScheduledBinding({ ...binding, recipient_member_id: mine })).toThrow();
    expect(() => parseScheduledBinding({ ...binding, recipient_id: null })).toThrow();
    const scope = scheduledScopeKey(id, binding);
    expect(scope).not.toEqual(
      scheduledScopeKey(id, { ...binding, recipient_member_id: "ffffffff-ffff-4fff-8fff-ffffffffffff" }),
    );
    expect(scope).not.toEqual(scheduledScopeKey(recipient, binding));
    expect(scope).not.toEqual(scheduledScopeKey(id, null));
  });
  test("draft remains in memory through unverified/offline states; only verified different generation clears", () => {
    expect(keepScheduledDraft(binding,null,false)).toBe(true);
    expect(keepScheduledDraft(binding,{...binding,recipient_member_id:mine},false)).toBe(true);
    expect(keepScheduledDraft(binding,binding,true)).toBe(true);
    expect(keepScheduledDraft(binding,null,true)).toBe(false);
    expect(keepScheduledDraft(binding,{...binding,recipient_member_id:"ffffffff-ffff-4fff-8fff-ffffffffffff"},true)).toBe(false);
  });
  test("validates civil date and minute without local Date normalization", () => {
    for (const civil of ["2028-02-29T12:00", "2027-12-01T00:00", "2027-12-01T23:59"]) {
      expect(validCivilMinute(civil)).toBe(true);
    }
    for (const civil of ["2027-02-29T00:00", "2027-04-31T12:00", "2027-01-01T24:00", "2027-01-01T01:60", "2027-01-01T01:00Z", "2027-1-1T1:0", "0000-01-01T00:00", "Infinity", "2027-01-01T01:00:01"]) {
      expect(validCivilMinute(civil)).toBe(false);
    }
  });
  test("accepts explicit UTC/IANA-style names and rejects offset-only and dangerous invalid names", () => {
    for (const zone of ["UTC", "America/Guayaquil", "America/New_York", "Etc/GMT+5", "Pacific/Kiritimati"]) {
      expect(validScheduledZone(zone)).toBe(true);
    }
    for (const zone of ["EST", "+05:00", "America New York", "posix/UTC", "right/UTC", "SystemV/EST5", "", "America/New_York\n"]) {
      expect(validScheduledZone(zone)).toBe(false);
    }
  });
  test("fold requires explicit choice, roundtrip rejects mismatched instant, changes invalidate preview", () => {
    const candidates = parseScheduledTimeCandidates([
      { instant: "2027-11-07T05:30:00+00:00", offset_minutes: -240 },
      { instant: "2027-11-07T06:30:00+00:00", offset_minutes: -300 },
    ], local);
    expect(candidates).toHaveLength(2);
    expect(() => validateTimeSelection(candidates, { local, zone: "America/New_York" }, { local, zone: "America/New_York" }, "")).toThrow();
    expect(validateTimeSelection(candidates, { local, zone: "America/New_York" }, { local, zone: "America/New_York" }, candidates[1].instant)).toEqual(candidates[1]);
    expect(() => validateTimeSelection(candidates, { local, zone: "America/New_York" }, { local, zone: "America/Guayaquil" }, candidates[1].instant)).toThrow();
    expect(() => validateTimeSelection(candidates, { local, zone: "America/New_York" }, { local: "2027-11-07T01:31", zone: "America/New_York" }, candidates[0].instant)).toThrow();
    expect(parseScheduledTimeCandidates([], local)).toEqual([]);
    expect(() => parseScheduledTimeCandidates([{ instant: original, offset_minutes: -300 }], local)).toThrow();
    expect(() => parseScheduledTimeCandidates([{ instant: original, offset_minutes: -240 }, { instant: original, offset_minutes: -240 }], local)).toThrow();
  });
  test("received list rejects pending, cancelled, link_changed, owner, body or future relative to server", () => {
    expect(parseScheduledPage(page, "received").items).toHaveLength(1);
    for (const extra of [
      { status: "pending" },
      { status: "cancelled" },
      { status: "link_changed" },
      { is_owner: true },
      { content: "must not be returned in summary" },
      { release_at: "2027-11-08T00:00:00Z" },
      { recipient_id: recipient },
      { revision: 0 },
      { title: "" },
    ]) expect(() => parseScheduledPage({ ...page, items: [{ ...received, ...extra }] }, "received")).toThrow();
    const owned = { ...received, status: "link_changed", is_owner: true, recipient_id: recipient };
    expect(parseScheduledPage({ ...page, items: [owned] }, "owned").items[0]).toEqual(owned);
    expect(() => parseScheduledPage(page, "owned")).toThrow();
    expect(() => parseScheduledPage({ ...page, items: [received, received] }, "received")).toThrow();
  });
  test("detail denied or malformed never provides stale payload, mutation receipt must identify durable row", () => {
    expect(parseScheduledDetail(null, "received", id)).toBeNull();
    expect(parseScheduledDetail({ ...received, content: "secreto" }, "received", id)?.content).toBe("secreto");
    expect(() => parseScheduledDetail({ ...received, content: "secreto", status: "link_changed" }, "received", id)).toThrow();
    expect(() => parseScheduledDetail(received, "received", id)).toThrow();
    expect(() => parseScheduledDetail({ ...received, content: "secreto" }, "received", recipient)).toThrow();
    expect(parseScheduledReceipt({ id, revision: 2 })).toEqual({ id, revision: 2 });
    expect(() => parseScheduledReceipt(null)).toThrow();
    expect(() => parseScheduledReceipt({ id, revision: Number.MAX_SAFE_INTEGER+1 })).toThrow();
  });
});

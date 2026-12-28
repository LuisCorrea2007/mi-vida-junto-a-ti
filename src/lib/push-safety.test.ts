import { expect, test } from "bun:test";
import { validatePushEndpoint, expiredPushStatus } from "./push-safety";
test("accepts documented HTTPS browser push services", () => {
  for (const url of [
    "https://fcm.googleapis.com/fcm/send/QA",
    "https://updates.push.services.mozilla.com/wpush/v2/QA",
    "https://web.push.apple.com/QA",
    "https://wns2-sg2p.notify.windows.com/w/?token=QA",
  ])
    expect(validatePushEndpoint(url)).toBe(url);
});
test("rejects untrusted origins, credentials, IPs, spoofed suffixes and nondefault ports", () => {
  for (const url of [
    "http://fcm.googleapis.com/x",
    "https://127.0.0.1/x",
    "https://[::1]/",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilpush.apple.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://foo@fcm.googleapis.com/a",
    "file:///etc/hosts",
    "https://evil.example/redirect",
  ])
    expect(validatePushEndpoint(url)).toBeNull();
});
test("only final expiration responses should remove a push subscription", () => {
  for (const n of [200, 400, 401, 403, 429, 500, 503, 0]) expect(expiredPushStatus(n)).toBe(false);
  expect(expiredPushStatus(404)).toBe(true);
  expect(expiredPushStatus(410)).toBe(true);
});

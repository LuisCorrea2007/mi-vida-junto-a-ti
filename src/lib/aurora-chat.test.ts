import { expect, test } from "bun:test";
import {
  validateChatAttachment,
  chatAttachmentPath,
  sendAttempt,
  type ChatAttempt,
} from "./aurora-chat";

test("media allows supported signatures only and refuses active files/oversize", async () => {
  const jpeg = new File([Uint8Array.of(255, 216, 255, 0)], "private.jpg", { type: "image/jpeg" });
  expect(await validateChatAttachment(jpeg)).toEqual({
    kind: "image",
    mime: "image/jpeg",
    size: 4,
  });
  await expect(
    validateChatAttachment(new File(["<svg/>"], "x.svg", { type: "image/svg+xml" })),
  ).rejects.toThrow();
  await expect(
    validateChatAttachment(new File(["not JPEG"], "x.jpg", { type: "image/jpeg" })),
  ).rejects.toThrow();
  await expect(
    validateChatAttachment(
      new File([new Uint8Array(8 * 1024 * 1024 + 1)], "x.jpg", { type: "image/jpeg" }),
    ),
  ).rejects.toThrow();
});
test("private object path uses generated identifiers and no original filename", () => {
  expect(chatAttachmentPath("user", "attempt")).toBe("user/attempt");
});
test("retry uses same message id; post-save notice only when actually inserted", async () => {
  const attempt: ChatAttempt = { id: "attempt", content: "hola", replyId: null, attachment: null };
  const ids: string[] = [];
  let inserted = false,
    notices = 0;
  const transport = {
    upload: async () => {},
    commit: async (a: ChatAttempt) => {
      ids.push(a.id);
      const first = !inserted;
      inserted = true;
      return first;
    },
    notice: async () => {
      notices++;
    },
  };
  await sendAttempt(attempt, transport);
  await sendAttempt(attempt, transport);
  expect(ids).toEqual(["attempt", "attempt"]);
  expect(notices).toBe(1);
});
test("notification failure does not turn committed message into failed attempt", async () => {
  const a: ChatAttempt = { id: "id", content: "hola", replyId: null, attachment: null };
  await expect(
    sendAttempt(a, {
      upload: async () => {},
      commit: async () => true,
      notice: async () => {
        throw Error("offline");
      },
    }),
  ).resolves.toBe(true);
});

import { expect, it } from "bun:test";
import { MutationObserver, onlineManager } from "@tanstack/react-query";
import { createPrivateQueryClient } from "./query-policy";

it("does not silently hold offline mutations to replay when connection returns; an explicit retry saves once", async () => {
  const previous = onlineManager.isOnline();
  const client = createPrivateQueryClient();
  let attempts = 0,
    writes = 0;
  const observer = new MutationObserver(client, {
    mutationFn: async () => {
      attempts++;
      if (!onlineManager.isOnline()) throw new Error("offline fixture");
      writes++;
      return "saved";
    },
  });
  let pending: Promise<unknown> | undefined;
  try {
    onlineManager.setOnline(false);
    pending = observer.mutate(undefined).catch((error) => error);
    await expect(pending).resolves.toBeInstanceOf(Error);
    expect(observer.getCurrentResult().isPaused).toBe(false);
    expect(writes).toBe(0);
    onlineManager.setOnline(true);
    await client.resumePausedMutations();
    expect(attempts).toBe(1);
    expect(writes).toBe(0);
    expect(await observer.mutate(undefined)).toBe("saved");
    expect(attempts).toBe(2);
    expect(writes).toBe(1);
  } finally {
    onlineManager.setOnline(true);
    await client.resumePausedMutations();
    await pending;
    onlineManager.setOnline(previous);
    client.clear();
  }
});

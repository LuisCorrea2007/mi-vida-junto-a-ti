import { expect, it } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { createAuthRefreshPolicy, searchQueryPolicy } from "./performance-policy";

it("suppresses same identity and token sign-in broadcasts while keeping refresh boundaries", () => {
  const accept = createAuthRefreshPolicy();
  expect(accept("INITIAL_SESSION", "a", "token-a")).toBe(true);
  expect(accept("SIGNED_IN", "a", "token-a")).toBe(false);
  expect(accept("SIGNED_IN", "a", "token-a")).toBe(false);
  expect(accept("TOKEN_REFRESHED", "a", "token-a2")).toBe(false);
  expect(accept("SIGNED_IN", "a", "token-a2")).toBe(true);
  expect(accept("USER_UPDATED", "a", "token-a2")).toBe(true);
  expect(accept("PASSWORD_RECOVERY", "a", "token-a2")).toBe(true);
  expect(accept("SIGNED_IN", "b", "token-b")).toBe(true);
  expect(accept("SIGNED_OUT", null, null)).toBe(true);
  expect(accept("SIGNED_IN", "a", "token-a2")).toBe(true);
});
it("runs initial anonymous cleanup and retains explicit logout before next owner", () => {
  const accept = createAuthRefreshPolicy();
  expect(accept("INITIAL_SESSION", null, null)).toBe(true);
  expect(accept("INITIAL_SESSION", null, null)).toBe(false);
  expect(accept("SIGNED_OUT", null, null)).toBe(true);
  expect(accept("SIGNED_IN", "b", "token-b")).toBe(true);
});
it("search query keys react immediately but network work honors debounce and mode", () => {
  expect(searchQueryPolicy(true, "todo", "", "")).toEqual({key: ["buscar", ""], enabled: true, term:""});
  expect(searchQueryPolicy(true, "todo", "  old ", "old")).toEqual({key: ["buscar","old"], enabled:true,term:"old"});
  expect(searchQueryPolicy(true, "todo", "new", "old")).toEqual({key: ["buscar","new"],enabled:false,term:"new"});
  expect(searchQueryPolicy(true, "todo", "a", "a").enabled).toBe(false);
  expect(searchQueryPolicy(true, "favoritos", "new", "old")).toEqual({key:["buscar",""],enabled:true,term:""});
  expect(searchQueryPolicy(true, "secciones", "new", "old")).toEqual({key:["buscar",null],enabled:false,term:"new"});
  expect(searchQueryPolicy(false, "todo", "new", "new")).toEqual({key:["buscar",null],enabled:false,term:"new"});
});
it("aborts obsolete search immediately on keystroke and closing, with no premature request", async () => {
  const client = new QueryClient();
  const attempts: string[] = [], aborted: string[] = [];
  const opts = (open: boolean, raw: string, debounced: string) => {
    const p = searchQueryPolicy(open, "todo", raw, debounced);
    return {
      queryKey: p.key, enabled: p.enabled, retry: false,
      queryFn: ({signal}: {signal: AbortSignal}) => new Promise<string>((_resolve, reject) => {
        attempts.push(p.term);
        signal.addEventListener("abort", () => { aborted.push(p.term); reject(new Error("aborted")); });
      }),
    };
  };
  const observer = new QueryObserver(client, opts(true,"old","old"));
  const off = observer.subscribe(() => {});
  await Promise.resolve();
  expect(attempts).toEqual(["old"]);
  observer.setOptions(opts(true,"new","old"));
  expect(aborted).toEqual(["old"]);
  expect(attempts).toEqual(["old"]);
  observer.setOptions(opts(true,"new","new"));
  expect(attempts).toEqual(["old","new"]);
  observer.setOptions(opts(false,"new","new"));
  expect(aborted).toEqual(["old","new"]);
  off(); client.clear();
});

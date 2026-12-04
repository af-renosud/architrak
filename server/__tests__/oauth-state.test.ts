import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import session from "express-session";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  exchange: vi.fn(),
  upsert: vi.fn(),
  tokens: vi.fn(),
}));
vi.mock("../env", () => ({
  env: { NODE_ENV: "production", GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret" },
}));
vi.mock("../storage", () => ({
  storage: { upsertUser: mocks.upsert, updateUserGmailTokens: mocks.tokens },
}));
vi.mock("../auth/google-oauth", async (importOriginal) => ({
  ...await importOriginal<typeof import("../auth/google-oauth")>(),
  exchangeCodeForUser: mocks.exchange,
}));

import { registerAuthRoutes } from "../auth/routes";

describe("browser-bound Google OAuth state", () => {
  let server: Server;
  let base: string;
  const store = new session.MemoryStore();
  let failSave = false;
  const originalSet = store.set.bind(store);
  const setSpy = vi.spyOn(store, "set").mockImplementation((sid, value, cb) => {
    if (failSave) return cb?.(new Error("synthetic session store failure"));
    return originalSet(sid, value, cb);
  });

  beforeAll(async () => {
    const app = express();
    app.use(session({
      secret: "synthetic-test-session-secret",
      resave: false, saveUninitialized: false, store,
      cookie: { httpOnly: true, sameSite: "lax" },
    }));
    registerAuthRoutes(app);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    setSpy.mockRestore();
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  });
  beforeEach(() => {
    vi.clearAllMocks();
    failSave = false;
    store.clear();
    mocks.exchange.mockResolvedValue({
      user: { googleId: "test-google-user", email: "operator@renosud.com" },
    });
    mocks.upsert.mockResolvedValue({ id: 42 });
  });

  function request(path: string, cookie?: string) {
    return fetch(`${base}${path}`, {
      redirect: "manual", headers: cookie ? { cookie } : {},
    });
  }
  async function start(path = "/api/auth/login") {
    const response = await request(path);
    expect(response.status).toBe(302);
    const url = new URL(response.headers.get("location")!);
    const cookie = response.headers.get("set-cookie")!.split(";")[0];
    const state = url.searchParams.get("state")!;
    return { url, cookie, state };
  }
  function callback(state: string, cookie?: string, code = "synthetic-code") {
    return request(`/api/auth/callback?${new URLSearchParams({ state, code })}`, cookie);
  }

  it.each(["/api/auth/login", "/api/auth/link-gmail"])("binds %s and rotates the session on success", async (path) => {
    const flow = await start(path);
    expect(flow.url.origin).toBe("https://accounts.google.com");
    expect(flow.state).toMatch(/^[a-f0-9]{64}$/);
    expect(flow.url.searchParams.get("prompt")).toBe(path.endsWith("link-gmail") ? "consent" : "select_account");
    expect(flow.url.searchParams.get("scope")!.includes("gmail.modify")).toBe(path.endsWith("link-gmail"));
    const response = await callback(flow.state, flow.cookie);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.get("set-cookie")!.split(";")[0]).not.toBe(flow.cookie);
    expect(mocks.exchange).toHaveBeenCalledWith("synthetic-code", `${base}/api/auth/callback`);
    expect(mocks.upsert).toHaveBeenCalledOnce();
  });

  it("generates a fresh unpredictable state for every attempt", async () => {
    expect((await start()).state).not.toBe((await start()).state);
  });

  it.each(["absent-session", "other-browser", "mismatch", "missing", "array", "object"])("rejects %s before exchanging or writing", async (kind) => {
    const flow = await start();
    const cookie = kind === "absent-session" ? undefined
      : kind === "other-browser" ? (await start()).cookie : flow.cookie;
    const query = kind === "missing" ? ""
      : kind === "array" ? `&state=${flow.state}&state=${flow.state}`
      : kind === "object" ? `&state[value]=${flow.state}`
      : `&state=${kind === "mismatch" ? "wrong" : flow.state}`;
    const response = await request(`/api/auth/callback?code=attacker-code${query}`, cookie);
    expect(response.status).toBe(400);
    expect(mocks.exchange).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.tokens).not.toHaveBeenCalled();
  });

  it("rejects expired attempts", async () => {
    const flow = await start();
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11 * 60 * 1000);
    try {
      expect((await callback(flow.state, flow.cookie)).status).toBe(400);
      expect(mocks.exchange).not.toHaveBeenCalled();
    } finally { now.mockRestore(); }
  });

  it("consumes state even when Google denies consent", async () => {
    const flow = await start();
    expect((await request(`/api/auth/callback?state=${flow.state}&error=access_denied`, flow.cookie)).status).toBe(400);
    expect((await callback(flow.state, flow.cookie)).status).toBe(400);
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  it("does not allow retrying state after a failed exchange", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.exchange.mockRejectedValueOnce(new Error("synthetic exchange failure"));
    try {
      const flow = await start();
      expect((await callback(flow.state, flow.cookie)).status).toBe(500);
      expect((await callback(flow.state, flow.cookie)).status).toBe(400);
      expect(mocks.exchange).toHaveBeenCalledOnce();
    } finally { log.mockRestore(); }
  });

  it("rejects replay after successful authentication", async () => {
    const flow = await start();
    const success = await callback(flow.state, flow.cookie);
    const authenticatedCookie = success.headers.get("set-cookie")!.split(";")[0];
    expect((await callback(flow.state, authenticatedCookie)).status).toBe(400);
    expect((await callback(flow.state, flow.cookie)).status).toBe(400);
    expect(mocks.exchange).toHaveBeenCalledOnce();
  });

  it("does not redirect to Google when session persistence fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    failSave = true;
    try {
      const response = await request("/api/auth/login");
      expect(response.status).toBe(500);
      expect(response.headers.get("location")).toBeNull();
      expect(mocks.exchange).not.toHaveBeenCalled();
    } finally { failSave = false; log.mockRestore(); }
  });

  it("does not exchange a code if consuming the state cannot be persisted", async () => {
    const flow = await start();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    failSave = true;
    try {
      expect((await callback(flow.state, flow.cookie)).status).toBe(500);
      expect(mocks.exchange).not.toHaveBeenCalled();
      expect(mocks.upsert).not.toHaveBeenCalled();
    } finally { failSave = false; log.mockRestore(); }
  });
});

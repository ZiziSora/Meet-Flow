import { afterEach, describe, expect, it, vi } from "vitest";
import {
  api,
  raw,
  refresh,
  clearSession,
  nameError,
  passwordError,
  setToken,
  ApiError,
} from "./api";
afterEach(() => {
  clearSession();
  vi.unstubAllGlobals();
});
describe("form boundaries", () => {
  it("validates trimmed names and UTF-8 password bytes", () => {
    expect(nameError("  ")).not.toBe("");
    expect(nameError("x".repeat(101))).not.toBe("");
    expect(nameError("  Team  ")).toBe("");
    expect(passwordError("1234567")).not.toBe("");
    expect(passwordError("é".repeat(37))).not.toBe("");
    expect(passwordError("a".repeat(72))).toBe("");
  });
});
describe("HTTP and sessions", () => {
  it("sends bearer credentials and a precise room update body", async () => {
    setToken("access");
    const fetcher = vi
      .fn()
      .mockResolvedValue(Response.json({ id: "room", name: "Renamed" }));
    vi.stubGlobal("fetch", fetcher);
    await api("/api/v1/rooms/room", {
      method: "PATCH",
      body: JSON.stringify({ name: "Renamed" }),
    });
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      credentials: "include",
      method: "PATCH",
      body: '{"name":"Renamed"}',
      headers: {
        Authorization: "Bearer access",
        "Content-Type": "application/json",
      },
    });
  });
  it("refreshes once and retries an expired request", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ message: "Expired" }, { status: 401 }),
      )
      .mockResolvedValueOnce(Response.json({ accessToken: "new-access" }))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal("fetch", fetcher);
    await expect(api("/api/v1/rooms")).resolves.toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls[1][0]).toContain("/auth/refresh");
  });
  it("shares a single in-flight refresh", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(Response.json({ accessToken: "new" }));
    vi.stubGlobal("fetch", fetcher);
    await Promise.all([refresh(), refresh(), refresh()]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("does not retry invalid login and translates service errors", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        Response.json({ message: "Invalid" }, { status: 401 }),
      );
    vi.stubGlobal("fetch", fetcher);
    await expect(
      raw("/api/v1/auth/login", { method: "POST", body: "{}" }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(fetcher).toHaveBeenCalledTimes(1);
    fetcher.mockResolvedValue(
      Response.json({ message: "internal" }, { status: 503 }),
    );
    await expect(api("/api/v1/rooms")).rejects.toThrow(
      "Unable to create a room right now.",
    );
  });
  it("preserves network errors as retryable failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network")));
    await expect(api("/api/v1/rooms")).rejects.toMatchObject({ status: 0 });
  });
});

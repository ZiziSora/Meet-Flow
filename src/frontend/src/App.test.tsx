// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Theme } from "@radix-ui/themes";
import App from "./App";
import { api, raw, refresh } from "./api";
vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  api: vi.fn(),
  raw: vi.fn(),
  refresh: vi.fn(),
  setToken: vi.fn(),
  clearSession: vi.fn(),
}));
const account = {
  id: "a",
  email: "alex@example.com",
  displayName: "Alex",
  avatarUrl: null,
};
const room = {
  id: "abc",
  name: "Design sync",
  code: "abcdef",
  ownerId: "a",
  maxParticipants: 50,
  waitingRoomEnabled: false,
  isLocked: false,
  createdAt: "2026-11-27",
  updatedAt: "2026-11-27",
};
beforeEach(() => {
  vi.mocked(refresh).mockResolvedValue();
  vi.mocked(api).mockImplementation(
    async <T,>(path: string): Promise<T> =>
      (path.endsWith("/current")
        ? null
        : path.endsWith("/me")
          ? account
          : path === "/api/v1/rooms"
            ? [room]
            : room) as T,
  );
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function mount(path: string) {
  render(
    <Theme>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </Theme>,
  );
}
describe("workspace flows", () => {
  it("shows real rooms and filters without inventing data", async () => {
    mount("/rooms");
    await screen.findByRole("heading", { name: "Design sync" });
    fireEvent.change(screen.getByRole("textbox", { name: "Search rooms" }), {
      target: { value: "missing" },
    });
    expect(screen.getByText("No matching rooms")).toBeTruthy();
  });
  it("renames through the owned-room endpoint", async () => {
    mount("/rooms/abc");
    await screen.findByRole("heading", { name: "Design sync" });
    fireEvent.click(screen.getByRole("button", { name: /Rename room/ }));
    const name = await screen.findByRole("textbox", { name: "Room name" });
    fireEvent.change(name, { target: { value: "  New name  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/v1/rooms/abc", {
        method: "PATCH",
        body: '{"name":"New name"}',
      }),
    );
  });
  it("shows the real session entry without claiming media is connected", async () => {
    mount("/rooms/abc");
    expect(
      await screen.findByRole("button", { name: "Start meeting" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Session management only. Audio and video are not connected.",
      ),
    ).toBeTruthy();
    expect(vi.mocked(api).mock.calls.every(([, init]) => !init?.method)).toBe(
      true,
    );
  });
  it("exposes a clearly labeled interactive preview without media calls", async () => {
    mount("/preview/meeting");
    await screen.findByText("No real call is connected", { exact: false });
    fireEvent.click(await screen.findByRole("button", { name: "People" }));
    expect(await screen.findByRole("heading", { name: "People" })).toBeTruthy();
    expect(screen.getAllByText("Riley Adams").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Close panel" }));
    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    expect(screen.getByRole("button", { name: "Unmute" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(
      await screen.findByRole("heading", { name: "That's a wrap." }),
    ).toBeTruthy();
    expect(
      vi.mocked(api).mock.calls.every(([path]) => path === "/api/v1/auth/me"),
    ).toBe(true);
  });
  it("submits login without adding frontend-only fields", async () => {
    vi.mocked(refresh).mockRejectedValueOnce(
      new (await import("./api")).ApiError(401, "Expired"),
    );
    vi.mocked(raw).mockResolvedValue({ user: account, accessToken: "token" });
    mount("/login");
    fireEvent.change(
      await screen.findByRole("textbox", { name: "Email address" }),
      { target: { value: "alex@example.com" } },
    );
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() =>
      expect(raw).toHaveBeenCalledWith("/api/v1/auth/login", {
        method: "POST",
        body: '{"email":"alex@example.com","password":"password123"}',
      }),
    );
  });
});

describe("Studio meeting layouts", () => {
  it("pins a participant and preserves controls across layout changes", async () => {
    mount("/preview/meeting");
    await screen.findByRole("button", { name: "Focus" });
    expect(screen.getByText(/Pinned.*Sample video/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pin Taylor Brooks" }));
    expect(screen.getByRole("heading", { name: "Taylor Brooks" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    fireEvent.click(screen.getByRole("button", { name: "Gallery" }));
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Unmute" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByRole("button", { name: "Pin Riley Adams" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Focus" }));
    expect(screen.getByRole("heading", { name: "Taylor Brooks" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Share screen" }));
    expect(screen.getByText(/No screen is being captured/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Chat" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
      target: { value: "Keep this message" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    fireEvent.click(screen.getByRole("button", { name: "Gallery" }));
    expect(screen.getByText("Keep this message")).toBeTruthy();
  });
  it("uses four-person gallery pages on mobile", async () => {
    Object.defineProperty(window, "innerWidth", {
      value: 375,
      configurable: true,
    });
    mount("/preview/meeting");
    fireEvent.click(await screen.findByRole("button", { name: "Gallery" }));
    expect(screen.getByText("Page 1 of 3")).toBeTruthy();
    Object.defineProperty(window, "innerWidth", {
      value: 1024,
      configurable: true,
    });
  });
  it("provides horizontal navigation without the former banner", async () => {
    mount("/rooms");
    await screen.findByRole("heading", { name: "Your rooms" });
    expect(
      screen.getByRole("navigation", { name: "Main navigation" }),
    ).toBeTruthy();
    expect(screen.queryByText("Your place to connect.")).toBeNull();
    expect(screen.getByText("Open room")).toBeTruthy();
  });
});

describe("real session management", () => {
  const session = {
    id: "session",
    roomId: "abc",
    hostId: "a",
    status: "ACTIVE",
    stateVersion: 4,
    startedAt: "2026-11-28T00:00:00Z",
    endedAt: null,
    room: { id: "abc", name: "Design sync", code: "abcdef", ownerId: "a" },
    host: { id: "a", displayName: "Alex" },
    participations: [
      { userId: "a", role: "HOST", user: { id: "a", displayName: "Alex" } },
      {
        userId: "b",
        role: "PARTICIPANT",
        user: { id: "b", displayName: "Jamie" },
      },
    ],
    permissions: {
      canJoin: false,
      canLeave: true,
      canTransferHost: true,
      canEnd: true,
      leaveEffect: "END",
    },
  };
  it("submits the displayed version and target when transferring host", async () => {
    vi.mocked(api).mockImplementation(
      async <T,>(path: string) =>
        (path.endsWith("/me") ? account : session) as T,
    );
    mount("/meetings/session");
    fireEvent.click(await screen.findByRole("button", { name: "Make host" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/v1/meeting-sessions/session/host",
        {
          method: "POST",
          body: '{"expectedStateVersion":4,"targetUserId":"b"}',
        },
      ),
    );
  });
  it("requires confirmation and disables final session actions after ending", async () => {
    vi.mocked(api).mockImplementation(
      async <T,>(path: string) =>
        (path.endsWith("/me")
          ? account
          : path.endsWith("/end")
            ? {
                ...session,
                status: "ENDED",
                participations: [],
                permissions: {
                  canJoin: false,
                  canLeave: false,
                  canTransferHost: false,
                  canEnd: false,
                },
              }
            : session) as T,
    );
    mount("/meetings/session");
    fireEvent.click(await screen.findByRole("button", { name: "End session" }));
    expect(
      screen.getByText(
        "This closes the session for everyone. This cannot be undone.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await screen.findByText("ENDED");
    expect(screen.queryByRole("button", { name: "Leave session" })).toBeNull();
  });
});

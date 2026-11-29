export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
}
export interface Room {
  id: string;
  name: string;
  code: string;
  ownerId: string;
  maxParticipants: number;
  waitingRoomEnabled: boolean;
  isLocked: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface AuthResponse {
  user?: User;
  accessToken: string;
  expiresIn: number;
}
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const base = import.meta.env.VITE_API_BASE_URL || "http://localhost:3000";
let token = "";
let refreshedAt = 0;
let pending: Promise<void> | null = null;
const channel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("meetflow-auth")
    : null;
channel?.addEventListener("message", ({ data }) => {
  if (data.type === "token") {
    token = data.token;
    refreshedAt = data.at;
  }
  if (data.type === "logout") {
    clearSession(false);
    window.dispatchEvent(new Event("session-ended"));
  }
});
export function setToken(value: string) {
  token = value;
  refreshedAt = Date.now();
  channel?.postMessage({ type: "token", token, at: refreshedAt });
}
export function clearSession(broadcast = true) {
  token = "";
  refreshedAt = 0;
  if (broadcast) channel?.postMessage({ type: "logout" });
}
export async function raw<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(base + path, {
      ...init,
      credentials: "include",
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError(
      0,
      "Unable to connect. Check your connection and try again.",
    );
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    let message =
      typeof data.message === "string"
        ? data.message
        : "Please check the information and try again.";
    if (response.status === 503 && path === "/api/v1/rooms")
      message = "Unable to create a room right now. Please try again.";
    if (response.status >= 500 && response.status !== 503)
      message = "Something went wrong. Please try again.";
    if (response.status === 403)
      message = "This request is not allowed. Check your app configuration.";
    throw new ApiError(response.status, message);
  }
  return data as T;
}
export function refresh(): Promise<void> {
  if (pending) return pending;
  const started = Date.now();
  const work = async () => {
    // Another tab may have rotated the cookie while this one waited.
    if (token && refreshedAt >= started) return;
    const result = await raw<AuthResponse>("/api/v1/auth/refresh", {
      method: "POST",
    });
    setToken(result.accessToken);
  };
  pending = (
    navigator.locks ? navigator.locks.request("meetflow-refresh", work) : work()
  ).finally(() => {
    pending = null;
  });
  return pending;
}
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await raw<T>(path, init);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    try {
      await refresh();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        clearSession();
        window.dispatchEvent(new Event("session-ended"));
      }
      throw failure;
    }
    try {
      return await raw<T>(path, init);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        clearSession();
        window.dispatchEvent(new Event("session-ended"));
      }
      throw failure;
    }
  }
}
export function nameError(name: string) {
  return !name.trim() || name.trim().length > 100
    ? "Use a name between 1 and 100 characters."
    : "";
}
export function passwordError(value: string) {
  return value.length < 8 || new TextEncoder().encode(value).length > 72
    ? "Use at least 8 characters and no more than 72 UTF-8 bytes."
    : "";
}

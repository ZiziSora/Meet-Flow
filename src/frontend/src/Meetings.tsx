import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button, Dialog, TextField } from "@radix-ui/themes";
import { api, ApiError } from "./api";
import { Notice } from "./components/Notice";
export interface Session {
  id: string;
  roomId: string;
  hostId: string;
  status: string;
  stateVersion: number;
  startedAt: string | null;
  endedAt: string | null;
  room: { id: string; name: string; code: string; ownerId: string };
  host: { id: string; displayName: string };
  participations: {
    userId: string;
    role: string;
    user: { id: string; displayName: string };
  }[];
  permissions: {
    canJoin: boolean;
    canLeave: boolean;
    leaveEffect: "CONTINUE" | "END" | "RETURN_HOST";
    canTransferHost: boolean;
    canEnd: boolean;
  };
}
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Please try again.";
export function JoinSession() {
  const [open, setOpen] = useState(false),
    [code, setCode] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const nav = useNavigate();
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!busy) setOpen(v);
      }}
    >
      <Dialog.Trigger>
        <Button variant="soft">Join meeting</Button>
      </Dialog.Trigger>
      <Dialog.Content maxWidth="420px">
        <Dialog.Title>Join a session</Dialog.Title>
        <Dialog.Description>
          Enter a room code. Audio and video are not connected yet.
        </Dialog.Description>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            try {
              const s = await api<Session>("/api/v1/meeting-sessions/join", {
                method: "POST",
                body: JSON.stringify({ roomCode: code }),
              });
              setOpen(false);
              nav("/meetings/" + s.id);
            } catch (e) {
              setError(errorText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Room code
            <TextField.Root
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              maxLength={32}
            />
          </label>
          {error && <Notice>{error}</Notice>}
          <Button disabled={busy} type="submit">
            {busy ? "Joining..." : "Join session"}
          </Button>
        </form>
      </Dialog.Content>
    </Dialog.Root>
  );
}
export function SessionEntry({ roomId }: { roomId: string }) {
  const [current, setCurrent] = useState<Session | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const nav = useNavigate();
  const readSequence = useRef(0);
  async function load() {
    const sequence = ++readSequence.current;
    try {
      const result = await api<Session | null>(
        "/api/v1/rooms/" + roomId + "/sessions/current",
      );
      if (sequence !== readSequence.current) return;
      setCurrent(result);
      setError("");
    } catch (e) {
      if (sequence === readSequence.current) setError(errorText(e));
    } finally {
      if (sequence === readSequence.current) setLoading(false);
    }
  }
  useEffect(() => {
    setLoading(true);
    void load();
    const focus = () => void load();
    window.addEventListener("focus", focus);
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 5000);
    return () => {
      readSequence.current++;
      clearInterval(t);
      window.removeEventListener("focus", focus);
    };
  }, [roomId]);
  return (
    <section>
      <p className="muted">
        Session management only. Audio and video are not connected.
      </p>
      {error && <Notice>{error}</Notice>}
      {loading ? (
        <p role="status">Loading session...</p>
      ) : current ? (
        <Link to={"/meetings/" + current.id}>
          <Button>View current session</Button>
        </Link>
      ) : (
        <Button
          disabled={busy || !!error}
          onClick={async () => {
            readSequence.current++;
            setBusy(true);
            try {
              const s = await api<Session>(
                "/api/v1/rooms/" + roomId + "/sessions",
                { method: "POST" },
              );
              nav("/meetings/" + s.id);
            } catch (e) {
              setError(errorText(e));
              await load();
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Starting..." : "Start meeting"}
        </Button>
      )}
      {error && (
        <Button variant="soft" onClick={() => void load()}>
          Retry session lookup
        </Button>
      )}
    </section>
  );
}
export default function Meeting() {
  const { id } = useParams();
  const nav = useNavigate();
  const [session, setSession] = useState<Session | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState<{
      action: "leave" | "end" | "host";
      target?: string;
      version: number;
    } | null>(null),
    [seconds, setSeconds] = useState(0);
  const latest = useRef<Session | null>(null),
    generation = useRef(0);
  function accept(s: Session) {
    if (s.id !== id) return;
    if (
      latest.current &&
      latest.current.id === s.id &&
      latest.current.stateVersion > s.stateVersion
    )
      return;
    latest.current = s;
    setSession(s);
  }
  async function load() {
    const g = generation.current;
    try {
      const s = await api<Session>("/api/v1/meeting-sessions/" + id);
      if (g === generation.current) accept(s);
    } catch (e) {
      if (g === generation.current) setError(errorText(e));
    }
  }
  useEffect(() => {
    latest.current = null;
    setSession(null);
    generation.current++;
    void load();
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 5000);
    const focus = () => void load();
    window.addEventListener("focus", focus);
    return () => {
      clearInterval(t);
      generation.current++;
      window.removeEventListener("focus", focus);
    };
  }, [id]);
  useEffect(() => {
    const t = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  async function act() {
    if (!confirm || !session) return;
    setBusy(true);
    setError("");
    generation.current++;
    try {
      const s = await api<Session>(
        "/api/v1/meeting-sessions/" + id + "/" + confirm.action,
        {
          method: "POST",
          body: JSON.stringify({
            expectedStateVersion: confirm.version,
            ...(confirm.target ? { targetUserId: confirm.target } : {}),
          }),
        },
      );
      accept(s);
      setConfirm(null);
      if (confirm.action === "leave") nav("/rooms/" + s.roomId);
    } catch (e) {
      setConfirm(null);
      setError(
        e instanceof ApiError && e.status === 409
          ? "Session changed. Review the updated information and confirm again."
          : errorText(e),
      );
      await load();
    } finally {
      setBusy(false);
    }
  }
  if (!session)
    return (
      <main className="page">
        {error ? (
          <>
            <Notice>{error}</Notice>
            <Button onClick={() => void load()}>Retry</Button>
            <Link to="/rooms">Back to rooms</Link>
          </>
        ) : (
          <p role="status">Loading session...</p>
        )}
      </main>
    );
  const s = session,
    active = s.status === "ACTIVE";
  const elapsed = s.startedAt
    ? Math.max(0, Math.floor((Date.now() - Date.parse(s.startedAt)) / 1000))
    : 0;
  const terminal = ["ENDED", "CANCELLED", "FAILED"].includes(s.status);
  return (
    <main className="page" data-clock={seconds}>
      <Link to={"/rooms/" + s.roomId}>Rooms / {s.room.name}</Link>
      <div className="page-heading mt-6">
        <div>
          <h1>{s.room.name}</h1>
          <p>Session management only. Audio and video are not connected.</p>
        </div>
        <strong role="status">{s.status}</strong>
      </div>
      {error && <Notice>{error}</Notice>}
      <section className="account-card mb-6">
        <h2>Session details</h2>
        <p>Host: {s.host.displayName}</p>
        <p>
          Session ID: <code className="break-all">{s.id}</code>
        </p>
        <p>
          Started:{" "}
          {s.startedAt ? new Date(s.startedAt).toLocaleString() : "Not started"}
        </p>
        {active && (
          <p>
            Elapsed: {Math.floor(elapsed / 60)}m {elapsed % 60}s
          </p>
        )}
        {s.endedAt && <p>Ended: {new Date(s.endedAt).toLocaleString()}</p>}
      </section>
      <section className="settings-card">
        <h2>People ({s.participations.length})</h2>
        {s.participations.map((p) => (
          <div
            className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 py-4"
            key={p.userId}
          >
            <span>
              {p.user.displayName}{" "}
              {p.userId === s.room.ownerId ? "(Room owner)" : ""}{" "}
              {p.role === "HOST" ? "(Host)" : ""}
            </span>
            {s.permissions.canTransferHost && p.userId !== s.hostId && (
              <Button
                variant="soft"
                disabled={busy}
                onClick={() =>
                  setConfirm({
                    action: "host",
                    target: p.userId,
                    version: s.stateVersion,
                  })
                }
              >
                Make host
              </Button>
            )}
          </div>
        ))}
        <div className="flex flex-wrap gap-3 mt-6">
          {active && s.permissions.canJoin && (
            <Button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  accept(
                    await api<Session>("/api/v1/meeting-sessions/join", {
                      method: "POST",
                      body: JSON.stringify({ roomCode: s.room.code }),
                    }),
                  );
                  setError("");
                } catch (e) {
                  setError(errorText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Join session
            </Button>
          )}
          {s.permissions.canLeave && (
            <Button
              variant="soft"
              disabled={busy}
              onClick={() =>
                setConfirm({ action: "leave", version: s.stateVersion })
              }
            >
              Leave session
            </Button>
          )}
          {s.permissions.canEnd && (
            <Button
              color="red"
              disabled={busy}
              onClick={() =>
                setConfirm({ action: "end", version: s.stateVersion })
              }
            >
              {s.status === "STARTING"
                ? "Cancel startup"
                : s.status === "ENDING"
                  ? "Retry ending"
                  : "End session"}
            </Button>
          )}
          {terminal && <Link to={"/rooms/" + s.roomId}>Back to room</Link>}
        </div>
      </section>
      <Dialog.Root
        open={!!confirm}
        onOpenChange={(v) => {
          if (!v && !busy) setConfirm(null);
        }}
      >
        <Dialog.Content maxWidth="480px">
          <Dialog.Title>
            {confirm?.action === "host"
              ? "Transfer host"
              : confirm?.action === "leave"
                ? "Leave session?"
                : "End session?"}
          </Dialog.Title>
          <Dialog.Description>
            {confirm?.action === "leave"
              ? s.permissions.leaveEffect === "END"
                ? "Leaving ends this session for everyone."
                : s.permissions.leaveEffect === "RETURN_HOST"
                  ? "Host control returns to the room owner. The session continues."
                  : "You will leave. The session will continue."
              : confirm?.action === "host"
                ? "Host control will be given to the selected participant."
                : "This closes the session for everyone. This cannot be undone."}
          </Dialog.Description>
          <div className="dialog-actions">
            <Dialog.Close>
              <Button variant="soft" disabled={busy}>
                Cancel
              </Button>
            </Dialog.Close>
            <Button disabled={busy} onClick={() => void act()}>
              {busy ? "Saving..." : "Confirm"}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Root>
    </main>
  );
}

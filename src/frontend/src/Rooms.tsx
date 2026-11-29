import { SessionEntry, JoinSession } from "./Meetings";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useLocation } from "react-router-dom";
import { Button, Dialog, DropdownMenu, TextField } from "@radix-ui/themes";
import {
  VideoCamera,
  Plus,
  MagnifyingGlass,
  Copy,
  PencilSimple,
  Check,
} from "@phosphor-icons/react";
import { api, ApiError, nameError, type Room } from "./api";
import { Notice } from "./components/Notice";
const message = (e: unknown) =>
  e instanceof Error ? e.message : "Something went wrong. Please try again.";
const date = (value: string) =>
  new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
function RoomForm({
  room,
  onSaved,
}: {
  room?: Room;
  onSaved: (r: Room) => void;
}) {
  const [open, setOpen] = useState(false),
    [name, setName] = useState(room?.name || ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save(e: FormEvent) {
    e.preventDefault();
    const invalid = nameError(name);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api<Room>(
        "/api/v1/rooms" + (room ? "/" + room.id : ""),
        {
          method: room ? "PATCH" : "POST",
          body: JSON.stringify({ name: name.trim() }),
        },
      );
      onSaved(result);
      setOpen(false);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!busy) {
          setOpen(v);
          setName(room?.name || "");
          setError("");
        }
      }}
    >
      <Dialog.Trigger>
        <Button size="3" variant={room ? "soft" : "solid"}>
          {room ? <PencilSimple /> : <Plus />}
          {room ? "Rename room" : "Create room"}
        </Button>
      </Dialog.Trigger>
      <Dialog.Content maxWidth="460px">
        <Dialog.Title>
          {room ? "A fresh name. Same room." : "Make room for a conversation."}
        </Dialog.Title>
        <Dialog.Description>
          {room
            ? "Update the name. Your room code stays the same."
            : "Give your room a name your people will recognize."}
        </Dialog.Description>
        <form onSubmit={save}>
          <label>
            Room name
            <TextField.Root
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              required
              autoFocus
              aria-invalid={!!error}
              aria-describedby="room-error"
              placeholder="e.g. Monday catch-up"
            />
          </label>
          <small>{name.length}/100 characters</small>
          {error && (
            <div id="room-error">
              <Notice>{error}</Notice>
            </div>
          )}
          <div className="dialog-actions flex justify-end gap-3">
            <Dialog.Close>
              <Button color="gray" variant="soft" disabled={busy}>
                Cancel
              </Button>
            </Dialog.Close>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : room ? "Save changes" : "Create room"}
            </Button>
          </div>
        </form>
      </Dialog.Content>
    </Dialog.Root>
  );
}
export function Rooms() {
  const [rooms, setRooms] = useState<Room[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [search, setSearch] = useState("");
  const navigate = useNavigate();
  async function load() {
    setLoading(true);
    setError("");
    try {
      setRooms(await api<Room[]>("/api/v1/rooms"));
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const shown = rooms.filter((r) =>
    (r.name + " " + r.code).toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <main className="page mx-auto w-full">
      <div className="page-heading flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div>
          <span className="eyebrow">YOUR WORKSPACE</span>
          <h1>Your rooms</h1>
          <p className="muted">
            Spaces for your team, your projects, your next idea.
          </p>
        </div>
        <RoomForm
          onSaved={(r) =>
            navigate("/rooms/" + r.id, { state: { created: true } })
          }
        />
      </div>
      <div className="list-heading flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="search-actions">
          <JoinSession />
        </div>
        <TextField.Root
          placeholder="Search rooms"
          aria-label="Search rooms"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        >
          <TextField.Slot>
            <MagnifyingGlass />
          </TextField.Slot>
        </TextField.Root>
      </div>
      {loading ? (
        <div className="empty" role="status">
          Loading your rooms…
        </div>
      ) : error ? (
        <div className="empty">
          <Notice>{error}</Notice>
          <Button onClick={() => void load()}>Try again</Button>
        </div>
      ) : !shown.length ? (
        <div className="empty">
          <div className="empty-icon">
            <VideoCamera size={32} />
          </div>
          <h2>{search ? "No matching rooms" : "No rooms yet"}</h2>
          <p>
            {search
              ? "Try another name or room code."
              : "Your next conversation starts with a room."}
          </p>
          {!search && <RoomForm onSaved={(r) => navigate("/rooms/" + r.id)} />}
        </div>
      ) : (
        <section className="room-list grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((r) => (
            <Link className="room-row" key={r.id} to={"/rooms/" + r.id}>
              <RoomIdentity room={r} />
              <div className="room-info">
                <h3>{r.name}</h3>
                <span className="code">{r.code}</span>
              </div>
              <span className="room-date">Created {date(r.createdAt)}</span>
              <span className="view-link">Open room</span>
            </Link>
          ))}
        </section>
      )}
      <p className="page-foot mt-6">
        Your rooms stay here, ready for your next conversation.
      </p>
    </main>
  );
}
export function RoomDetail() {
  const { id } = useParams();
  const location = useLocation();
  const [room, setRoom] = useState<Room | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [toast, setToast] = useState(location.state?.created ? "Room created" : "");
  async function load() {
    setLoading(true);
    setError("");
    try {
      setRoom(await api<Room>("/api/v1/rooms/" + id));
    } catch (e) {
      setError(
        e instanceof ApiError && (e.status === 404 || e.status === 400)
          ? "Room not found"
          : message(e),
      );
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [id]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <main className="page mx-auto w-full">
      <Link className="back-link" to="/rooms">
        My rooms / Room details
      </Link>
      {loading ? (
        <p role="status">Loading room…</p>
      ) : error ? (
        <div className="empty">
          <h1>{error}</h1>
          <Link to="/rooms">Back to my rooms</Link>
          {error !== "Room not found" && (
            <Button onClick={() => void load()}>Try again</Button>
          )}
        </div>
      ) : (
        room && (
          <>
            <div className="page-heading flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
              <div>
                <span className="eyebrow">YOUR ROOM</span>
                <h1>{room.name}</h1>
                <p className="muted">
                  Created {date(room.createdAt)} · Owned by you
                </p>
              </div>
              <RoomForm
                room={room}
                onSaved={(r) => {
                  setRoom(r);
                  setToast("Room renamed");
                }}
              />
            </div>
            {toast && (
              <div className="success" role="status">
                <Check />
                {toast}
              </div>
            )}
            <section className="detail-grid grid grid-cols-1 gap-6">
              <div className="detail-main">
                <RoomIdentity room={room} />
                <h2>Your room, ready for what comes next.</h2>
                <p className="muted">
                  Your room is ready. Live meetings are coming soon.
                </p>
                <SessionEntry roomId={room.id} />
                <div className="code-block">
                  <span>ROOM CODE</span>
                  <code>{room.code}</code>
                  <Button
                    variant="soft"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(room.code);
                        setToast("Room code copied");
                      } catch {
                        setToast(
                          "Unable to copy. Select the code and copy it manually.",
                        );
                      }
                    }}
                  >
                    <Copy />
                    Copy code
                  </Button>
                </div>
              </div>
              <aside className="settings-card">
                <h2>Room details</h2>
                <dl>
                  <div>
                    <dt>Capacity</dt>
                    <dd>{room.maxParticipants} people</dd>
                  </div>
                  <div>
                    <dt>Waiting room</dt>
                    <dd>{room.waitingRoomEnabled ? "Enabled" : "Off"}</dd>
                  </div>
                  <div>
                    <dt>Room lock</dt>
                    <dd>{room.isLocked ? "Locked" : "Unlocked"}</dd>
                  </div>
                </dl>
                <p className="muted">Settings are read-only for now.</p>
                <MoreActions />
              </aside>
            </section>
          </>
        )
      )}
    </main>
  );
}

function RoomIdentity({ room }: { room: Room }) {
  const colors = ["fern", "sand", "lilac", "rose"];
  const hash = [...room.id].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  const initials = room.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span
      className={"room-identity " + colors[hash % colors.length]}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
function MoreActions() {
  const [selected, setSelected] = useState("");
  return (
    <Dialog.Root
      open={!!selected}
      onOpenChange={(v) => {
        if (!v) setSelected("");
      }}
    >
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          <Button color="gray" variant="soft">
            More actions
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content>
          {["Settings", "Schedule", "Delete"].map((label) => (
            <DropdownMenu.Item key={label} onSelect={() => setSelected(label)}>
              {label}
              <span className="soon">Coming soon</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      <Dialog.Content maxWidth="420px">
        <Dialog.Title>{selected}</Dialog.Title>
        <Dialog.Description>
          This feature is on its way. No changes have been made to your room.
        </Dialog.Description>
        <div className="dialog-actions">
          <Dialog.Close>
            <Button>Got it</Button>
          </Dialog.Close>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
}

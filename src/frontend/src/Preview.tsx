import { useEffect, useState, type ReactNode } from "react";
import { Navigate, Route, Routes, Link, useNavigate } from "react-router-dom";
import { Button, Dialog, TextField, Tooltip } from "@radix-ui/themes";
import {
  VideoCamera,
  Microphone,
  MicrophoneSlash,
  VideoCameraSlash,
  Monitor,
  Users,
  ChatCircle,
  PhoneDisconnect,
  X,
} from "@phosphor-icons/react";
import { Notice } from "./components/Notice";
const people = [
  "Alex Morgan",
  "Jamie Chen",
  "Taylor Brooks",
  "Sam Rivera",
  "Jordan Lee",
  "Casey Kim",
  "Robin Park",
  "Drew Patel",
  "Morgan Reed",
  "Avery Stone",
  "Quinn Davis",
  "Riley Adams",
];
export default function Preview() {
  const navigate = useNavigate(),
    [mic, setMic] = useState(true),
    [camera, setCamera] = useState(true),
    [sharing, setSharing] = useState(false),
    [panel, setPanel] = useState(""),
    [page, setPage] = useState(0),
    [host, setHost] = useState(false),
    [scenario, setScenario] = useState("Connected"),
    [ended, setEnded] = useState(false),
    [code, setCode] = useState(""),
    [joinError, setJoinError] = useState(""),
    [messages, setMessages] = useState<string[]>([]),
    [draft, setDraft] = useState(""),
    [mobile, setMobile] = useState(window.innerWidth < 768);
  useEffect(() => {
    const resize = () => {
      setMobile(window.innerWidth < 768);
      setPage(0);
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (ended || scenario !== "Connected") return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [ended, scenario]);
  const [layout, setLayout] = useState<"focus" | "gallery">("focus");
  const [pinned, setPinned] = useState("Jamie Chen");
  const size = mobile ? 4 : 9;
  function Control({
    label,
    active = false,
    onClick,
    children,
  }: {
    label: string;
    active?: boolean;
    onClick: () => void;
    children: ReactNode;
  }) {
    return (
      <Tooltip content={label}>
        <button
          className={"call-button " + (active ? "active" : "")}
          aria-label={label}
          aria-pressed={active}
          onClick={onClick}
        >
          {children}
          <span>{label}</span>
        </button>
      </Tooltip>
    );
  }
  const banner = (
    <div className="preview-banner">
      <span>
        <strong>PREVIEW</strong> No real call is connected
      </span>
      <Link to="/rooms">Back to my rooms</Link>
    </div>
  );
  return (
    <div className="preview-wrap">
      {banner}
      <Routes>
        <Route
          index
          element={
            <main className="page mx-auto w-full">
              <span className="eyebrow">A LOOK AHEAD</span>
              <h1>Meetings, made human.</h1>
              <p className="muted">
                Explore the experience. No camera access, no real calls.
              </p>
              <section className="preview-intro">
                <div className="preview-intro-icon">
                  <VideoCamera size={64} />
                </div>
                <h2>Take a seat at the table.</h2>
                <p>Try a sample room with camera controls, people and chat.</p>
                <Button size="3" onClick={() => navigate("/preview/join")}>
                  Explore meeting preview
                </Button>
              </section>
            </main>
          }
        />
        <Route
          path="join"
          element={
            <main className="page narrow">
              <h1>Find your conversation.</h1>
              <p className="muted">
                Use the sample code HELLO or try the sample meeting.
              </p>
              <form
                className="account-card"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (code.trim().toUpperCase() !== "HELLO") {
                    setJoinError("Use HELLO to explore the sample meeting.");
                    return;
                  }
                  navigate("/preview/prejoin");
                }}
              >
                <label>
                  Sample meeting code
                  <TextField.Root
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="HELLO"
                    required
                  />
                </label>
                {joinError && <Notice>{joinError}</Notice>}
                <Button type="submit">Continue to preview</Button>
                <Button
                  type="button"
                  variant="soft"
                  onClick={() => navigate("/preview/prejoin")}
                >
                  Try sample meeting
                </Button>
              </form>
            </main>
          }
        />
        <Route
          path="prejoin"
          element={
            <main className="page mx-auto w-full">
              <div className="page-heading flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                <div>
                  <span className="eyebrow">SAMPLE MEETING</span>
                  <h1>A quick check before you join.</h1>
                  <p className="muted">
                    All controls are simulated. Your devices will stay off.
                  </p>
                </div>
              </div>
              <div className="prejoin-grid grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr]">
                <div className="prejoin-camera">
                  <span className="video-avatar">
                    {camera ? "AM" : <VideoCameraSlash size={50} />}
                  </span>
                  <p>{camera ? "Sample camera preview" : "Camera off"}</p>
                  <div
                    className="call-controls"
                    role="group"
                    aria-label="Meeting controls"
                  >
                    <Control
                      label={mic ? "Mute" : "Unmute"}
                      active={!mic}
                      onClick={() => setMic(!mic)}
                    >
                      {mic ? <Microphone /> : <MicrophoneSlash />}
                    </Control>
                    <Control
                      label={camera ? "Camera off" : "Camera on"}
                      active={!camera}
                      onClick={() => setCamera(!camera)}
                    >
                      {camera ? <VideoCamera /> : <VideoCameraSlash />}
                    </Control>
                  </div>
                </div>
                <div className="account-card">
                  <h2>Ready when you are.</h2>
                  <label>
                    Preview name
                    <TextField.Root value="Alex Morgan" readOnly />
                  </label>
                  <p className="muted">
                    Monday catch-up · 12 sample participants
                  </p>
                  <Button
                    size="3"
                    onClick={() => {
                      setEnded(false);
                      setScenario("Connected");
                      setMessages([]);
                      navigate("/preview/meeting");
                    }}
                  >
                    Join preview
                  </Button>
                </div>
              </div>
            </main>
          }
        />
        <Route
          path="meeting"
          element={
            ended ? (
              <main className="page mx-auto w-full">
                <section className="empty">
                  <PhoneDisconnect size={48} />
                  <h1>That's a wrap.</h1>
                  <p>This preview has ended. No real meeting was connected.</p>
                  <Button
                    onClick={() => {
                      setMessages([]);
                      navigate("/rooms");
                    }}
                  >
                    Back to my rooms
                  </Button>
                </section>
              </main>
            ) : (
              <div className="meeting">
                <div className="preview-tools">
                  <label>
                    Preview as{" "}
                    <select
                      value={host ? "host" : "participant"}
                      onChange={(e) => {
                        const next = e.target.value === "host";
                        if (pinned === (host ? "Alex Morgan" : "Jamie Chen"))
                          setPinned(next ? "Alex Morgan" : "Jamie Chen");
                        setHost(next);
                      }}
                    >
                      <option>participant</option>
                      <option>host</option>
                    </select>
                  </label>
                  <label>
                    Scenario{" "}
                    <select
                      value={scenario}
                      onChange={(e) => setScenario(e.target.value)}
                    >
                      {[
                        "Connected",
                        "Connecting",
                        "Waiting for approval",
                        "Room locked",
                        "Room full",
                        "Reconnecting",
                        "Meeting ended",
                      ].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="meeting-title">
                  <div>
                    <h2>Monday catch-up</h2>
                    <span>
                      Sample code: HELLO · Simulated {Math.floor(seconds / 60)}:
                      {String(seconds % 60).padStart(2, "0")}
                    </span>
                  </div>
                  <span>12 people</span>
                </div>
                {scenario !== "Connected" ? (
                  <div className="scenario-state" role="status">
                    <VideoCamera size={44} />
                    <h2>{scenario}</h2>
                    <p>
                      {scenario === "Room full"
                        ? "This sample room has reached its capacity."
                        : scenario === "Waiting for approval"
                          ? "The sample host will let you in soon."
                          : scenario === "Room locked"
                            ? "The sample host has locked this room."
                            : "This is a simulated meeting state."}
                    </p>
                    <Button onClick={() => setScenario("Connected")}>
                      Return to sample call
                    </Button>
                  </div>
                ) : (
                  <div className="meeting-body flex gap-4">
                    <div className="video-area">
                      <div
                        className="layout-switch"
                        role="group"
                        aria-label="Meeting layout"
                      >
                        <Button
                          variant={layout === "focus" ? "solid" : "soft"}
                          aria-pressed={layout === "focus"}
                          onClick={() => setLayout("focus")}
                        >
                          Focus
                        </Button>
                        <Button
                          variant={layout === "gallery" ? "solid" : "soft"}
                          aria-pressed={layout === "gallery"}
                          onClick={() => setLayout("gallery")}
                        >
                          Gallery
                        </Button>
                      </div>
                      {sharing ? (
                        <div className="screen-sample">
                          <Monitor size={44} />
                          <h2>Weekly sync</h2>
                          <p>
                            Sample screen share / No screen is being captured
                          </p>
                        </div>
                      ) : (
                        layout === "focus" && (
                          <div className="focus-stage">
                            <span className="video-avatar">
                              {pinned === "Alex Morgan" && !camera ? (
                                <VideoCameraSlash size={44} />
                              ) : (
                                pinned
                                  .split(" ")
                                  .map((v) => v[0])
                                  .join("")
                              )}
                            </span>
                            <h2>{pinned}</h2>
                            <span className="pinned-label">
                              Pinned / Sample video
                            </span>
                          </div>
                        )
                      )}
                      <div
                        className={
                          layout === "focus"
                            ? "participant-strip"
                            : "video-grid"
                        }
                        aria-label={
                          layout === "focus"
                            ? "Pin a participant"
                            : "Participant gallery"
                        }
                      >
                        {(layout === "focus"
                          ? people
                          : people.slice(page * size, (page + 1) * size)
                        ).map((p, i) => (
                          <button
                            className={"video-tile tile-" + (i % 4)}
                            key={p}
                            aria-label={"Pin " + p}
                            aria-pressed={p === pinned}
                            onClick={() => {
                              setPinned(p);
                              setLayout("focus");
                            }}
                          >
                            <span className="video-avatar">
                              {p === "Alex Morgan" && !camera ? (
                                <VideoCameraSlash size={36} />
                              ) : (
                                p
                                  .split(" ")
                                  .map((v) => v[0])
                                  .join("")
                              )}
                            </span>
                            <span className="video-name">
                              {p}
                              {p === "Alex Morgan" ? " (You)" : ""}
                              {((p === "Alex Morgan" && host) ||
                                (p === "Jamie Chen" && !host)) && (
                                <span className="host-badge">Host</span>
                              )}
                              <MicrophoneSlash size={15} />
                            </span>
                          </button>
                        ))}
                      </div>
                      {layout === "gallery" && (
                        <div className="pagination">
                          <Button
                            variant="soft"
                            disabled={page === 0}
                            onClick={() => setPage(page - 1)}
                          >
                            Previous
                          </Button>
                          <span>
                            Page {page + 1} of {Math.ceil(people.length / size)}
                          </span>
                          <Button
                            variant="soft"
                            disabled={(page + 1) * size >= people.length}
                            onClick={() => setPage(page + 1)}
                          >
                            Next
                          </Button>
                        </div>
                      )}
                    </div>
                    {panel && (
                      <aside className="call-panel">
                        <div className="panel-heading">
                          <h3>{panel}</h3>
                          <button
                            className="icon-button"
                            aria-label="Close panel"
                            onClick={() => setPanel("")}
                          >
                            <X />
                          </button>
                        </div>
                        {panel === "People" ? (
                          <div className="people-list">
                            {people.map((p) => (
                              <div key={p}>
                                <span className="avatar small">
                                  {p
                                    .split(" ")
                                    .map((v) => v[0])
                                    .join("")}
                                </span>
                                <span>{p}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <>
                            <p className="muted">
                              Sample chat. Messages disappear when you leave.
                            </p>
                            <div className="messages" aria-live="polite">
                              {messages.length ? (
                                messages.map((m, i) => (
                                  <div key={i}>
                                    <strong>You</strong>
                                    <p>{m}</p>
                                  </div>
                                ))
                              ) : (
                                <p className="muted">Start the conversation.</p>
                              )}
                            </div>
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (draft.trim()) {
                                  setMessages([...messages, draft.trim()]);
                                  setDraft("");
                                }
                              }}
                            >
                              <label>
                                Message
                                <TextField.Root
                                  value={draft}
                                  onChange={(e) => setDraft(e.target.value)}
                                  maxLength={1000}
                                  placeholder="Say hello…"
                                />
                              </label>
                              <Button type="submit" disabled={!draft.trim()}>
                                Send
                              </Button>
                            </form>
                          </>
                        )}
                      </aside>
                    )}
                  </div>
                )}
                <div
                  className="call-controls"
                  role="group"
                  aria-label="Meeting controls"
                >
                  <Control
                    label={mic ? "Mute" : "Unmute"}
                    active={!mic}
                    onClick={() => setMic(!mic)}
                  >
                    {mic ? <Microphone /> : <MicrophoneSlash />}
                  </Control>
                  <Control
                    label={camera ? "Camera off" : "Camera on"}
                    active={!camera}
                    onClick={() => setCamera(!camera)}
                  >
                    {camera ? <VideoCamera /> : <VideoCameraSlash />}
                  </Control>
                  <Control
                    label="Share screen"
                    active={sharing}
                    onClick={() => setSharing(!sharing)}
                  >
                    <Monitor />
                  </Control>
                  <Control
                    label="People"
                    active={panel === "People"}
                    onClick={() => setPanel(panel === "People" ? "" : "People")}
                  >
                    <Users />
                  </Control>
                  <Control
                    label="Chat"
                    active={panel === "Chat"}
                    onClick={() => setPanel(panel === "Chat" ? "" : "Chat")}
                  >
                    <ChatCircle />
                  </Control>
                  <button
                    className="call-button leave"
                    onClick={() => {
                      setEnded(true);
                      setMessages([]);
                    }}
                  >
                    <PhoneDisconnect />
                    <span>Leave</span>
                  </button>
                  {host && (
                    <Dialog.Root>
                      <Dialog.Trigger>
                        <Button color="red">End meeting</Button>
                      </Dialog.Trigger>
                      <Dialog.Content maxWidth="420px">
                        <Dialog.Title>End this preview?</Dialog.Title>
                        <Dialog.Description>
                          This ends the simulated meeting. No real participants
                          are connected.
                        </Dialog.Description>
                        <div className="dialog-actions flex justify-end gap-3">
                          <Dialog.Close>
                            <Button variant="soft" color="gray">
                              Cancel
                            </Button>
                          </Dialog.Close>
                          <Dialog.Close>
                            <Button
                              color="red"
                              onClick={() => {
                                setEnded(true);
                                setMessages([]);
                              }}
                            >
                              End meeting
                            </Button>
                          </Dialog.Close>
                        </div>
                      </Dialog.Content>
                    </Dialog.Root>
                  )}
                </div>
              </div>
            )
          }
        />
        <Route path="*" element={<Navigate to="/preview" />} />
      </Routes>
    </div>
  );
}

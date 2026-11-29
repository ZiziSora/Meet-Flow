import Meeting from "./Meetings";
import { Rooms, RoomDetail } from "./Rooms";
import { Notice } from "./components/Notice";
import { useEffect, useState, type FormEvent } from "react";
import {
  Navigate,
  NavLink,
  Route,
  Routes,
  useNavigate,
  Link,
} from "react-router-dom";
import { Button, DropdownMenu, TextField } from "@radix-ui/themes";
import Preview from "./Preview";
import { SignOut, Eye, EyeSlash } from "@phosphor-icons/react";
import {
  api,
  raw,
  refresh,
  setToken,
  clearSession,
  ApiError,
  passwordError,
  nameError,
  type User,
  type AuthResponse,
} from "./api";

const message = (e: unknown) =>
  e instanceof Error ? e.message : "Something went wrong. Please try again.";
export function Brand() {
  return (
    <Link to="/rooms" className="brand">
      <span className="brand-symbol">
        <span aria-hidden="true" className="studio-mark" />
      </span>
      meetflow<span className="brand-dot">.</span>
    </Link>
  );
}
export default function App() {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [session, setSession] = useState("");
  async function boot() {
    setLoading(true);
    setError("");
    try {
      await refresh();
      setUser(await api<User>("/api/v1/auth/me"));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clearSession();
        setUser(null);
      } else setError(message(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void boot();
    const end = () => {
      setUser(null);
      setSession("Your session has expired.");
    };
    window.addEventListener("session-ended", end);
    return () => window.removeEventListener("session-ended", end);
  }, []);
  if (loading)
    return (
      <div className="boot">
        <Brand />
        <p role="status">Getting your space ready…</p>
      </div>
    );
  if (error)
    return (
      <div className="boot">
        <Brand />
        <Notice>{error}</Notice>
        <Button onClick={() => void boot()}>Try again</Button>
      </div>
    );
  return (
    <Routes>
      <Route
        path="/login"
        element={
          user ? (
            <Navigate to="/rooms" />
          ) : (
            <Auth onUser={setUser} session={session} />
          )
        }
      />
      <Route
        path="/register"
        element={
          user ? (
            <Navigate to="/rooms" />
          ) : (
            <Auth register onUser={setUser} session="" />
          )
        }
      />
      <Route
        path="/*"
        element={
          user ? (
            <Shell
              user={user}
              onLogout={() => {
                setUser(null);
                setSession("");
              }}
            />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
    </Routes>
  );
}
function Auth({
  register = false,
  onUser,
  session,
}: {
  register?: boolean;
  onUser: (u: User) => void;
  session: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [visible, setVisible] = useState(false);
  const navigate = useNavigate();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget),
      email = String(data.get("email")).trim(),
      password = String(data.get("password")),
      displayName = String(data.get("displayName") || "").trim();
    const invalid =
      passwordError(password) || (register ? nameError(displayName) : "");
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await raw<AuthResponse>(
        "/api/v1/auth/" + (register ? "register" : "login"),
        {
          method: "POST",
          body: JSON.stringify(
            register ? { email, password, displayName } : { email, password },
          ),
        },
      );
      setToken(result.accessToken);
      onUser(result.user!);
      navigate("/rooms");
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 401
          ? "Incorrect email or password"
          : e instanceof ApiError && e.status === 409
            ? "This email is already registered."
            : message(e),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-layout">
      <main className="auth-form">
        <div className="mobile-brand">
          <Brand />
        </div>
        <div className="auth-inner">
          <span className="eyebrow">YOUR SPACE AWAITS</span>
          <h1>{register ? "Make yourself at home." : "Welcome back."}</h1>
          <p className="muted">
            {register
              ? "Create an account to bring your people together."
              : "Sign in to pick up where you left off."}
          </p>
          {session && <Notice>{session}</Notice>}
          <form onSubmit={submit}>
            {register && (
              <label>
                Display name
                <TextField.Root
                  name="displayName"
                  required
                  maxLength={100}
                  autoComplete="name"
                />
              </label>
            )}
            <label>
              Email address
              <TextField.Root
                name="email"
                aria-invalid={!!error}
                aria-describedby="auth-error"
                type="email"
                required
                maxLength={254}
                autoComplete="email"
              />
            </label>
            <label>
              Password
              <TextField.Root
                name="password"
                required
                type={visible ? "text" : "password"}
                autoComplete={register ? "new-password" : "current-password"}
                aria-invalid={!!error}
                aria-describedby="password-help auth-error"
              >
                <TextField.Slot side="right">
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={visible ? "Hide password" : "Show password"}
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeSlash /> : <Eye />}
                  </button>
                </TextField.Slot>
              </TextField.Root>
            </label>
            <small id="password-help">
              At least 8 characters. Maximum 72 UTF-8 bytes.
            </small>
            {error && (
              <div id="auth-error">
                <Notice>{error}</Notice>
              </div>
            )}
            <Button size="3" type="submit" disabled={busy}>
              {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
            </Button>
          </form>
          <p className="auth-switch">
            {register ? "Already have an account?" : "New to MeetFlow?"}{" "}
            <Link to={register ? "/login" : "/register"}>
              {register ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
function Shell({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    setError("");
    try {
      await api("/api/v1/auth/logout", { method: "POST" });
      clearSession();
      onLogout();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="app-layout">
      <div className="main-wrap">
        <header className="topbar">
          <Brand />
          <nav aria-label="Main navigation" className="studio-nav">
            <NavLink to="/rooms">Rooms</NavLink>
            <NavLink to="/preview">
              Preview <span className="nav-badge">DEMO</span>
            </NavLink>
          </nav>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              <Button variant="ghost" color="gray">
                <span className="avatar small">
                  {user.displayName.slice(0, 2).toUpperCase()}
                </span>
                <span>{user.displayName}</span>
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content>
              <DropdownMenu.Item asChild>
                <Link to="/account">Account</Link>
              </DropdownMenu.Item>
              <DropdownMenu.Item disabled={busy} onSelect={() => void logout()}>
                <SignOut />
                Sign out
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </header>
        {error && <Notice>{error}</Notice>}
        <Routes>
          <Route path="/meetings/:id" element={<Meeting />} />
          <Route path="/rooms" element={<Rooms />} />
          <Route path="/rooms/:id" element={<RoomDetail />} />
          <Route
            path="/account"
            element={
              <main className="page mx-auto w-full">
                <span className="eyebrow">YOUR WORKSPACE</span>
                <h1>Account</h1>
                <section className="account-card">
                  <span className="avatar">
                    {user.avatarUrl ? (
                      <img src={user.avatarUrl} alt="" />
                    ) : (
                      user.displayName.slice(0, 2).toUpperCase()
                    )}
                  </span>
                  <h2>{user.displayName}</h2>
                  <p>{user.email}</p>
                  <p className="muted">Profile editing is coming soon.</p>
                  <Button
                    color="red"
                    variant="soft"
                    disabled={busy}
                    onClick={() => void logout()}
                  >
                    Sign out
                  </Button>
                </section>
              </main>
            }
          />
          <Route path="/preview/*" element={<Preview />} />
          <Route path="*" element={<Navigate to="/rooms" replace />} />
        </Routes>
      </div>
    </div>
  );
}

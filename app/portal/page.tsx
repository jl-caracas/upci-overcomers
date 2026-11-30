"use client";

import Image from "next/image";
import Link from "next/link";
import { InstallAppButton } from "../pwa";
import { DeviceNotifications, disableDeviceNotifications } from "./device-notifications";
import { demoAccounts, demoPassword } from "@/lib/demo-login";
import { Backups } from "./backup";
import {
  type ComponentProps,
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  Announcements,
  Calendar,
  Directory,
  type DirectoryFilters,
  Members,
  Notifications,
  type NotificationInbox,
  Reservations,
} from "./community";
import { Finance, MyGiving } from "./finance";
import {
  Action,
  api,
  ApiError,
  Badge,
  Card,
  dateLabel,
  Field,
  localDate,
  memberLabel,
  MemberPicker,
  person,
  peso,
  Select,
  type Status,
  Table,
} from "./ui";

type Module = {
  key: string;
  label: string;
  icon: string;
  permission?: string;
};

const navigationGroups: { key: string; label: string; modules: Module[] }[] = [
  {
    key: "general",
    label: "General",
    modules: [
      { key: "dashboard", label: "Overview", icon: "⌂" },
      { key: "directory", label: "Member Directory", icon: "☷", permission: "member.directory" },
      { key: "calendar", label: "Church Calendar", icon: "▦", permission: "member.directory" },
      { key: "announcements", label: "Announcements", icon: "◈", permission: "member.directory" },
      { key: "giving", label: "My Giving", icon: "♡", permission: "giving.read_self" },
      { key: "reservations", label: "Building Reservations", icon: "▣", permission: "reservation.request" },
    ],
  },
  {
    key: "admin",
    label: "Admin Modules",
    modules: [
      { key: "finance", label: "Finance Management", icon: "₱", permission: "finance.record" },
      { key: "members", label: "Member Management", icon: "♙", permission: "members.manage" },
      { key: "site", label: "Website Editor", icon: "◎", permission: "site.manage" },
      { key: "security", label: "Security & Roles", icon: "◇", permission: "security.roles" },
    ],
  },
];
const modules = navigationGroups.flatMap((group) => group.modules);
const sectionFreshFor = 30_000;
const sectionCacheLimit = 24;
type SectionEntry = { data: unknown; loadedAt: number };
type SectionCache = { revision: number; entries: Map<string, SectionEntry> };
type SectionLoader = {
  recheck: () => void;
  cache: SectionCache;
  saveSection: (path: string, revision: number, entry: SectionEntry | null) => void;
};
type SectionProps = SectionLoader & {
  view: string;
  status: Status;
  initialPrayer?: boolean;
  refresh: () => void;
};

function fetchSection(path: string, signal: AbortSignal) {
  return api<unknown>(path, undefined, signal);
}

function useSectionLoad(
  path: string,
  { cache, saveSection, recheck }: SectionLoader,
  load: (path: string, signal: AbortSignal) => Promise<unknown>,
  delay = 0,
) {
  const [failure, setFailure] = useState<{ path: string; revision: number; message: string }>();
  const { revision } = cache;
  const cached = cache.entries.get(path);
  const error = failure?.path === path && failure.revision === revision ? failure.message : "";

  useEffect(() => {
    if (error || (cached && Date.now() - cached.loadedAt < sectionFreshFor)) return;
    const controller = new AbortController();
    const request = async () => {
      try {
        const data = await load(path, controller.signal);
        if (!controller.signal.aborted) saveSection(path, revision, { data, loadedAt: Date.now() });
      } catch (reason) {
        if (controller.signal.aborted) return;
        setFailure({
          path,
          revision,
          message: reason instanceof Error ? reason.message : "The section could not be loaded.",
        });
        if (reason instanceof ApiError) {
          if ([401, 403, 423].includes(reason.status)) saveSection(path, revision, null);
          if ([401, 423].includes(reason.status)) recheck();
        }
      }
    };
    const timer = delay ? window.setTimeout(request, delay) : undefined;
    if (!delay) void request();
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [path, cached, error, recheck, revision, saveSection, load, delay]);

  return { cached, error };
}

function AuthCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <main className="auth-screen">
      <section className="card login-panel stack">
        <Link href="/" className="public-brand">
          <Image className="brand-mark" src="/overcomers/app-icon-192.png" alt="" width={38} height={38} />
          Overcomers Church
        </Link>
        <h1 className="page-title">{title}</h1>
        {children}
      </section>
    </main>
  );
}

function SimpleLogin({ refresh }: { refresh: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      await api("demo-login", body);
      refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthCard title="Member sign-in">
      <p className="page-desc">
        Enter your registered email and password to access the portal.
      </p>
      <form className="stack" onSubmit={submit}>
        <Field
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        <button className="btn btn-dark" disabled={busy}>
          {busy ? "Please wait…" : "Sign in"}
        </button>
        {message && (
          <p className="form-error" role="alert">{message}</p>
        )}
      </form>
      <div className="quick-login">
        <p className="page-desc">Quick demo login:</p>
        <div className="form-grid">
          {demoAccounts.map((cred) => (
            <button
              key={cred.email}
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setEmail(cred.email);
                setPassword(demoPassword);
              }}
            >
              {cred.label}
            </button>
          ))}
        </div>
      </div>
    </AuthCard>
  );
}

function PortalLogin({ refresh }: { refresh: () => void }) {
  const [mode, setMode] = useState<"sign-in" | "register" | "code" | "waiting">("sign-in");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const registering = mode === "register";

  function switchMode(value: typeof mode) {
    setMode(value);
    setMessage("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      if (registering) {
        const result = await api<{ emailConfirmationRequired: boolean }>("register", body);
        if (result.emailConfirmationRequired) setMessage("Confirm your email, then wait for a Membership Admin to link your account.");
        else switchMode("waiting");
      } else {
        await api("password-sign-in", body);
        refresh();
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === "membership_pending") switchMode("waiting");
      else setMessage(error instanceof Error ? error.message : "Could not complete your request.");
    } finally {
      setBusy(false);
    }
  }

  if (mode === "code") return <EmailLogin refresh={refresh} back={() => switchMode("sign-in")} />;
  if (mode === "waiting") return <MembershipPending back={() => switchMode("sign-in")} />;

  return (
    <AuthCard title={registering ? "Create a portal account" : "Member sign-in"}>
      {registering && <p className="page-desc">A Membership Admin will link your account before you can access the portal.</p>}
      <form className="stack" onSubmit={submit}>
        <Field label="Email address" name="email" type="email" autoComplete="email" maxLength={254} required />
        <Field
          key={mode}
          label="Password"
          name="password"
          type="password"
          autoComplete={registering ? "new-password" : "current-password"}
          minLength={registering ? 8 : undefined}
          maxLength={128}
          required
        />
        <button className="btn btn-dark" disabled={busy}>
          {busy ? "Please wait…" : registering ? "Create account" : "Sign in"}
        </button>
        {message && <p className="form-error" role="alert">{message}</p>}
      </form>
      <div className="portal-tabs">
        <button type="button" className="btn btn-outline" onClick={() => switchMode(registering ? "sign-in" : "register")} disabled={busy}>
          {registering ? "Back to sign-in" : "Register"}
        </button>
        {!registering && (
          <button type="button" className="btn btn-outline" onClick={() => switchMode("code")} disabled={busy}>Use an email code</button>
        )}
      </div>
    </AuthCard>
  );
}

function MembershipPending({ back }: { back: () => void }) {
  return (
    <AuthCard title="Waiting for membership approval">
      <p className="page-desc">A Membership Admin needs to link your account to your church member record. Once approved, return here to sign in.</p>
      <button className="btn btn-outline" onClick={back}>Back to sign-in</button>
    </AuthCard>
  );
}

function EmailLogin({ refresh, back }: { refresh: () => void; back: () => void }) {
  const [email, setEmail] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [code, setCode] = useState("");
  async function requestCode() {
    const body = new FormData();
    body.set("email", email.trim());
    await api("send-code", body);
    setCode("");
    setCodeSent(true);
    setNotice("Check your inbox or Spam for the latest Overcomers email.");
  }
  async function resend() {
    setBusy(true);
    setMessage("");
    setNotice("");
    try {
      await requestCode();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not request a new code.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    body.set("email", email);
    setBusy(true);
    setMessage("");
    setNotice("");
    try {
      if (codeSent) {
        await api("verify-code", body);
        refresh();
      } else {
        await requestCode();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthCard title="Member sign-in">
      <p className="page-desc">
        {codeSent
          ? "Enter the code from your latest Overcomers email."
          : "Use the email address registered with the church."}
      </p>
      <form className="stack" onSubmit={submit}>
        <Field
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          readOnly={codeSent}
          required
        />
        {codeSent && (
          <Field
            label="Email code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6,10}"
            maxLength={10}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            required
          />
        )}
        <button className="btn btn-dark" disabled={busy}>
          {busy ? "Please wait…" : codeSent ? "Verify code" : "Email me a code"}
        </button>
        {codeSent && (
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={resend}
              disabled={busy}
            >
              Request a new code
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setCodeSent(false);
                setMessage("");
                setNotice("");
              }}
              disabled={busy}
            >
              Change email
            </button>
          </>
        )}
        {notice && (
          <p className="page-desc" role="status">
            {notice}
          </p>
        )}
        {message && (
          <p className="form-error" role="alert">
            {message}
          </p>
        )}
      </form>
      <button type="button" className="btn btn-outline" onClick={back} disabled={busy}>Back to password sign-in</button>
    </AuthCard>
  );
}

type DashboardOverview = {
  announcements: { id: string; title: string; content: string; event_date: string | null }[];
  events: { id: string; title: string; description?: string; starts_at?: string; event_date?: string }[];
  giving: { status: string; amount_cents: number }[];
  members: { id: string; first_name: string; last_name: string }[];
};
const emptyOverview: DashboardOverview = { announcements: [], events: [], giving: [], members: [] };

async function fetchOverview(path: string, signal: AbortSignal): Promise<DashboardOverview> {
  const read = <T,>(endpoint: string) => api<T>(endpoint, undefined, signal).catch((error) => {
    if (error instanceof ApiError && [401, 423].includes(error.status)) throw error;
    return null;
  });
  const query = path.split("?")[1];
  const [announcements, calendar, giving, members] = await Promise.all([
    read<{ rows: DashboardOverview["announcements"] }>("announcements"),
    read<{ events: DashboardOverview["events"] }>(`calendar?${query}`),
    read<{ rows: DashboardOverview["giving"] }>("giving?view=overview"),
    read<{ people: DashboardOverview["members"] }>("directory?page=1"),
  ]);
  return {
    announcements: announcements?.rows || [],
    events: calendar?.events || [],
    giving: giving?.rows || [],
    members: members?.people || [],
  };
}

function Dashboard({
  available,
  navigate,
  inbox,
  openNotifications,
  ...loader
}: SectionLoader & {
  available: Module[];
  navigate: (view: string) => void;
  inbox: NotificationInbox | null;
  openNotifications?: () => void;
}) {
  const today = localDate();
  const path = `dashboard?month=${Number(today.slice(5, 7))}&year=${today.slice(0, 4)}`;
  const { cached } = useSectionLoad(path, loader, fetchOverview);
  const overview = (cached?.data as DashboardOverview | undefined) ?? emptyOverview;

  const verifiedGiving = overview.giving
    .filter((row) => row.status === "verified")
    .reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const unread = inbox?.rows.filter((row) => !row.read_at) ?? [];
  const shortcuts = [
    ["giving", "My Giving", "♡"],
    ["prayer", "Prayer Chain", "✦"],
    ["reservations", "Reserve Building", "▣"],
    ["directory", "Members", "☷"],
    ["calendar", "Church Calendar", "▦"],
  ].filter(([key]) => available.some((module) => module.key === (key === "prayer" ? "directory" : key)));
  return (
    <div className="stack">
      <section className="hero-panel">
        <div>
          <div className="eyebrow">Welcome home</div>
          <h2>Growing together<br />in faith and purpose.</h2>
          <p>
            A connected church family, with everything you need in one place.
          </p>
          <button className="btn" type="button" onClick={() => navigate("calendar")}>Explore church calendar <span aria-hidden="true">→</span></button>
        </div>
        <span className="hero-verse">
          <strong>Faith. Hope.<br />Love.</strong>1 Corinthians 13:13
        </span>
      </section>
      <div className="grid4 kpis">
        <MetricCard label="Members in directory" value={overview.members.length ? `${overview.members.length}${overview.members.length === 50 ? "+" : ""}` : "—"} hint="One connected community" icon="☷" />
        <MetricCard label="My verified giving" value={peso(verifiedGiving)} hint="Confirmed contributions" icon="▣" />
        <MetricCard label="Church calendar" value={String(overview.events.length)} hint="Events this month" icon="▦" />
        {openNotifications && <MetricCard label="Unread updates" value={inbox ? String(inbox.unreadCount) : "—"} hint="Notifications waiting" icon="◉" />}
      </div>
      {overview.giving.some((row) => row.status === "pending_receipt") && <div className="notice"><span aria-hidden="true">↥</span><div><strong>Action needed:</strong> You have a GCash transaction awaiting a receipt. <button className="btn btn-sm btn-outline" type="button" onClick={() => navigate("giving")}>Upload receipt →</button></div></div>}
      <div className="grid2">
        <Card title="Recent announcements">
          <div className="card-header-action"><span className="card-desc">News from the church community</span><button className="btn btn-ghost btn-sm" type="button" onClick={() => navigate("announcements")}>View all →</button></div>
          {overview.announcements.slice(0, 3).map((row) => <div className="list-item" key={row.id}><span className="list-icon">◈</span><div className="list-content"><h4>{row.title}</h4><p>{row.content.slice(0, 120)}</p></div><span className="list-date">{row.event_date ? dateLabel(row.event_date) : "New"}</span></div>)}
          {!overview.announcements.length && <p className="empty">No announcements yet.</p>}
        </Card>
        <Card title="Your quick access">
          <div className="card-desc quick-desc">Jump right to what matters</div>
          <div className="quicklinks">{shortcuts.map(([key, label, icon]) => <button className="quicklink" key={key} type="button" onClick={() => navigate(key)}><span className="round">{icon}</span><strong>{label}</strong></button>)}</div>
        </Card>
      </div>
      <div className="grid2">
        <Card title="Upcoming events">
          <div className="card-header-action"><span className="card-desc">Gatherings you won’t want to miss</span><button className="btn btn-ghost btn-sm" type="button" onClick={() => navigate("calendar")}>Calendar →</button></div>
          {overview.events.slice(0, 3).map((row) => <div className="list-item" key={row.id}><span className="list-icon">▦</span><div className="list-content"><h4>{row.title}</h4><p>{row.description || "Church event"}</p></div><span className="list-date">{dateLabel(row.starts_at || row.event_date)}</span></div>)}
          {!overview.events.length && <p className="empty">No upcoming events yet.</p>}
        </Card>
        {openNotifications && <Card title="Notifications">
          <div className="card-header-action"><span className="card-desc">Updates waiting for you</span><button className="btn btn-ghost btn-sm" type="button" onClick={openNotifications}>All updates →</button></div>
          {unread.slice(0, 3).map((row) => <div className="list-item" key={row.id}><span className="list-icon">◉</span><div className="list-content"><h4>{row.title}</h4><p>{row.message}</p></div></div>)}
          {inbox && !unread.length && <p className="empty">You are all caught up.</p>}
        </Card>}
      </div>
    </div>
  );
}

function MetricCard({ label, value, hint, icon }: { label: string; value: string; hint: string; icon: string }) {
  return <section className="card kpi"><div className="kpi-upper"><span className="kpi-label">{label}</span><span className="kpi-icon">{icon}</span></div><div className="big">{value}</div><div className="kpi-trend">{hint}</div></section>;
}

type SiteData = { rows: { key: string; value: string }[] };
function SiteEditor({
  data,
  refresh,
}: {
  data: SiteData;
  refresh: () => void;
}) {
  const contents = Object.fromEntries(
    data.rows.map((row) => [row.key, row.value]),
  );
  const inputs = [
    ["site_name", "Church name"],
    ["hero_title", "Hero heading"],
    ["hero_subtitle", "Hero description"],
    ["service_info", "Service schedule"],
    ["location", "Location"],
  ];
  return (
    <Card title="Public website content">
      <Action
        path="save-site"
        label="Publish website changes"
        reset={false}
        onDone={refresh}
      >
        {inputs.map(([key, label]) => (
          <Field
            key={key}
            label={label}
            name={key}
            defaultValue={contents[key] || ""}
            required={key === "site_name"}
            maxLength={1200}
          />
        ))}
      </Action>
    </Card>
  );
}

type SecurityData = {
  backup: { database: boolean } | null;
  accounts: {
    id: string;
    account_status: string;
    members: { first_name: string; last_name: string; member_number: string };
  }[];
  roles: { code: string; label: string }[];
  assignments: { id: string; account_id: string; role_code: string }[];
  audit: {
    id: string;
    action: string;
    entity: string;
    entity_id: string | null;
    created_at: string;
  }[];
};
function Security({
  data,
  refresh,
}: {
  data: SecurityData;
  refresh: () => void;
}) {
  return (
    <div className="stack">
      {data.backup && <Backups database={data.backup.database} onDone={refresh} />}
      <Card title="Linked accounts and roles">
        <Table
          label="Linked accounts and roles"
          columns={["Member", "Account status", "Roles"]}
          rows={data.accounts.map((row) => [
            person(row.members),
            <Badge key="status" value={row.account_status} />,
            data.assignments
              .filter((assignment) => assignment.account_id === row.id)
              .map(
                (assignment) =>
                  data.roles.find((role) => role.code === assignment.role_code)
                    ?.label || assignment.role_code,
              )
              .join(", ") || "—",
          ])}
        />
        <Action
          path="change-role"
          label="Save role assignment"
          onDone={refresh}
        >
          <div className="form-grid">
            <MemberPicker
              label="Account"
              name="account"
              options={data.accounts.map((row) => [
                row.id,
                memberLabel(row.members),
              ])}
            />
            <Select
              label="Role"
              name="role"
              placeholder="Choose a role"
              options={data.roles
                .filter((row) => row.code !== "super_admin")
                .map((row) => [row.code, row.label])}
            />
            <Select
              label="Change"
              name="operation"
              options={[
                ["grant", "Grant role"],
                ["revoke", "Revoke role"],
              ]}
            />
          </div>
        </Action>
      </Card>
      <Card title="Audit trail">
        <Table
          label="Audit trail"
          columns={["Time", "Action", "Entity", "Record"]}
          rows={data.audit.map((row) => [
            dateLabel(row.created_at),
            row.action,
            row.entity,
            row.entity_id || "—",
          ])}
        />
      </Card>
    </div>
  );
}

function Section({ view, status, initialPrayer, refresh, ...loader }: SectionProps) {
  const [lastLoaded, setLastLoaded] = useState<{ path: string; entry: SectionEntry; status: Status }>();
  const [page, setPage] = useState(1);
  const [directoryFilters, setDirectoryFilters] = useState<DirectoryFilters>({
    search: "",
    ministry: "",
    department: "",
    weekday: initialPrayer ? "assigned" : "",
  });
  const [month, setMonth] = useState(Number(localDate().slice(5, 7)));
  const [year, setYear] = useState(localDate().slice(0, 4));
  const currentModule = modules.find((item) => item.key === view);
  const query = new URLSearchParams({
    page: String(page),
    month: String(month),
    year,
    ...(view === "directory" ? directoryFilters : {}),
  }).toString();
  const path = view + "?" + query;
  const { cached, error } = useSectionLoad(path, loader, fetchSection, view === "directory" ? 180 : 0);
  if (cached && (cached !== lastLoaded?.entry || status !== lastLoaded.status)) {
    setLastLoaded({ path, entry: cached, status });
  }
  const previous = lastLoaded?.status === status ? lastLoaded : undefined;
  const data = (cached ?? previous?.entry)?.data;
  if (error)
    return (
      <Card title="Section unavailable">
        <p role="alert" className="form-error">
          {error}
        </p>
        <div>
          <button className="btn btn-outline" onClick={refresh}>
            Try again
          </button>
        </div>
      </Card>
    );
  if (!data)
    return (
      <p role="status" className="muted">
        Loading {currentModule?.label.toLowerCase()}…
      </p>
    );

  const shared = { refresh, status };
  let section: React.ReactNode;
  switch (view) {
    case "announcements":
      section = (
        <Announcements
          {...shared}
          data={data as ComponentProps<typeof Announcements>["data"]}
        />
      );
      break;
    case "calendar":
      section = (
        <Calendar
          {...shared}
          data={data as ComponentProps<typeof Calendar>["data"]}
          month={month}
          setMonth={setMonth}
          year={year}
          setYear={setYear}
        />
      );
      break;
    case "directory":
      section = (
        <Directory
          data={data as ComponentProps<typeof Directory>["data"]}
          page={page}
          setPage={setPage}
          filters={directoryFilters}
          setFilters={(value) => {
            setDirectoryFilters(value);
            setPage(1);
          }}
          loading={!cached && previous?.path !== path}
        />
      );
      break;
    case "reservations":
      section = (
        <Reservations
          {...shared}
          data={data as ComponentProps<typeof Reservations>["data"]}
        />
      );
      break;
    case "giving":
      section = (
        <MyGiving
          data={data as ComponentProps<typeof MyGiving>["data"]}
          refresh={refresh}
          canUpload={status.permissions.includes("giving.receipt_upload")}
        />
      );
      break;
    case "members":
      section = (
        <Members
          {...shared}
          data={data as ComponentProps<typeof Members>["data"]}
        />
      );
      break;
    case "finance":
      section = (
        <Finance
          {...shared}
          data={data as ComponentProps<typeof Finance>["data"]}
          year={year}
          setYear={setYear}
          page={page}
          setPage={setPage}
        />
      );
      break;
    case "site":
      section = <SiteEditor data={data as SiteData} refresh={refresh} />;
      break;
    case "security":
      section = <Security data={data as SecurityData} refresh={refresh} />;
      break;
  }
  return <div className="stack">{section}</div>;
}

export default function Portal() {
  const [status, setStatus] = useState<Status | null>();
  const [demoMode, setDemoMode] = useState<boolean>();
  const [failure, setFailure] = useState("");
  const [pendingMembership, setPendingMembership] = useState(false);
  const [view, setView] = useState("dashboard");
  const [sectionCache, setSectionCache] = useState<SectionCache>(() => ({ revision: 0, entries: new Map() }));
  const [menu, setMenu] = useState(false);
  const [inbox, setInbox] = useState<NotificationInbox | null>(null);
  const [inboxError, setInboxError] = useState("");
  const [inboxNotice, setInboxNotice] = useState<NotificationInbox["rows"][number] | null>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxRevision, setInboxRevision] = useState(0);
  const inboxId = useId();
  const statusRequest = useRef<AbortController>(null);
  const inboxRequest = useRef<AbortController>(null);
  const seenInboxRows = useRef(new Set<string>());
  const inboxDisclosure = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLButtonElement>(null);
  const canReadNotifications = Boolean(status?.unlocked &&
    status.permissions.includes("notifications.read_self"));
  const refreshSections = useCallback(() => {
    setSectionCache(({ revision }) => ({ revision: revision + 1, entries: new Map() }));
  }, []);
  const saveSection = useCallback((path: string, revision: number, entry: SectionEntry | null) => {
    setSectionCache((current) => {
      if (current.revision !== revision) return current;
      const entries = new Map(current.entries);
      entries.delete(path);
      if (entry) entries.set(path, entry);
      const oldest = entries.keys().next().value;
      if (entries.size > sectionCacheLimit && oldest !== undefined) entries.delete(oldest);
      return { revision, entries };
    });
  }, []);
  const resetInbox = useCallback(() => {
    inboxRequest.current?.abort();
    seenInboxRows.current.clear();
    setInbox(null);
    setInboxError("");
    setInboxNotice(null);
    setInboxOpen(false);
  }, []);
  const recheck = useCallback(() => {
    statusRequest.current?.abort();
    const controller = new AbortController();
    statusRequest.current = controller;
    api<Status>("status", undefined, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        refreshSections();
        if (!value.unlocked || !value.permissions.includes("notifications.read_self")) {
          resetInbox();
        }
        setStatus(value);
        setFailure("");
        setPendingMembership(false);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        refreshSections();
        setStatus(null);
        resetInbox();
        const pending = error instanceof ApiError && error.code === "membership_pending";
        setPendingMembership(pending);
        setFailure(
          pending || (error instanceof ApiError && error.status === 401)
            ? ""
            : error instanceof Error
              ? error.message
              : "Portal unavailable.",
        );
      });
  }, [refreshSections, resetInbox]);
  useEffect(() => {
    recheck();
    const controller = new AbortController();
    api<{ demoMode: boolean }>("login-options", undefined, controller.signal)
      .then((options) => {
        if (!controller.signal.aborted) setDemoMode(options.demoMode);
      })
      .catch(() => {
        if (!controller.signal.aborted) setDemoMode(false);
      });
    return () => {
      controller.abort();
      statusRequest.current?.abort();
    };
  }, [recheck]);
  useEffect(() => {
    if (!canReadNotifications) return;
    const controller = new AbortController();
    inboxRequest.current = controller;
    let timer: number | undefined;
    let loading = false;

    async function loadInbox() {
      if (controller.signal.aborted || loading || document.visibilityState === "hidden") return;
      window.clearTimeout(timer);
      loading = true;
      try {
        const data = await api<NotificationInbox>("notifications", undefined, controller.signal);
        if (controller.signal.aborted) return;
        const newest = data.rows.find((row) => !row.read_at && !seenInboxRows.current.has(row.id));
        for (const row of data.rows) seenInboxRows.current.add(row.id);
        setInbox(data);
        setInboxError("");
        const url = new URL(window.location.href);
        if (url.searchParams.get("inbox") === "1") {
          setInboxOpen(true);
          setInboxNotice(null);
          url.searchParams.delete("inbox");
          window.history.replaceState(null, "", url);
        } else {
          setInboxNotice((previous) => newest ?? (
            previous && data.rows.some((row) => row.id === previous.id && !row.read_at) ? previous : null
          ));
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && [401, 423].includes(error.status)) recheck();
        setInboxError(error instanceof Error ? error.message : "Could not load notifications.");
      } finally {
        loading = false;
        if (!controller.signal.aborted && document.visibilityState === "visible") {
          timer = window.setTimeout(loadInbox, 12_000);
        }
      }
    }

    document.addEventListener("visibilitychange", loadInbox);
    window.addEventListener("pageshow", loadInbox);
    void loadInbox();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", loadInbox);
      window.removeEventListener("pageshow", loadInbox);
    };
  }, [canReadNotifications, inboxRevision, recheck]);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    function openFromNotification(event: MessageEvent) {
      if (event.data !== "open-notifications") return;
      if (canReadNotifications) {
        setInboxOpen(true);
        setInboxNotice(null);
        setInboxRevision((revision) => revision + 1);
      } else {
        const url = new URL(window.location.href);
        url.searchParams.set("inbox", "1");
        window.history.replaceState(null, "", url);
      }
    }
    navigator.serviceWorker.addEventListener("message", openFromNotification);
    return () => navigator.serviceWorker.removeEventListener("message", openFromNotification);
  }, [canReadNotifications]);
  useEffect(() => {
    if (!inboxOpen) return;
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !inboxDisclosure.current?.contains(event.target)) {
        setInboxOpen(false);
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setInboxOpen(false);
        bell.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [inboxOpen]);
  function refreshInbox() {
    setInboxRevision((revision) => revision + 1);
  }
  function openInbox() {
    setInboxNotice(null);
    setInboxOpen(true);
    refreshInbox();
    bell.current?.focus();
  }
  function navigate(section: string) {
    setView(section);
    setMenu(false);
    setInboxOpen(false);
  }
  async function signOut() {
    try {
      if (canReadNotifications) await disableDeviceNotifications().catch(() => {});
      await api("sign-out", new FormData());
      statusRequest.current?.abort();
      setStatus(null);
      refreshSections();
      resetInbox();
      setFailure("");
      setPendingMembership(false);
      setView("dashboard");
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Sign-out failed.");
    }
  }

  if (status === undefined || demoMode === undefined)
    return (
      <AuthCard title="Member portal">
        <p role="status" className="muted">
          Checking your session…
        </p>
      </AuthCard>
    );
  if (!status && pendingMembership && !failure)
    return <MembershipPending back={signOut} />;
  if (!status && failure)
    return (
      <AuthCard title="Portal unavailable">
        <p className="form-error" role="alert">
          {failure}
        </p>
        <div className="flex gap8">
          <button className="btn btn-dark" onClick={recheck}>
            Try again
          </button>
          <button className="btn btn-outline" onClick={signOut}>
            Back to sign-in
          </button>
        </div>
      </AuthCard>
    );
  if (!status) return demoMode ? <SimpleLogin refresh={recheck} /> : <PortalLogin refresh={recheck} />;
  if (!status.unlocked)
    return (
      <AuthCard
        title={status.needsPin ? "Set your portal PIN" : "Unlock your portal"}
      >
        <p className="page-desc">
          {status.needsPin
            ? "Choose a six-digit PIN for unlocking your signed-in session."
            : "Enter your six-digit PIN to continue."}
        </p>
        <Action
          path="unlock"
          label={status.needsPin ? "Set PIN and unlock" : "Unlock portal"}
          onDone={recheck}
        >
          <Field
            label="Six-digit PIN"
            name="pin"
            type="password"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            required
          />
        </Action>
        <div>
          <button className="btn btn-outline" onClick={signOut}>
            Sign out
          </button>
        </div>
      </AuthCard>
    );

  const availableGroups = navigationGroups
    .map((group) => ({
      ...group,
      modules: group.modules.filter(
        (module) =>
          !module.permission || status.permissions.includes(module.permission) ||
          (module.key === "reservations" && status.permissions.includes("reservation.approve")),
      ),
    }))
    .filter((group) => group.modules.length > 0);
  const available = availableGroups.flatMap((group) => group.modules);
  const active =
    available.find((module) => module.key === (view === "prayer" ? "directory" : view)) || available[0];
  const unreadCount = inbox?.unreadCount ?? 0;
  return (
    <div className="shell">
      {menu && (
        <button
          type="button"
          className="mobile-backdrop"
          aria-label="Close menu"
          onClick={() => setMenu(false)}
        />
      )}
      <aside className={"sidebar" + (menu ? " open" : "")}>
        <Link href="/" className="brand">
          <Image className="brand-mark" src="/overcomers/app-icon-192.png" alt="" width={38} height={38} />
          <div>
            <div className="brand-name">Overcomers</div>
            <div className="brand-sub">Church management</div>
          </div>
        </Link>
        <nav className="side-menu" aria-label="Portal navigation">
          {availableGroups.map((group) => (
            <div
              key={group.key}
              className="side-nav-group"
              role="group"
              aria-labelledby={`portal-nav-${group.key}`}
            >
              <h2 className="side-section" id={`portal-nav-${group.key}`}>
                {group.label}
              </h2>
              {group.modules.map((module) => (
                <button
                  key={module.key}
                  type="button"
                  className={
                    "nav-item" + (module.key === active.key ? " active" : "")
                  }
                  aria-current={module.key === active.key ? "page" : undefined}
                  onClick={() => navigate(module.key)}
                >
                  <i className="nav-symbol" aria-hidden="true">
                    {module.icon}
                  </i>
                  {module.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-user">
          <div className="avatar" aria-hidden="true">
            {status.name[0]}
          </div>
          <div className="spacer">
            <div className="side-user-name">{status.name}</div>
            <div className="side-user-role">
              {status.roles
                .map((role) => role.replaceAll("_", " "))
                .join(" · ")}
            </div>
          </div>
          <button
            className="signout"
            title="Sign out"
            onClick={signOut}
            aria-label="Sign out"
          >
            ↪
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button
            className="mobile-menu icon-btn"
            onClick={() => setMenu(!menu)}
            aria-expanded={menu}
            aria-label="Toggle navigation"
          >
            ☰
          </button>
          <div className="crumb">
            {status.defense ? "Defense demo" : "Member portal"} /{" "}
            <b>{active.label}</b>
          </div>
          <div className="top-right">
            {status.defense && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={signOut}
              >
                Switch account
              </button>
            )}
            {canReadNotifications && (
              <div ref={inboxDisclosure}>
                <button
                  ref={bell}
                  className="icon-btn has-dot"
                  type="button"
                  aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}
                  aria-expanded={inboxOpen}
                  aria-controls={inboxId}
                  onClick={inboxOpen ? () => setInboxOpen(false) : openInbox}
                >
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0" />
                  </svg>
                  {unreadCount > 0 && <span className="notification-dot" aria-hidden="true" />}
                </button>
                <div id={inboxId} className="notification-panel" hidden={!inboxOpen}>
                  {inboxOpen && <DeviceNotifications />}
                  {inbox && <Notifications data={inbox} refresh={refreshInbox} />}
                  {inboxError ? (
                    <div className="notification-panel-status stack-sm">
                      <p className="form-error" role="alert">{inboxError}</p>
                      <div><button className="btn btn-outline btn-sm" type="button" onClick={refreshInbox}>Try again</button></div>
                    </div>
                  ) : !inbox && (
                    <p className="notification-panel-status muted" role="status">Loading notifications…</p>
                  )}
                </div>
                {!inboxOpen && inboxNotice && (
                  <div className="notification-panel inbox-notice">
                    <div className="stack-sm" role="status">
                      <strong>{inboxNotice.title}</strong>
                      <p>{inboxNotice.message}</p>
                    </div>
                    <div className="portal-tabs">
                      <button className="btn btn-dark btn-sm" type="button" onClick={openInbox}>Open inbox</button>
                      <button className="btn btn-outline btn-sm" type="button" onClick={() => setInboxNotice(null)}>Dismiss</button>
                    </div>
                  </div>
                )}
              </div>
            )}
            <InstallAppButton />
            <span className="user-chip">{status.name}</span>
          </div>
        </header>
        <main className="content">
          <div className="page-top">
            <h1 className="page-title">{active.label}</h1>
          </div>
          {failure && (
            <p className="form-error" role="alert">
              {failure}
            </p>
          )}
          {active.key === "dashboard" ? (
            <Dashboard
              available={available}
              navigate={navigate}
              inbox={canReadNotifications ? inbox : null}
              openNotifications={canReadNotifications ? openInbox : undefined}
              recheck={recheck}
              cache={sectionCache}
              saveSection={saveSection}
            />
          ) : (
            <Section
              key={active.key === "directory" && view === "prayer" ? "directory-prayer" : active.key}
              view={active.key}
              initialPrayer={view === "prayer"}
              status={status}
              recheck={recheck}
              cache={sectionCache}
              saveSection={saveSection}
              refresh={refreshSections}
            />
          )}
        </main>
      </div>
    </div>
  );
}

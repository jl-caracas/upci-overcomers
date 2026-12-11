"use client";

import Image from "next/image";
import Link from "next/link";
import { InstallAppButton } from "../pwa";
import { DeviceNotifications, disableDeviceNotifications } from "./device-notifications";
import { demoAccounts, demoPassword } from "@/lib/demo-login";
import { Backups } from "./backup";
import { NavigationIcon, type NavigationIconName } from "./navigation-icon";
import { Profile } from "./profile";
import { AccessibilityButton, PortalPreferences, usePortalText } from "./preferences";
import {
  Fragment,
  type ComponentProps,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  Calendar,
  Directory,
  type DirectoryFilters,
  Members,
  Notifications,
  type NotificationInbox,
  Reservations,
} from "./community";
import { Finance, MyGiving, type GivingData } from "./finance";
import { GivingDashboard } from "./giving-dashboard";
import { type GivingDay } from "@/lib/giving-analytics";
import { canOpenMemberManagement } from "@/lib/member-permissions";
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
  portalPermissionsChanged,
  Select,
  type Status,
  Table,
} from "./ui";

type Module = {
  key: Exclude<NavigationIconName, "signOut" | "profile" | "edit" | "trash">;
  label: string;
  dockLabel: string;
  permission?: string;
  admin?: boolean;
};

const modules: Module[] = [
  { key: "dashboard", label: "Overview", dockLabel: "Overview" },
  { key: "directory", label: "Member Directory", dockLabel: "Directory", permission: "member.directory" },
  { key: "calendar", label: "Church Calendar", dockLabel: "Calendar", permission: "member.directory" },
  { key: "giving", label: "My Giving", dockLabel: "Giving", permission: "giving.read_self" },
  { key: "reservations", label: "Building Reservations", dockLabel: "Bookings", permission: "reservation.request" },
  { key: "finance", label: "Finance Management", dockLabel: "Finance", permission: "finance.record", admin: true },
  { key: "site", label: "Website Editor", dockLabel: "Website", permission: "site.manage", admin: true },
  { key: "security", label: "Security & Roles", dockLabel: "Security", permission: "security.roles", admin: true },
];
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
  focusAnnouncements: boolean;
  refresh: () => void;
};

function fetchSection(path: string, signal: AbortSignal) {
  return api<unknown>(path, undefined, signal);
}

// Reuse recent results when switching sections and cancel old requests when the user changes views or filters.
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

// Handle password sign-in and registration. New accounts still need membership approval.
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

// Send a sign-in code by email and check the code the member enters.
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
  announcements?: { rows: { id: string; title: string; content: string; event_date: string | null }[] } | null;
  calendar?: { events: { id: string; title: string; description?: string; starts_at?: string; event_date?: string }[] } | null;
  giving?: GivingData | null;
  church?: { analytics: GivingDay[] } | null;
};

// Load only the giving and church updates that this account is allowed to see.
async function fetchOverview(path: string, signal: AbortSignal): Promise<DashboardOverview> {
  const read = <T,>(endpoint: string) => api<T>(endpoint, undefined, signal).catch((error) => {
    if (error instanceof ApiError && [401, 423].includes(error.status)) throw error;
    return null;
  });
  const query = new URLSearchParams(path.split("?")[1]);
  const community = query.has("community");
  const [announcements, calendar, giving, church] = await Promise.all([
    community ? read<NonNullable<DashboardOverview["announcements"]>>("announcements") : undefined,
    community ? read<NonNullable<DashboardOverview["calendar"]>>(`calendar?month=${query.get("month")}&year=${query.get("year")}`) : undefined,
    query.has("personal") ? read<GivingData>("giving") : undefined,
    query.has("church") ? read<NonNullable<DashboardOverview["church"]>>("finance?view=analytics") : undefined,
  ]);
  return { announcements, calendar, giving, church };
}

// Show giving, upcoming events, announcements, and shortcuts in one place.
function Dashboard({
  status,
  available,
  navigate,
  inbox,
  openNotifications,
  refresh,
  ...loader
}: SectionLoader & {
  status: Status;
  available: Module[];
  navigate: (view: string) => void;
  inbox: NotificationInbox | null;
  openNotifications?: () => void;
  refresh: () => void;
}) {
  const t = usePortalText();
  const today = localDate();
  const canGive = status.permissions.includes("giving.read_self");
  const canUpload = status.permissions.includes("giving.receipt_upload");
  const canReport = status.roles.includes("finance_admin") && status.permissions.includes("finance.reports");
  const community = status.permissions.includes("member.directory");
  const query = new URLSearchParams({ month: String(Number(today.slice(5, 7))), year: today.slice(0, 4) });
  if (canGive) query.set("personal", "1");
  if (canReport) query.set("church", "1");
  if (community) query.set("community", "1");
  const { cached, error } = useSectionLoad(`dashboard?${query}`, loader, fetchOverview);
  const overview = cached?.data as DashboardOverview | undefined;
  const unread = inbox?.rows.filter((row) => !row.read_at) ?? [];
  const events = overview?.calendar?.events
    .filter((event) => (event.starts_at ? localDate(new Date(event.starts_at)) : event.event_date ?? "") >= today)
    .slice(0, 3);
  const shortcuts = [
    ["giving", "My Giving", "♡"],
    ["prayer", "Prayer Chain", "✦"],
    ["reservations", "Reserve Building", "▣"],
    ["directory", community ? "Member Directory" : "Manage members", "☷"],
    ["calendar", "Church Calendar", "▦"],
  ].filter(([key]) => key === "prayer" ? community : available.some((module) => module.key === key));

  return (
    <div className="overview">
      <div className="overview-heading">
        <div>
          <p>{t("Welcome")}, {status.name}</p>
          <h1>{t("Overview")}</h1>
        </div>
        <span className="overview-date">{dateLabel(today)}</span>
      </div>
      {error && <div className="notice"><span role="alert">{error}</span><button className="btn btn-sm btn-outline" type="button" onClick={refresh}>{t("Try again")}</button></div>}
      {(canGive || canReport) && (
        <GivingDashboard
          today={today}
          personal={overview?.giving}
          church={overview?.church === null ? null : overview?.church?.analytics}
          canGive={canGive}
          canReport={canReport}
          canUpload={canUpload}
          retry={refresh}
          openGiving={() => navigate("giving")}
        />
      )}
      {(overview?.announcements === null || overview?.calendar === null) && (
        <div className="notice"><span role="status">{t("Some church updates are unavailable.")}</span><button className="btn btn-sm btn-outline" type="button" onClick={refresh}>{t("Try again")}</button></div>
      )}
      {(community || shortcuts.length > 0 || openNotifications) && (
        <section className="overview-community" aria-labelledby="church-life">
          <h2 id="church-life">{t("Church life")}</h2>
          <div className="overview-community-grid">
            {community && <Card title="Announcements">
              {overview?.announcements?.rows.slice(0, 3).map((row) => <div className="list-item" key={row.id}><div className="list-content"><h4>{row.title}</h4><p>{row.content.slice(0, 120)}</p></div></div>)}
              {overview?.announcements?.rows.length === 0 && <p className="empty">{t("No announcements yet.")}</p>}
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => navigate("announcements")}>{t("View announcements")}</button>
            </Card>}
            {community && <Card title="Upcoming events">
              {events?.map((row) => <div className="list-item" key={row.id}><div className="list-content"><h4>{row.title}</h4><p>{row.description || "Church event"}</p></div><span className="list-date">{dateLabel(row.starts_at || row.event_date)}</span></div>)}
              {events?.length === 0 && <p className="empty">{t("No more events this month.")}</p>}
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => navigate("calendar")}>{t("Open calendar")}</button>
            </Card>}
            {openNotifications && <Card title="Notifications">
              {unread.slice(0, 3).map((row) => <div className="list-item" key={row.id}><div className="list-content"><h4>{row.title}</h4><p>{row.message}</p></div></div>)}
              {inbox && !unread.length && <p className="empty">{t("You are all caught up.")}</p>}
              <button className="btn btn-ghost btn-sm" type="button" onClick={openNotifications}>View notifications{inbox?.unreadCount ? ` (${inbox.unreadCount} unread)` : ""}</button>
            </Card>}
            {shortcuts.length > 0 && <Card title="Quick access">
              <div className="overview-shortcuts">{shortcuts.map(([key, label, icon]) => <button className="btn btn-outline btn-sm" key={key} type="button" onClick={() => navigate(key)}><span aria-hidden="true">{icon}</span>{t(label)}</button>)}</div>
            </Card>}
          </div>
        </section>
      )}
    </div>
  );
}

type SiteData = { rows: { key: string; value: string }[] };
// Let staff with website access edit the text that appears on the public site.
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
// Give authorized staff access to roles, the audit history, and backup controls.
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
          onDone={() => {
            refresh();
            window.dispatchEvent(new Event(portalPermissionsChanged));
            if ("BroadcastChannel" in window) {
              const channel = new BroadcastChannel(portalPermissionsChanged);
              channel.postMessage(null);
              channel.close();
            }
          }}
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

// Load the active portal section and refresh it when the page number or filters change.
function Section({ view, status, initialPrayer, focusAnnouncements, refresh, ...loader }: SectionProps) {
  const t = usePortalText();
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
  const sectionLabel = view === "members" ? "Member Management" : modules.find((item) => item.key === view)?.label;
  const query = new URLSearchParams({
    page: String(page),
    month: String(month),
    year,
    ...(view === "directory" ? directoryFilters : {}),
    ...(view === "calendar" ? { include: "announcement-feed" } : {}),
  }).toString();
  const path = view === "profile" ? view : view + "?" + query;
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
        {view === "profile" ? t("Loading your profile…") : `Loading ${sectionLabel?.toLowerCase()}…`}
      </p>
    );

  const shared = { refresh, status };
  let section: React.ReactNode;
  switch (view) {
    case "profile":
      section = <Profile data={data as ComponentProps<typeof Profile>["data"]}
        canEdit={status.permissions.includes("member.edit_basic")} refresh={refresh} recheck={loader.recheck} />;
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
          focusAnnouncements={focusAnnouncements}
        />
      );
      break;
    case "directory":
      section = (
        <Directory
          {...shared}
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

// Let keyboard users move between buttons in the bottom navigation with the arrow keys.
function moveDockFocus(event: ReactKeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
  const current = buttons.findIndex((button) => button === event.target);
  if (current < 0) return;
  const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
    : (current + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
  event.preventDefault();
  buttons[next].focus();
}

// Check the session and show sign-in, PIN unlock, or the sections available to the member.
export default function Portal() {
  return <PortalPreferences><PortalContent /></PortalPreferences>;
}

function PortalContent() {
  const t = usePortalText();
  const [status, setStatus] = useState<Status | null>();
  const [demoMode, setDemoMode] = useState<boolean>();
  const [failure, setFailure] = useState("");
  const [pendingMembership, setPendingMembership] = useState(false);
  const [view, setView] = useState("dashboard");
  const [sectionCache, setSectionCache] = useState<SectionCache>(() => ({ revision: 0, entries: new Map() }));
  const [inbox, setInbox] = useState<NotificationInbox | null>(null);
  const [inboxError, setInboxError] = useState("");
  const [inboxNotice, setInboxNotice] = useState<NotificationInbox["rows"][number] | null>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxRevision, setInboxRevision] = useState(0);
  const inboxId = useId();
  const statusRequest = useRef<AbortController>(null);
  const lastStatus = useRef<Status | null>(null);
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
  const checkStatus = useCallback((background: boolean, replace = false) => {
    if (background && !replace && statusRequest.current) return;
    statusRequest.current?.abort();
    const controller = new AbortController();
    statusRequest.current = controller;
    return api<Status>("status", undefined, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        if (background && JSON.stringify(value) === JSON.stringify(lastStatus.current)) return;
        lastStatus.current = value;
        refreshSections();
        if (!value.unlocked || !value.permissions.includes("notifications.read_self")) {
          resetInbox();
        }
        setStatus(value);
        setFailure("");
        setPendingMembership(false);
        return value;
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (background && !(error instanceof ApiError && [401, 403, 423].includes(error.status))) return;
        lastStatus.current = null;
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
      })
      .finally(() => {
        if (statusRequest.current === controller) statusRequest.current = null;
      });
  }, [refreshSections, resetInbox]);
  const recheck = useCallback(() => { void checkStatus(false); }, [checkStatus]);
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
  const unlocked = status?.unlocked;
  useEffect(() => {
    if (!unlocked) return;
    const check = () => checkStatus(true, true);
    const checkVisible = () => {
      if (document.visibilityState === "visible") checkStatus(true);
    };
    const channel = "BroadcastChannel" in window ? new BroadcastChannel(portalPermissionsChanged) : null;
    channel?.addEventListener("message", check);
    window.addEventListener(portalPermissionsChanged, check);
    window.addEventListener("focus", checkVisible);
    document.addEventListener("visibilitychange", checkVisible);
    return () => {
      channel?.close();
      window.removeEventListener(portalPermissionsChanged, check);
      window.removeEventListener("focus", checkVisible);
      document.removeEventListener("visibilitychange", checkVisible);
    };
  }, [unlocked, checkStatus]);
  const watchingPrivilegedEdits = Boolean(unlocked && (
    (view === "finance" && status?.permissions.includes("finance.record")) ||
    (["directory", "members", "prayer"].includes(view) &&
      (status?.permissions.includes("members.manage") || status?.roles.includes("finance_admin")))
  ));
  const watchingFinanceGrant = Boolean(unlocked && view === "dashboard" && !status?.roles.includes("finance_admin"));
  useEffect(() => {
    if (!watchingPrivilegedEdits && !watchingFinanceGrant) return;
    const check = () => {
      if (document.visibilityState === "visible") checkStatus(true);
    };
    check();
    const timer = window.setInterval(check, watchingPrivilegedEdits ? 5_000 : 15_000);
    return () => window.clearInterval(timer);
  }, [watchingPrivilegedEdits, watchingFinanceGrant, checkStatus]);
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
    setInboxOpen(false);
    if (section !== view && section !== "announcements") window.scrollTo(0, 0);
  }
  async function signOut() {
    try {
      if (canReadNotifications) await disableDeviceNotifications().catch(() => {});
      await api("sign-out", new FormData());
      statusRequest.current?.abort();
      lastStatus.current = null;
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
          successMessage=""
          clearFeedbackOnInput
          onDone={async () => {
            const next = await checkStatus(false);
            if (next && !next.unlocked)
              throw new Error("The portal is still locked. Enter your PIN again.");
          }}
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

  const canReadDirectory = status.permissions.includes("member.directory");
  const canManageMembers = canOpenMemberManagement(status.permissions);
  const canOpenProfile = status.permissions.includes("member.read_self");
  const showProfile = view === "profile" && canOpenProfile;
  const available = modules.filter(
    (module) =>
      !module.permission || status.permissions.includes(module.permission) ||
      (module.key === "reservations" && status.permissions.includes("reservation.approve")) ||
      (module.key === "directory" && canManageMembers),
  );
  const firstAdminModule = available.find((module) => module.admin);
  const dockView = view === "prayer" || view === "members" ? "directory" : view === "announcements" ? "calendar" : view;
  const active = available.find((module) => module.key === dockView) ?? available[0];
  const managingMembers = active.key === "directory" && canManageMembers && (view === "members" || !canReadDirectory);
  const section = showProfile ? "profile" : managingMembers ? "members" : active.key;
  const title = t(showProfile ? "My Profile" : managingMembers ? "Member Management" : active.label);
  const unreadCount = inbox?.unreadCount ?? 0;
  return (
    <div className="shell">
      <a className="skip-link" href="#portal-content">{t("Skip to main content")}</a>
      <header className="topbar liquid-header">
        <div className="top-left">
          <Link href="/" className="portal-home" aria-label="Overcomers Church homepage">
            <Image className="brand-mark" src="/overcomers/app-icon-192.png" alt="" width={38} height={38} />
          </Link>
          <div className="crumb">
            <span>{status.defense ? "Defense demo" : t("Member portal")} / </span>
            <b>{title}</b>
          </div>
        </div>
        <div className="top-right">
          <AccessibilityButton onOpen={() => setInboxOpen(false)} />
          {status.defense && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={signOut}
            >
              {t("Switch account")}
            </button>
          )}
          {canReadNotifications && (
            <div ref={inboxDisclosure}>
              <button
                ref={bell}
                className="icon-btn has-dot"
                type="button"
                aria-label={unreadCount ? `${t("Notifications")}, ${unreadCount} ${t("unread")}` : t("Notifications")}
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
                    <div><button className="btn btn-outline btn-sm" type="button" onClick={refreshInbox}>{t("Try again")}</button></div>
                  </div>
                ) : !inbox && (
                  <p className="notification-panel-status muted" role="status">{t("Loading notifications…")}</p>
                )}
              </div>
              {!inboxOpen && inboxNotice && (
                <div className="notification-panel inbox-notice">
                  <div className="stack-sm" role="status">
                    <strong>{inboxNotice.title}</strong>
                    <p>{inboxNotice.message}</p>
                  </div>
                  <div className="portal-tabs">
                    <button className="btn btn-dark btn-sm" type="button" onClick={openInbox}>{t("Open inbox")}</button>
                    <button className="btn btn-outline btn-sm" type="button" onClick={() => setInboxNotice(null)}>{t("Dismiss")}</button>
                  </div>
                </div>
              )}
            </div>
          )}
          <InstallAppButton />
          <span className="user-chip">{status.name}</span>
          {canOpenProfile && (
            <button className="icon-btn" type="button" onClick={() => navigate("profile")}
              aria-label={t("My Profile")} title={t("My Profile")} aria-current={showProfile ? "page" : undefined}>
              <NavigationIcon name="profile" />
            </button>
          )}
          {!status.defense && (
            <button className="icon-btn" type="button" onClick={signOut} aria-label={t("Sign out")} title={t("Sign out")}>
              <NavigationIcon name="signOut" />
            </button>
          )}
        </div>
      </header>
      <main className="content" id="portal-content" tabIndex={-1}>
        {section !== "dashboard" && (
          <div className="page-top">
            <h1 className="page-title">{title}</h1>
            {active.key === "directory" && canReadDirectory && canManageMembers && (
              <div className="page-actions">
                {managingMembers ? (
                  <button type="button" className="btn btn-outline" onClick={() => navigate("directory")}>{t("Back to directory")}</button>
                ) : (
                  <button type="button" className="btn btn-dark" onClick={() => navigate("members")}>
                    <NavigationIcon name="members" />
                    {t("Manage members")}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {failure && (
          <p className="form-error" role="alert">
            {failure}
          </p>
        )}
        {section === "dashboard" ? (
          <Dashboard
            status={status}
            refresh={refreshSections}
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
            key={section === "directory" && view === "prayer" ? "directory-prayer" : section}
            view={section}
            initialPrayer={view === "prayer"}
            focusAnnouncements={view === "announcements"}
            status={status}
            recheck={recheck}
            cache={sectionCache}
            saveSection={saveSection}
            refresh={refreshSections}
          />
        )}
      </main>
      <nav className="portal-dock" aria-label={t("Portal navigation")} onKeyDown={moveDockFocus}>
        <div className="dock-items">
          {available.map((module) => (
            <Fragment key={module.key}>
              {module === firstAdminModule && <span className="dock-divider" aria-hidden="true" />}
              <button
                className="dock-item"
                type="button"
                aria-current={!showProfile && module.key === active.key ? "page" : undefined}
                onClick={() => navigate(module.key)}
              >
                <span className="dock-icon"><NavigationIcon name={module.key} /></span>
                <span className="dock-label">{t(module.dockLabel)}</span>
              </button>
            </Fragment>
          ))}
        </div>
      </nav>
    </div>
  );
}

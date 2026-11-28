"use client";

import Image from "next/image";
import Link from "next/link";
import {
  type ComponentProps,
  type FormEvent,
  useCallback,
  useEffect,
  useState,
} from "react";
import {
  Announcements,
  Calendar,
  Directory,
  Members,
  Notifications,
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
  person,
  Select,
  type Status,
  Table,
} from "./ui";

const modules = [
  { key: "dashboard", label: "Dashboard", icon: "⌂" },
  {
    key: "announcements",
    label: "Announcements",
    icon: "◈",
    permission: "member.directory",
  },
  {
    key: "calendar",
    label: "Calendar & birthdays",
    icon: "▦",
    permission: "member.directory",
  },
  {
    key: "directory",
    label: "Directory",
    icon: "☷",
    permission: "member.directory",
  },
  {
    key: "prayer",
    label: "Prayer chain",
    icon: "✦",
    permission: "member.directory",
  },
  {
    key: "giving",
    label: "My giving",
    icon: "♡",
    permission: "giving.read_self",
  },
  {
    key: "reservations",
    label: "Building reservations",
    icon: "▣",
    permission: "reservation.request",
  },
  {
    key: "notifications",
    label: "Notifications",
    icon: "◉",
    permission: "notifications.read_self",
  },
  {
    key: "finance",
    label: "Finance",
    icon: "₱",
    permission: "finance.record",
    mfa: true,
  },
  {
    key: "members",
    label: "Member management",
    icon: "♙",
    permission: "members.manage",
    mfa: true,
  },
  {
    key: "site",
    label: "Website editor",
    icon: "◎",
    permission: "site.manage",
    mfa: true,
  },
  {
    key: "security",
    label: "Security & roles",
    icon: "◇",
    permission: "security.roles",
    mfa: true,
  },
];
type Module = (typeof modules)[number];
type Factor = { id: string; secret?: string; qrCode?: string };
type SectionProps = { view: string; status: Status; recheck: () => void };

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
          <span className="brand-mark" aria-hidden="true">
            ✝
          </span>
          Overcomers Church
        </Link>
        <h1 className="page-title">{title}</h1>
        {children}
      </section>
    </main>
  );
}

function DefenseAccounts({ refresh }: { refresh: () => void }) {
  const [accounts, setAccounts] = useState<{ role: string; label: string }[]>(
    [],
  );
  useEffect(() => {
    const controller = new AbortController();
    api<{ role: string; label: string }[]>(
      "defense-accounts",
      undefined,
      controller.signal,
    )
      .then(setAccounts)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  if (!accounts.length) return null;
  return (
    <Card title="Defense accounts">
      <p className="page-desc">
        Choose a fictional account to open the portal.
      </p>
      {accounts.map(({ role, label }) => (
        <Action
          key={role}
          path="defense-login"
          label={"Open as " + label}
          onDone={refresh}
        >
          <input type="hidden" name="role" value={role} />
        </Action>
      ))}
    </Card>
  );
}

function EmailLogin({ refresh }: { refresh: () => void }) {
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
      <DefenseAccounts refresh={refresh} />
    </AuthCard>
  );
}

function Authenticator({ refresh }: { refresh: () => void }) {
  const [factor, setFactor] = useState<Factor>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true);
    setMessage("");
    try {
      setFactor(await api<Factor>("mfa-start", new FormData()));
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not start verification.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Authenticator verification">
      {factor ? (
        <>
          {factor.secret && (
            <div className="notice stack-sm">
              {factor.qrCode && (
                <Image
                  src={factor.qrCode}
                  alt="Scan this QR code in your authenticator app"
                  width={180}
                  height={180}
                  unoptimized
                />
              )}
              {factor.qrCode && (
                <span>Scan the QR code with your authenticator app.</span>
              )}
              <details>
                <summary>Enter a setup key manually</summary>
                <p>
                  Add a time-based account named Overcomers in your
                  authenticator app.
                </p>
                <code className="totp-key">{factor.secret}</code>
              </details>
            </div>
          )}
          <p className="page-desc">
            Enter the current six-digit code from your authenticator app.
          </p>
          <Action
            key={factor.id}
            path="mfa-verify"
            label="Verify authenticator"
            onDone={() => {
              setFactor(undefined);
              refresh();
            }}
          >
            <input type="hidden" name="factor" value={factor.id} />
            <Field
              label="Authenticator code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
            />
          </Action>
          {factor.secret && (
            <div>
              <button
                className="btn btn-outline"
                disabled={busy}
                onClick={start}
              >
                {busy ? "Please wait…" : "Restart authenticator setup"}
              </button>
            </div>
          )}
        </>
      ) : (
        <div>
          <button className="btn btn-dark" disabled={busy} onClick={start}>
            {busy ? "Please wait…" : "Verify administrator access"}
          </button>
        </div>
      )}
      {message && (
        <p className="form-error" role="alert">
          {message}
        </p>
      )}
    </Card>
  );
}

function Dashboard({
  status,
  available,
  navigate,
}: {
  status: Status;
  available: Module[];
  navigate: (view: string) => void;
}) {
  return (
    <div className="stack">
      <section className="hero-panel">
        <div>
          <div className="eyebrow">UPCI Overcomers Church</div>
          <h2>Welcome, {status.name.split(" ")[0]}.</h2>
          <p>
            Find church updates, manage your giving, and stay connected with
            your church community.
          </p>
        </div>
        <span className="hero-verse">
          <strong>“Let us consider one another.”</strong>Hebrews 10:24
        </span>
      </section>
      <div className="grid3">
        {available
          .filter((module) =>
            [
              "calendar",
              "giving",
              "notifications",
              "reservations",
              "prayer",
              "announcements",
            ].includes(module.key),
          )
          .map((module) => (
            <button
              key={module.key}
              type="button"
              className="card dashboard-link"
              onClick={() => navigate(module.key)}
            >
              <span className="kpi-icon" aria-hidden="true">
                {module.icon}
              </span>
              <strong>{module.label}</strong>
              <span aria-hidden="true">↗</span>
            </button>
          ))}
      </div>
    </div>
  );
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
  accounts: {
    id: string;
    account_status: string;
    members: { first_name: string; last_name: string };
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
      <Card title="Linked accounts and roles">
        <Table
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
            <Select
              label="Account"
              name="account"
              placeholder="Choose a member account"
              options={data.accounts.map((row) => [
                row.id,
                person(row.members),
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

function Section({ view, status, recheck }: SectionProps) {
  const [data, setData] = useState<unknown>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [weekday, setWeekday] = useState("");
  const [month, setMonth] = useState(Number(localDate().slice(5, 7)));
  const [year, setYear] = useState(localDate().slice(0, 4));
  const refresh = () => setRevision((value) => value + 1);
  const currentModule = modules.find((item) => item.key === view);
  const needsMfa = Boolean(currentModule?.mfa && !status.mfa);
  const endpoint = view === "prayer" ? "directory" : view;
  const query = new URLSearchParams({
    page: String(page),
    month: String(month),
    year,
    ...(weekday && { weekday }),
  }).toString();
  useEffect(() => {
    if (needsMfa) return;
    const controller = new AbortController();
    api<unknown>(endpoint + "?" + query, undefined, controller.signal)
      .then((response) => {
        setData(response);
        setError("");
      })
      .catch((reason) => {
        if (controller.signal.aborted) return;
        if (reason instanceof ApiError && [401, 423].includes(reason.status))
          recheck();
        else
          setError(
            reason instanceof Error
              ? reason.message
              : "The section could not be loaded.",
          );
      });
    return () => controller.abort();
  }, [endpoint, needsMfa, query, recheck, revision]);
  if (needsMfa) return <Authenticator refresh={recheck} />;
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
        />
      );
      break;
    case "directory":
    case "prayer":
      section = (
        <Directory
          data={data as ComponentProps<typeof Directory>["data"]}
          page={page}
          setPage={setPage}
          weekday={weekday}
          setWeekday={(value) => {
            setWeekday(value);
            setPage(1);
          }}
          prayer={view === "prayer"}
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
    case "notifications":
      section = (
        <Notifications
          {...shared}
          data={data as ComponentProps<typeof Notifications>["data"]}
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
  const optionalMfa =
    !status.mfa &&
    ((view === "reservations" &&
      (status.pastor || status.permissions.includes("reservation.approve"))) ||
      (view === "announcements" && status.roles.includes("media_admin")) ||
      (view === "calendar" && status.permissions.includes("events.manage")));
  return (
    <div className="stack">
      {optionalMfa && (
        <Authenticator
          refresh={() => {
            recheck();
            refresh();
          }}
        />
      )}
      {section}
    </div>
  );
}

export default function Portal() {
  const [status, setStatus] = useState<Status | null>();
  const [failure, setFailure] = useState("");
  const [view, setView] = useState("dashboard");
  const [menu, setMenu] = useState(false);
  const recheck = useCallback(() => {
    api<Status>("status")
      .then((value) => {
        setStatus(value);
        setFailure("");
      })
      .catch((error) => {
        setStatus(null);
        setFailure(
          error instanceof ApiError && error.status === 401
            ? ""
            : error instanceof Error
              ? error.message
              : "Portal unavailable.",
        );
      });
  }, []);
  useEffect(() => {
    recheck();
  }, [recheck]);
  function navigate(section: string) {
    setView(section);
    setMenu(false);
  }
  async function signOut() {
    try {
      await api("sign-out", new FormData());
      setStatus(null);
      setFailure("");
      setView("dashboard");
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Sign-out failed.");
    }
  }

  if (status === undefined)
    return (
      <AuthCard title="Member portal">
        <p role="status" className="muted">
          Checking your session…
        </p>
      </AuthCard>
    );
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
  if (!status) return <EmailLogin refresh={recheck} />;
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

  const available = modules.filter(
    (module) =>
      !module.permission || status.permissions.includes(module.permission),
  );
  const active =
    available.find((module) => module.key === view) || available[0];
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
          <span className="brand-mark" aria-hidden="true">
            ✝
          </span>
          <div>
            <div className="brand-name">Overcomers</div>
            <div className="brand-sub">Church management</div>
          </div>
        </Link>
        <nav className="side-menu" aria-label="Portal navigation">
          {available.map((module) => (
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
              status={status}
              available={available}
              navigate={navigate}
            />
          ) : (
            <Section
              key={active.key}
              view={active.key}
              status={status}
              recheck={recheck}
            />
          )}
        </main>
      </div>
    </div>
  );
}

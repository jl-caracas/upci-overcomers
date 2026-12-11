import { canCreateBackup, canManageCredentials, type Identity, RequestError, requirePermission, result, uuid } from "./chms";
import { canPublishAnnouncements } from "./announcements";
import { canOpenMemberManagement } from "./member-permissions";
import { type GivingDay } from "./giving-analytics";

// Only these fields may be shared with visitors on the public website.
export const siteKeys = [
  "site_name",
  "hero_title",
  "hero_subtitle",
  "service_info",
  "location",
] as const;
export const receiptBucket = "chms-gcash-receipts";
const givingReversals = "contribution_reversals!contribution_reversals_contribution_id_fkey(id)";
const givingFields =
  `id,member_id,method,status,amount_cents,given_on,reference,current_receipt_id,rejection_reason,${givingReversals}`;
const memberFields =
  "id,member_number,first_name,last_name,birth_date,email,contact,membership_type,status";

type AnalyticsContribution = {
  id: string;
  given_on: string;
  contribution_reversals: { id: string }[] | { id: string } | null;
  contribution_allocations: {
    amount_cents: number;
    contribution_types: { code: string } | null;
    pledge_periods: { pledges: { kind: string } | null } | null;
  }[];
};

// Get verified giving totals for one member or, for authorized reports, for the whole church.
async function readGivingAnalytics(user: Identity, memberId: string | null): Promise<GivingDay[]> {
  const response = await user.db.rpc("chms_giving_analytics", { p_member: memberId });
  if (user.auth || response.error?.code !== "PGRST202") return result(response);

  // The local demo can read older schemas before the analytics migration is installed.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
  const daily = new Map<string, GivingDay>();
  const pageSize = 200;
  let after: string | undefined;
  do {
    const records = user.db
      .from("contributions")
      .select(`id,given_on,${givingReversals},contribution_allocations(amount_cents,contribution_types(code),pledge_periods(pledges(kind)))`)
      .eq("status", "verified")
      .lte("given_on", today)
      .order("id")
      .limit(pageSize);
    if (memberId) records.eq("member_id", memberId);
    if (after) records.gt("id", after);
    const rows = result(await records.overrideTypes<AnalyticsContribution[], { merge: false }>()) ?? [];
    for (const row of rows) {
      const reversals = row.contribution_reversals;
      if (Array.isArray(reversals) ? reversals.length > 0 : Boolean(reversals)) continue;
      for (const allocation of row.contribution_allocations) {
        const day = daily.get(row.given_on) ?? {
          given_on: row.given_on, total_cents: 0, tithes: 0, offering: 0, pledge: 0, special_pledge: 0,
        };
        const amount = Number(allocation.amount_cents);
        const code = allocation.contribution_types?.code;
        const kind = allocation.pledge_periods?.pledges?.kind;
        day.total_cents += amount;
        if (code === "tithes" || code === "offering") day[code] += amount;
        if (kind === "regular") day.pledge += amount;
        if (kind === "special") day.special_pledge += amount;
        daily.set(row.given_on, day);
      }
    }
    after = rows.length === pageSize ? rows[rows.length - 1].id : undefined;
  } while (after);
  return [...daily.values()].sort((left, right) => left.given_on.localeCompare(right.given_on));
}

type DirectoryRow = {
  id: string;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  families: { families: { name: string } | null }[];
  departments: { departments: { name: string } | null; role: string }[];
  ministries: { ministries: { name: string } | null; role: string }[];
  prayers: { weekday: number }[];
  positions: { church_positions: { name: string } | null }[];
};

async function readAnnouncementFeed(user: Identity) {
  const review = canPublishAnnouncements(user);
  const list = user.db
    .from("announcements")
    .select("id,title,content,event_date,status,created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  const rows = result(await (review ? list : list.or(
    "status.eq.published,submitted_by_member_id.eq." + user.member.id,
  )));
  return { rows, review };
}

// Pick the records for the requested portal screen and check access before returning them.
export async function portalData(
  user: Identity,
  section: string,
  query: URLSearchParams,
) {
  const { db, member, id } = user;
  switch (section) {
    case "profile": {
      requirePermission(user, "member.read_self");
      const profile = result(await db.from("members")
        .select("first_name,last_name,member_number,email,contact,address")
        .eq("id", member.id)
        .eq("status", "active")
        .maybeSingle());
      if (!profile) throw new RequestError("Your member profile is unavailable.", 404);
      return {
        ...profile,
        signInEmail: user.signInEmail,
        canManageCredentials: canManageCredentials(user),
      };
    }
    case "announcements": {
      requirePermission(user, "member.directory");
      return readAnnouncementFeed(user);
    }
    case "calendar":
    case "booking-calendar": {
      const booking = section === "booking-calendar";
      if (booking) {
        if (!user.permissions.includes("reservation.approve")) requirePermission(user, "reservation.request");
      } else {
        requirePermission(user, "member.directory");
      }
      const month = Number(query.get("month"));
      if (!Number.isInteger(month) || month < 1 || month > 12)
        throw new RequestError("Choose a month.");
      const year = Number(query.get("year"));
      if (!Number.isInteger(year) || year < 2000 || year > 2099)
        throw new RequestError("Choose a valid calendar year.");
      const from = `${year}-${String(month).padStart(2, "0")}-01`;
      const nextMonth = month === 12 ? 1 : month + 1;
      const nextYear = month === 12 ? year + 1 : year;
      const until = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;
      const startsInManila = `${from}T00:00:00+08:00`;
      const endsInManila = `${until}T00:00:00+08:00`;
      const approved = db
        .from("reservations")
        .select("id,title,purpose,starts_at,ends_at")
        .eq("status", "approved")
        .lt("starts_at", endsInManila)
        .gt("ends_at", startsInManila)
        .order("starts_at");
      const [events, reservations, announcements, birthdays, announcementFeed] =
        await Promise.all([
          db
            .from("events")
            .select("id,title,description,starts_at,ends_at")
            .lt("starts_at", endsInManila)
            .or(`ends_at.gt.${startsInManila},and(ends_at.is.null,starts_at.gte.${startsInManila})`)
            .order("starts_at")
            .limit(100),
          booking ? approved : approved.limit(100),
          db
            .from("announcements")
            .select("id,title,content,event_date")
            .eq("status", "published")
            .gte("event_date", from)
            .lt("event_date", until)
            .order("event_date")
            .limit(100),
          booking ? undefined : db.rpc("chms_birthdays", { p_month: month }),
          !booking && query.get("include") === "announcement-feed" ? readAnnouncementFeed(user) : undefined,
        ]);
      return {
        events: result(events),
        reservations: result(reservations),
        announcements: result(announcements),
        birthdays: birthdays ? result(birthdays) : undefined,
        announcementFeed,
      };
    }
    case "directory": {
      requirePermission(user, "member.directory");
      const now = new Date().toISOString();
      const page = Number(query.get("page") || 1);
      if (!Number.isInteger(page) || page < 1 || page > 1000)
        throw new RequestError("Invalid directory page.");
      const weekday = query.get("weekday") || "";
      if (weekday && weekday !== "assigned" && !/^[0-5]$/.test(weekday))
        throw new RequestError("Choose a valid prayer day.");
      const department = query.get("department") || "";
      const ministry = query.get("ministry") || "";
      const groupId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
      if ((department && !groupId.test(department)) || (ministry && !groupId.test(ministry)))
        throw new RequestError("Choose a valid department or ministry.");

      const columns = [
        "id,first_name,last_name,birth_date",
        "families:family_members(families(name))",
        "departments:department_memberships(role,departments(name))",
        "ministries:ministry_memberships(role,ministries(name))",
        "prayers:prayer_assignments(weekday)",
        "positions:member_positions(church_positions(name))",
        ...(department ? ["department_filter:department_memberships!inner()"] : []),
        ...(ministry ? ["ministry_filter:ministry_memberships!inner()"] : []),
        ...(weekday ? ["prayer_filter:prayer_assignments!inner()"] : []),
      ].join(",");
      const directory = db.from("members").select(columns).eq("status", "active");
      const currentMemberships = ["families", "departments", "ministries", "prayers"];
      if (department) {
        directory.eq("department_filter.department_id", department);
        currentMemberships.push("department_filter");
      }
      if (ministry) {
        directory.eq("ministry_filter.ministry_id", ministry);
        currentMemberships.push("ministry_filter");
      }
      if (weekday) {
        if (weekday !== "assigned") directory.eq("prayer_filter.weekday", Number(weekday));
        currentMemberships.push("prayer_filter");
      }
      for (const table of currentMemberships) {
        directory
          .lte(table + ".start_at", now)
          .or("end_at.is.null,end_at.gt." + now, { referencedTable: table });
      }

      const nonNameCharacters = new RegExp("[^\\p{L}\\p{M}\\p{N}'’-]+", "gu");
      const terms = (query.get("search") || "").slice(0, 100)
        .split(nonNameCharacters)
        .filter(Boolean);
      for (const term of terms) {
        directory.or(`first_name.ilike.*${term}*,last_name.ilike.*${term}*`);
      }

      const [people, departments, ministries] = await Promise.all([
        directory
          .order("last_name")
          .order("first_name")
          .order("id")
          .range((page - 1) * 50, page * 50)
          .overrideTypes<DirectoryRow[], { merge: false }>(),
        db.from("departments").select("id,name").order("name"),
        db.from("ministries").select("id,name").order("name"),
      ]);
      const rows = result(people) ?? [];
      return {
        people: rows.slice(0, 50).map((row) => ({
          id: row.id,
          first_name: row.first_name,
          last_name: row.last_name,
          birthday: row.birth_date?.slice(5) ?? null,
          families: row.families.flatMap(({ families }) => families ? [families.name] : []),
          departments: row.departments.flatMap(({ departments, role }) => departments ? [{ name: departments.name, role }] : []),
          ministries: row.ministries.flatMap(({ ministries, role }) => ministries ? [{ name: ministries.name, role }] : []),
          prayerDays: row.prayers.map(({ weekday }) => weekday).sort((a, b) => a - b),
          positions: row.positions.flatMap(({ church_positions }) => church_positions ? [church_positions.name] : []),
        })),
        departments: result(departments) ?? [],
        ministries: result(ministries) ?? [],
        hasNext: rows.length > 50 && page < 1000,
      };
    }
    case "giving": {
      requirePermission(user, "giving.read_self");
      const records = db
        .from("contributions")
        .select(givingFields)
        .eq("member_id", member.id)
        .neq("status", "draft")
        .order("given_on", { ascending: false })
        .order("id")
        .limit(100);
      if (query.get("view") === "overview") return { rows: result(await records) };

      const [giving, balances, analytics] = await Promise.all([
        records,
        db.rpc("chms_balances", { p_member: member.id }),
        readGivingAnalytics(user, member.id),
      ]);
      return { rows: result(giving), balances: result(balances), analytics };
    }
    case "reservations": {
      const review = user.permissions.includes("reservation.approve");
      const request = user.permissions.includes("reservation.request");
      if (!review) requirePermission(user, "reservation.request");
      const list = db
        .from("reservations")
        .select("id,title,purpose,starts_at,ends_at,status,decision_note")
        .order("starts_at", { ascending: false })
        .limit(100);
      return {
        rows: result(
          await (review
            ? list
            : list.or(
                "status.eq.approved,requester_member_id.eq." + member.id,
              )),
        ),
        review,
        request,
      };
    }
    case "notifications": {
      requirePermission(user, "notifications.read_self");
      const inbox = (count?: "exact") =>
        db
          .from("notifications")
          .select("id,title,message,read_at,created_at", { count })
          .eq("account_id", id)
          .order("created_at", { ascending: false })
          .limit(100);
      const [recent, unread] = await Promise.all([
        inbox(),
        inbox("exact").is("read_at", null),
      ]);
      const unreadRows = result(unread) ?? [];
      const rows = new Map((result(recent) ?? []).map((row) => [row.id, row]));
      for (const row of unreadRows) rows.set(row.id, row);
      return {
        rows: [...rows.values()].sort((a, b) =>
          b.created_at.localeCompare(a.created_at),
        ),
        unreadCount: unread.count ?? unreadRows.length,
      };
    }
    case "member-record": {
      requirePermission(user, "members.manage");
      const memberId = uuid(query.get("id") || "");
      const record = result(
        await db.from("members").select(memberFields).eq("id", memberId).maybeSingle(),
      );
      if (!record) throw new RequestError("Member record not found.", 404);
      return record;
    }
    case "members": {
      if (!canOpenMemberManagement(user.permissions)) requirePermission(user, "members.manage");
      const canEdit = user.permissions.includes("members.manage");
      const [people, families, departments, ministries, positions] =
        await Promise.all([
          db
            .from("members")
            .select(canEdit ? memberFields : "id,member_number,first_name,last_name")
            .order("last_name")
            .order("id"),
          db.from("families").select("id,name").order("name"),
          db
            .from("departments")
            .select("id,name")
            .eq("active", true)
            .order("name"),
          db
            .from("ministries")
            .select("id,name")
            .eq("active", true)
            .order("name"),
          db.from("church_positions").select("id,name").order("name"),
        ]);
      return {
        people: result(people),
        families: result(families),
        departments: result(departments),
        ministries: result(ministries),
        positions: result(positions),
      };
    }
    case "finance": {
      if (
        !user.roles.includes("finance_admin") ||
        !["finance.record", "finance.verify", "finance.reports"].some((p) =>
          user.permissions.includes(p),
        )
      )
        throw new RequestError("Finance access required.", 403);
      if (query.get("view") === "analytics") {
        requirePermission(user, "finance.reports");
        return { analytics: await readGivingAnalytics(user, null) };
      }
      const memberFilter = query.get("member");
      const targetMember = memberFilter === null ? null : uuid(memberFilter);
      const records = db
        .from("contributions")
        .select(`${givingFields},members(id,first_name,last_name,member_number),contribution_allocations(id,type_id,amount_cents,pledge_period_id,event_fee_obligation_id)`)
        .neq("status", "draft");
      const peopleQuery = db.from("members")
        .select("id,first_name,last_name,member_number")
        .eq("status", "active")
        .order("last_name");
      const pledgeQuery = db.from("pledge_periods")
        .select("id,due_month,pledges!inner(member_id,type_id,title,active)")
        .eq("pledges.active", true)
        .order("due_month", { ascending: false });
      const feeQuery = db.from("event_fee_obligations")
        .select("id,member_id,event_fees!inner(title)")
        .order("created_at", { ascending: false });
      if (targetMember) {
        records.eq("member_id", targetMember);
        peopleQuery.eq("id", targetMember);
        pledgeQuery.eq("pledges.member_id", targetMember);
        feeQuery.eq("member_id", targetMember);
      }
      const financeLedger =
        user.permissions.includes("finance.record") ||
        user.permissions.includes("finance.verify");
      const financePage = Number(query.get("page") || 1);
      if (
        !Number.isInteger(financePage) ||
        financePage < 1 ||
        financePage > 1000
      )
        throw new RequestError("Invalid ledger page.");
      const year = query.get("year") || new Date().getFullYear().toString();
      if (!/^20\d{2}$/.test(year))
        throw new RequestError("Select a year between 2000 and 2099.");
      const canViewAnalytics = !targetMember && user.permissions.includes("finance.reports");
      const [giving, people, types, pledges, fees, report, analytics] = await Promise.all([
        financeLedger
          ? records
              .order("given_on", { ascending: false })
              .order("id")
              .range((financePage - 1) * 50, financePage * 50 - 1)
          : Promise.resolve({ data: [], error: null }),
        peopleQuery,
        db
          .from("contribution_types")
          .select("id,name,code,classification")
          .eq("active", true)
          .order("name"),
        pledgeQuery,
        feeQuery,
        canViewAnalytics
          ? db.rpc("chms_report", {
              p_from: year + "-01-01",
              p_before: Number(year) + 1 + "-01-01",
            })
          : Promise.resolve({ data: [], error: null }),
        canViewAnalytics
          ? readGivingAnalytics(user, null)
          : Promise.resolve(null),
      ]);
      return {
        rows: result(giving),
        people: result(people),
        types: result(types),
        pledgeTargets: result(pledges),
        feeTargets: result(fees),
        report: result(report),
        analytics,
      };
    }
    case "site": {
      requirePermission(user, "site.manage");
      return {
        rows: result(
          await db.from("site_content").select("key,value").in("key", siteKeys),
        ),
      };
    }
    case "security": {
      requirePermission(user, "security.roles");
      if (!user.roles.includes("super_admin"))
        throw new RequestError("Super Administrator access required.", 403);
      const [accounts, roles, assignments, audit] = await Promise.all([
        db
          .from("member_accounts")
          .select("id,account_status,members(first_name,last_name,member_number)"),
        db.from("system_roles").select("code,label").order("label"),
        db
          .from("account_role_assignments")
          .select("id,account_id,role_code")
          .is("ended_at", null),
        user.permissions.includes("security.audit")
          ? db
              .from("audit_logs")
              .select("id,action,entity,entity_id,created_at")
              .order("created_at", { ascending: false })
              .limit(100)
          : Promise.resolve({ data: [], error: null }),
      ]);
      return {
        accounts: result(accounts),
        roles: result(roles),
        assignments: result(assignments),
        audit: result(audit),
        backup: canCreateBackup(user) ? { database: Boolean(process.env.CHMS_BACKUP_DATABASE_URL) } : null,
      };
    }
    default:
      throw new RequestError("Section not found.", 404);
  }
}

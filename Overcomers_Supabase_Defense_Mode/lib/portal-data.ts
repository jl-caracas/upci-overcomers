import { type Identity, RequestError, requirePermission, result } from "./chms";

export const siteKeys = [
  "site_name",
  "hero_title",
  "hero_subtitle",
  "service_info",
  "location",
] as const;
export const receiptBucket = "chms-gcash-receipts";
const givingFields =
  "id,member_id,method,status,amount_cents,given_on,reference,current_receipt_id,rejection_reason,contribution_reversals(id)";
const memberFields =
  "id,member_number,first_name,last_name,birth_date,email,contact,membership_type,status";

export async function portalData(
  user: Identity,
  section: string,
  query: URLSearchParams,
) {
  const { db, member, id } = user;
  switch (section) {
    case "announcements": {
      requirePermission(user, "member.directory");
      const review =
        user.adminVerified &&
        user.roles.includes("media_admin") &&
        user.permissions.includes("announcement.review");
      const list = db
        .from("announcements")
        .select("id,title,content,event_date,status,created_at")
        .order("created_at", { ascending: false })
        .limit(100);
      return {
        rows: result(
          await (review
            ? list
            : list.or(
                "status.eq.published,submitted_by_member_id.eq." + member.id,
              )),
        ),
        review,
      };
    }
    case "calendar": {
      requirePermission(user, "member.directory");
      const month = Number(query.get("month"));
      if (!Number.isInteger(month) || month < 1 || month > 12)
        throw new RequestError("Choose a month.");
      const date = new Date().toISOString().slice(0, 10);
      const [events, reservations, announcements, birthdays] =
        await Promise.all([
          db
            .from("events")
            .select("id,title,description,starts_at,ends_at")
            .gte("starts_at", date)
            .order("starts_at")
            .limit(100),
          db
            .from("reservations")
            .select("id,title,starts_at,ends_at")
            .eq("status", "approved")
            .gte("ends_at", date)
            .order("starts_at")
            .limit(100),
          db
            .from("announcements")
            .select("id,title,event_date")
            .eq("status", "published")
            .gte("event_date", date)
            .order("event_date")
            .limit(100),
          db.rpc("chms_birthdays", { p_month: month }),
        ]);
      return {
        events: result(events),
        reservations: result(reservations),
        announcements: result(announcements),
        birthdays: result(birthdays),
      };
    }
    case "directory": {
      requirePermission(user, "member.directory");
      const now = new Date().toISOString();
      const page = Number(query.get("page") || 1);
      if (!Number.isInteger(page) || page < 1 || page > 1000)
        throw new RequestError("Invalid directory page.");
      const weekday = query.get("weekday");
      const prayerQuery = db
        .from("prayer_assignments")
        .select(
          "member_id,weekday,members!inner(id,first_name,last_name,status)",
        )
        .eq("members.status", "active")
        .lte("start_at", now)
        .or("end_at.is.null,end_at.gt." + now)
        .order("weekday")
        .range((page - 1) * 50, page * 50 - 1);
      const [people, prayers] = await Promise.all([
        db
          .from("members")
          .select("id,first_name,last_name")
          .eq("status", "active")
          .order("last_name")
          .order("id")
          .range((page - 1) * 50, page * 50 - 1),
        weekday === null || weekday === ""
          ? prayerQuery
          : prayerQuery.eq("weekday", weekday),
      ]);
      const organization = await Promise.all([
        db
          .from("family_members")
          .select("member_id,families(name)")
          .lte("start_at", now)
          .or("end_at.is.null,end_at.gt." + now),
        db
          .from("department_memberships")
          .select("member_id,role,departments(name)")
          .lte("start_at", now)
          .or("end_at.is.null,end_at.gt." + now),
        db
          .from("ministry_memberships")
          .select("member_id,role,ministries(name)")
          .lte("start_at", now)
          .or("end_at.is.null,end_at.gt." + now),
      ]);
      return {
        people: result(people),
        prayers: result(prayers),
        families: result(organization[0]),
        departments: result(organization[1]),
        ministries: result(organization[2]),
      };
    }
    case "giving": {
      requirePermission(user, "giving.read_self");
      const [giving, balances] = await Promise.all([
        db
          .from("contributions")
          .select(givingFields)
          .eq("member_id", member.id)
          .neq("status", "draft")
          .order("given_on", { ascending: false })
          .order("id")
          .limit(100),
        db.rpc("chms_balances", { p_member: member.id }),
      ]);
      return { rows: result(giving), balances: result(balances) };
    }
    case "reservations": {
      requirePermission(user, "reservation.request");
      const review =
        user.adminVerified &&
        (user.pastor || user.permissions.includes("reservation.approve"));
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
      };
    }
    case "notifications":
      requirePermission(user, "notifications.read_self");
      return {
        rows: result(
          await db
            .from("notifications")
            .select("id,title,message,read_at,created_at")
            .eq("account_id", id)
            .order("created_at", { ascending: false })
            .limit(100),
        ),
      };
    case "members": {
      requirePermission(user, "members.manage", true);
      const [people, families, departments, ministries, positions] =
        await Promise.all([
          db
            .from("members")
            .select(memberFields)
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
      if (!user.adminVerified)
        throw new RequestError(
          "Complete authenticator verification first.",
          403,
        );
      const records = db
        .from("contributions")
        .select(givingFields)
        .neq("status", "draft");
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
      const [giving, people, types, pledges, fees, report] = await Promise.all([
        financeLedger
          ? records
              .order("given_on", { ascending: false })
              .order("id")
              .range((financePage - 1) * 50, financePage * 50 - 1)
          : Promise.resolve({ data: [], error: null }),
        db
          .from("members")
          .select("id,first_name,last_name")
          .eq("status", "active")
          .order("last_name"),
        db
          .from("contribution_types")
          .select("id,name,code,classification")
          .eq("active", true)
          .order("name"),
        db
          .from("pledge_periods")
          .select("id,due_month,pledges!inner(member_id,type_id,title,active)")
          .eq("pledges.active", true)
          .order("due_month", { ascending: false }),
        db
          .from("event_fee_obligations")
          .select("id,member_id,event_fees!inner(title)")
          .order("created_at", { ascending: false }),
        user.permissions.includes("finance.reports")
          ? db.rpc("chms_report", {
              p_from: year + "-01-01",
              p_before: Number(year) + 1 + "-01-01",
            })
          : Promise.resolve({ data: [], error: null }),
      ]);
      return {
        rows: result(giving),
        people: result(people),
        types: result(types),
        pledgeTargets: result(pledges),
        feeTargets: result(fees),
        report: result(report),
      };
    }
    case "site": {
      requirePermission(user, "site.manage", true);
      return {
        rows: result(
          await db.from("site_content").select("key,value").in("key", siteKeys),
        ),
      };
    }
    case "security": {
      requirePermission(user, "security.roles", true);
      if (!user.roles.includes("super_admin"))
        throw new RequestError("Super Administrator access required.", 403);
      const [accounts, roles, assignments, audit] = await Promise.all([
        db
          .from("member_accounts")
          .select("id,account_status,members(first_name,last_name)"),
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
      };
    }
    default:
      throw new RequestError("Section not found.", 404);
  }
}

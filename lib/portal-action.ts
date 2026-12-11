import { randomUUID } from "node:crypto";
import { canPublishAnnouncements } from "./announcements";
import { type Identity, RequestError, requirePermission, result, uuid } from "./chms";
import { receiptBucket, siteKeys } from "./portal-data";

function note(input: FormData, key: string, max = 200, required = true) {
  const value = input.get(key);
  const trimmed = typeof value === "string" ? value.trim() : "";
  if ((required && !trimmed) || trimmed.length > max)
    throw new RequestError("Check the " + key.replaceAll("_", " ") + " field.");
  return trimmed;
}

function selection(input: FormData, key: string, required = true) {
  const value = note(input, key, 36, required);
  return value ? uuid(value) : null;
}
function choice(input: FormData, key: string, values: string[]) {
  const value = note(input, key);
  if (!values.includes(value))
    throw new RequestError("Choose a valid " + key.replaceAll("_", " ") + ".");
  return value;
}
function date(input: FormData, key: string, required = true) {
  const value = note(input, key, 10, required);
  if (!value) return null;
  const parsed = new Date(value + "T00:00:00.000Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(+parsed) ||
    parsed.toISOString().slice(0, 10) !== value
  )
    throw new RequestError("Enter a valid date.");
  return value;
}
function month(input: FormData, key: string) {
  const value = note(input, key, 7);
  if (!/^20\d\d-(0[1-9]|1[012])$/.test(value))
    throw new RequestError("Choose a valid month.");
  return value + "-01";
}
// Read the date and time from the form as Manila time, even if the browser is in another time zone.
function churchTime(input: FormData, key: string, required = true) {
  const value = note(input, key, 16, required);
  if (!value) return null;
  const time = new Date(value + ":00+08:00");
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) ||
    !Number.isFinite(+time) ||
    new Date(+time + 28_800_000).toISOString().slice(0, 16) !== value
  )
    throw new RequestError("Enter a valid Manila date and time.");
  return time.toISOString();
}
// Convert a peso amount to whole centavos so the database can add money exactly.
function cents(value: FormDataEntryValue | null) {
  if (
    typeof value !== "string" ||
    !/^\d{1,8}(\.\d{1,2})?$/.test(value) ||
    Number(value) <= 0
  )
    throw new RequestError(
      "Use a positive peso amount with up to two decimal places.",
    );
  const [pesos, centavos = ""] = value.split(".");
  return Number(pesos) * 100 + Number(centavos.padEnd(2, "0"));
}

// Check the receipt file’s size and contents before accepting the upload.
async function receiptImage(input: FormData) {
  const file = input.get("receipt");
  if (!(file instanceof File) || file.size < 12 || file.size > 4_194_304)
    throw new RequestError("Select a PNG, JPEG or WebP image up to 4 MB.");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
    return { bytes, mime: "image/png", ext: "png" };
  if (bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")))
    return { bytes, mime: "image/jpeg", ext: "jpg" };
  if (
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  )
    return { bytes, mime: "image/webp", ext: "webp" };
  throw new RequestError("Select a supported receipt image.");
}

function updated<T>(row: T | null) {
  if (!row)
    throw new RequestError(
      "The record has already changed or is unavailable. Refresh and try again.",
      409,
    );
  return row;
}

function announcementFields(input: FormData) {
  return {
    title: note(input, "title"),
    content: note(input, "content", 4000),
    event_date: date(input, "event_date", false),
  };
}

function eventFields(input: FormData) {
  const starts_at = churchTime(input, "starts_at")!;
  const ends_at = churchTime(input, "ends_at", false);
  if (ends_at && ends_at <= starts_at) throw new RequestError("The event must end after it starts.");
  return { title: note(input, "title"), description: note(input, "description", 3000, false), starts_at, ends_at };
}

// Handle submitted forms. Each action checks permissions and validates its inputs before changing records.
export async function portalAction(
  user: Identity,
  action: string,
  input: FormData,
) {
  const { db, id, member } = user;
  const when = new Date().toISOString();
  switch (action) {
    case "save-profile": {
      requirePermission(user, "member.read_self");
      requirePermission(user, "member.edit_basic");
      const email = note(input, "email", 254, false);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new RequestError("Enter a valid contact email address.");
      }
      updated(result(await db.from("members").update({
        email: email || null,
        contact: note(input, "contact", 50, false) || null,
        address: note(input, "address", 500, false) || null,
      }).eq("id", member.id).eq("status", "active").select("id").maybeSingle()));
      return;
    }
    case "submit-announcement": {
      requirePermission(user, "announcement.submit");
      const publish = canPublishAnnouncements(user);
      result(
        await db.from("announcements").insert({
          ...announcementFields(input),
          submitted_by_member_id: member.id,
          status: publish ? "published" : "pending",
          published_at: publish ? when : null,
          decided_by: publish ? id : null,
        }),
      );
      return;
    }
    case "edit-announcement":
    case "delete-announcement": {
      if (!canPublishAnnouncements(user)) {
        throw new RequestError("Only Media Administrators can manage announcements.", 403, "permission_denied");
      }
      const announcementId = selection(input, "id");
      const table = db.from("announcements");
      const change = action === "edit-announcement" ? table.update(announcementFields(input)) : table.delete();
      updated(result(await change.eq("id", announcementId).select("id").maybeSingle()));
      return;
    }
    case "review-announcement": {
      requirePermission(user, "announcement.review");
      if (!user.roles.includes("media_admin"))
        throw new RequestError(
          "Only Media Administrators can publish announcements.",
          403,
        );
      const status = choice(input, "status", ["published", "rejected"]);
      updated(
        result(
          await db
            .from("announcements")
            .update({
              status,
              decided_by: id,
              published_at: status === "published" ? when : null,
            })
            .eq("id", selection(input, "id"))
            .eq("status", "pending")
            .select("id")
            .maybeSingle(),
        ),
      );
      return;
    }
    case "create-event":
      requirePermission(user, "events.manage");
      result(
        await db
          .from("events")
          .insert({ ...eventFields(input), created_by: id }),
      );
      return;
    case "edit-event":
    case "delete-event": {
      requirePermission(user, "events.manage");
      const eventId = selection(input, "id");
      const table = db.from("events");
      const change = action === "edit-event" ? table.update(eventFields(input)) : table.delete();
      const response = await change.eq("id", eventId).select("id").maybeSingle();
      if (action === "delete-event" && ["23001", "23503"].includes(response.error?.code ?? "")) {
        throw new RequestError("An event collection is linked to this event. The event can still be edited.", 409);
      }
      updated(result(response));
      return;
    }
    case "request-reservation":
      requirePermission(user, "reservation.request");
      result(
        await db
          .from("reservations")
          .insert({
            title: note(input, "title"),
            purpose: note(input, "purpose", 1000),
            starts_at: churchTime(input, "starts_at"),
            ends_at: churchTime(input, "ends_at"),
            requester_member_id: member.id,
          }),
      );
      return;
    // Only pending requests can be decided. The database also blocks overlapping approved bookings.
    case "review-reservation":
      requirePermission(user, "reservation.approve");
      updated(
        result(
          await db
            .from("reservations")
            .update({
              status: choice(input, "status", ["approved", "rejected"]),
              decision_note: note(input, "decision_note", 1000, false),
              decided_by: id,
              decided_at: when,
            })
            .eq("id", selection(input, "id"))
            .eq("status", "pending")
            .select("id")
            .maybeSingle(),
        ),
      );
      return;
    case "read-notification":
      requirePermission(user, "notifications.read_self");
      result(
        await db
          .from("notifications")
          .update({ read_at: when })
          .eq("id", selection(input, "id"))
          .eq("account_id", id)
          .is("read_at", null),
      );
      return;
    case "save-member":
      requirePermission(user, "members.manage");
      result(
        await db.rpc("chms_save_member", {
          p_id: selection(input, "id", false),
          p_actor: id,
          p_fields: {
            member_number: note(input, "member_number", 40),
            first_name: note(input, "first_name", 100),
            last_name: note(input, "last_name", 100),
            birth_date: date(input, "birth_date", false),
            email: note(input, "email", 254, false) || null,
            contact: note(input, "contact", 50, false) || null,
            status: choice(input, "status", [
              "active",
              "inactive",
              "transferred",
              "deceased",
            ]),
            membership_type: choice(input, "membership_type", [
              "in_covenant",
              "regular_attendee",
            ]),
          },
        }),
      );
      return;
    case "create-group": {
      requirePermission(user, "organization.manage");
      const table = choice(input, "group", [
        "families",
        "departments",
        "ministries",
      ]);
      result(await db.from(table).insert({ name: note(input, "name") }));
      return;
    }
    case "assign-group": {
      const kind = choice(input, "kind", [
        "family",
        "department",
        "ministry",
        "prayer",
      ]);
      requirePermission(
        user,
        kind === "prayer" ? "prayer.manage" : "organization.manage",
      );
      result(
        await db.rpc("chms_assign_group", {
          p_kind: kind,
          p_member: selection(input, "member"),
          p_group: selection(input, "group", kind !== "prayer"),
          p_role:
            kind === "department" || kind === "ministry"
              ? choice(input, "role", ["member", "assistant_leader", "leader"])
              : null,
          p_weekday:
            kind === "prayer"
              ? Number(choice(input, "weekday", ["0", "1", "2", "3", "4", "5"]))
              : null,
        }),
      );
      return;
    }
    case "link-account": {
      requirePermission(user, "members.invite");
      const memberId = uuid(note(input, "member", 36));
      const account = note(input, "account", 254);
      let accountId: string;
      if (account.includes("@")) {
        const email = account.toLowerCase();
        const member = result(await db.from("members").select("email").eq("id", memberId).maybeSingle());
        if (member?.email?.trim().toLowerCase() !== email)
          throw new RequestError("The email must match the selected member's record.");
        const matches: string[] = [];
        const perPage = 100;
        for (let page = 1; ; page++) {
          const { data, error } = await db.auth.admin.listUsers({ page, perPage });
          if (error) throw new RequestError("Could not look up the registered account. Try again.", 502);
          matches.push(...data.users.filter((authUser) => authUser.email?.toLowerCase() === email).map((authUser) => authUser.id));
          if (matches.length > 1 || data.users.length < perPage) break;
        }
        if (matches.length !== 1)
          throw new RequestError(matches.length ? "More than one account matches. Use the approved account's user ID." : "No registered account matches that email.");
        accountId = matches[0];
      } else {
        accountId = uuid(account);
        const { data: authUser, error } = await db.auth.admin.getUserById(accountId);
        if (error || !authUser.user?.email)
          throw new RequestError("The registered account could not be found.");
      }
      result(
        await db.rpc("chms_link_account", {
          p_actor: id,
          p_member: memberId,
          p_account: accountId,
        }),
      );
      return;
    }
    case "assign-position": {
      requirePermission(user, "organization.manage");
      const memberId = selection(input, "member");
      const positionId = selection(input, "position");
      const operation = choice(input, "operation", ["assign", "remove"]);
      const position = result(
        await db
          .from("church_positions")
          .select("name")
          .eq("id", positionId)
          .single(),
      );
      if (!position) throw new RequestError("Position not found.", 404);
      if (position.name.toLowerCase() === "pastor")
        requirePermission(user, "security.roles");
      if (operation === "assign") {
        result(
          await db
            .from("member_positions")
            .upsert(
              { member_id: memberId, position_id: positionId },
              { ignoreDuplicates: true },
            ),
        );
      } else {
        result(
          await db
            .from("member_positions")
            .delete()
            .eq("member_id", memberId)
            .eq("position_id", positionId),
        );
      }
      return;
    }
    case "create-category": {
      requirePermission(user, "finance.record");
      const name = note(input, "name", 80);
      const code = note(input, "code", 40).toLowerCase();
      if (!/^[a-z][a-z0-9_]*$/.test(code))
        throw new RequestError(
          "Use lowercase letters, numbers and underscores for the code, starting with a letter.",
        );
      result(
        await db
          .from("contribution_types")
          .insert({
            name,
            code,
            classification: choice(input, "classification", [
              "donation",
              "pledge",
              "event_fee",
            ]),
          }),
      );
      return;
    }
    // Save the gift and all its parts in one database operation so a partial gift cannot be recorded.
    case "record-giving":
    case "correct-cash-giving": {
      requirePermission(user, "finance.record");
      const correcting = action === "correct-cash-giving";
      if (correcting) requirePermission(user, "finance.reverse");
      const types = input.getAll("type");
      const amounts = input.getAll("amount");
      const pledges = input.getAll("pledge_period");
      const fees = input.getAll("fee_obligation");
      if (
        types.length < 1 ||
        types.length > 20 ||
        amounts.length !== types.length
      )
        throw new RequestError("Enter between 1 and 20 allocations.");
      const lines = types.map((type, i) => ({
        type_id: uuid(String(type)),
        amount_cents: cents(amounts[i]),
        pledge_period_id: pledges[i] ? uuid(String(pledges[i])) : null,
        event_fee_obligation_id: fees[i] ? uuid(String(fees[i])) : null,
      }));
      const fields = {
        p_id: selection(input, "request_id"),
        p_actor: id,
        p_member: selection(input, "member", false),
        p_date: date(input, "given_on"),
        p_reference: note(input, "reference", 100, false) || null,
        p_lines: lines,
      };
      if (correcting) {
        const reason = note(input, "reason", 1000);
        if (reason.length < 5) throw new RequestError("Enter a reason of at least 5 characters.");
        const correction = await db.rpc("chms_correct_cash_giving", {
          ...fields,
          p_original: selection(input, "id"),
          p_reason: reason,
        });
        if (correction.error?.code === "PGRST202")
          throw new RequestError("Cash corrections require Supabase migration 011.", 503);
        result(correction);
      } else {
        result(await db.rpc("chms_record_giving", {
          ...fields,
          p_method: choice(input, "method", ["cash", "gcash"]),
        }));
      }
      return;
    }
    case "create-pledge": {
      requirePermission(user, "finance.pledges");
      const frequency = choice(input, "frequency", ["monthly", "one_time"]);
      const start = month(input, "start_month");
      result(
        await db.rpc("chms_create_pledge", {
          p_actor: id,
          p_member: selection(input, "member"),
          p_type: selection(input, "type"),
          p_title: note(input, "title"),
          p_kind: choice(input, "kind", ["regular", "special"]),
          p_frequency: frequency,
          p_from: start,
          p_through:
            frequency === "monthly" ? month(input, "end_month") : start,
          p_expected: cents(input.get("amount")),
        }),
      );
      return;
    }
    case "create-fee": {
      requirePermission(user, "finance.event_fees");
      const fee = {
        p_title: note(input, "title"),
        p_amount: cents(input.get("amount")),
      };
      if (input.get("all_participants") === "true") {
        const created = await db.rpc("chms_create_event_fee_for_all_members", fee);
        if (created.error?.code === "22023")
          throw new RequestError("There are no active members to add.", 422);
        result(created);
        return;
      }
      result(
        await db.rpc("chms_create_event_fee", {
          ...fee,
          p_members: input
            .getAll("participants")
            .map((value) => uuid(String(value))),
          p_event: null,
        }),
      );
      return;
    }
    // Only the giver can attach a receipt to their own GCash transaction when it is waiting for one.
    case "upload-receipt": {
      requirePermission(user, "giving.receipt_upload");
      const contribution = selection(input, "id");
      const giving = result(
        await db
          .from("contributions")
          .select("status,method")
          .eq("id", contribution)
          .eq("member_id", member.id)
          .maybeSingle(),
      );
      if (
        !giving ||
        giving.method !== "gcash" ||
        !["pending_receipt", "rejected"].includes(giving.status)
      ) {
        throw new RequestError(
          "This giving record is not awaiting your receipt.",
          409,
        );
      }
      const { bytes, mime, ext } = await receiptImage(input);
      const path = contribution + "/" + randomUUID() + "." + ext;
      const bucket = db.storage.from(receiptBucket);
      result(
        await bucket.upload(path, bytes, { contentType: mime, upsert: false }),
      );
      const linked = await db.rpc("chms_attach_receipt", {
        p_contribution: contribution,
        p_account: id,
        p_path: path,
        p_content_type: mime,
      });
      // Clean up a definite transaction rejection. An ambiguous network failure could have committed.
      if (linked.error?.code && /^(22|23|42|PGRST20[024]$)/.test(linked.error.code))
        await bucket.remove([path]);
      result(linked);
      return;
    }
    // Check that Finance is deciding the same receipt that is still waiting for review.
    case "review-receipt": {
      requirePermission(user, "finance.verify");
      const status = choice(input, "status", ["verified", "rejected"]);
      if (status === "verified" && input.get("confirmed") !== "on")
        throw new RequestError(
          "Confirm that you checked the received GCash transfer.",
        );
      const values =
        status === "verified"
          ? { status, verified_by: id, verified_at: when }
          : {
              status,
              rejection_reason: note(input, "reason", 1000),
              rejected_by: id,
              rejected_at: when,
            };
      updated(
        result(
          await db
            .from("contributions")
            .update(values)
            .eq("id", selection(input, "id"))
            .eq("current_receipt_id", selection(input, "receipt_id"))
            .eq("status", "pending_verification")
            .select("id")
            .maybeSingle(),
        ),
      );
      return;
    }
    case "reverse-giving":
      requirePermission(user, "finance.reverse");
      result(
        await db
          .from("contribution_reversals")
          .insert({
            contribution_id: selection(input, "id"),
            reason: note(input, "reason", 1000),
            reversed_by: id,
          }),
      );
      return;
    case "change-role": {
      requirePermission(user, "security.roles");
      if (!user.roles.includes("super_admin"))
        throw new RequestError("Super Administrator access required.", 403);
      result(
        await db.rpc("chms_change_role", {
          p_actor: id,
          p_account: selection(input, "account"),
          p_role: note(input, "role", 40),
          p_grant: choice(input, "operation", ["grant", "revoke"]) === "grant",
        }),
      );
      return;
    }
    case "save-site":
      requirePermission(user, "site.manage");
      result(
        await db.from("site_content").upsert(
          siteKeys.map((key) => ({
            key,
            value: note(input, key, 1200, key === "site_name"),
            updated_by: id,
            updated_at: when,
          })),
        ),
      );
      return;
    default:
      throw new RequestError("Action not found.", 404);
  }
}

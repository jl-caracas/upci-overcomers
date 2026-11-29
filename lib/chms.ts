import { promisify } from "node:util";
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { defenseAccounts } from "./defense";
import { demoAccounts, localDemoEnabled } from "./demo-login";
import { authClient, database } from "./supabase";

export class RequestError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}

export function result<T>({
  data,
  error,
}: {
  data: T;
  error: { code?: string; message: string } | null;
}): T {
  if (error) {
    if (error.code === "23P01")
      throw new RequestError(
        "This assignment or booking overlaps an existing record.",
        409,
      );
    if (error.code === "23505")
      throw new RequestError(
        "A record with these details already exists.",
        409,
      );
    if (
      error.code === "23514" ||
      error.code === "23503" ||
      error.code === "22023"
    ) {
      throw new RequestError(
        "The record does not meet the database rules. Check the dates, amounts and linked records.",
        422,
      );
    }
    if (error.code === "42501")
      throw new RequestError("This operation is restricted.", 403);
    throw new RequestError("Supabase could not complete this request.", 502);
  }
  return data;
}

async function demoIdentity() {
  const jar = await cookies();
  const email = jar.get("demo_email")?.value;
  if (!email || !demoAccounts.some((account) => account.email === email))
    throw new RequestError("Please sign in.", 401);

  const db = database();
  const memberResult = await db
    .from("members")
    .select("id,first_name,last_name,status,membership_type,email")
    .eq("email", email.toLowerCase())
    .maybeSingle();
  if (memberResult.error || !memberResult.data) {
    throw new RequestError("Account not found.", 404);
  }
  const member = memberResult.data;
  if (member.status !== "active") {
    throw new RequestError("This membership is not active.", 403);
  }

  const accountResult = await db
    .from("member_accounts")
    .select("id,account_status")
    .eq("member_id", member.id)
    .maybeSingle();
  if (accountResult.error || !accountResult.data) {
    throw new RequestError("Account not linked.", 404);
  }
  const account = accountResult.data;
  if (account.account_status !== "active") {
    throw new RequestError("This account has not been approved for portal access.", 403);
  }

  const [rolesResult, positionsResult] = await Promise.all([
    db
      .from("account_role_assignments")
      .select("role_code")
      .eq("account_id", account.id)
      .is("ended_at", null),
    db
      .from("member_positions")
      .select("church_positions!inner(name)")
      .eq("member_id", member.id),
  ]);

  const roles = (rolesResult.data ?? []).map((r) => r.role_code as string);
  const permissions = roles.length
    ? (
        await db
          .from("role_permissions")
          .select("permission_code")
          .in("role_code", roles)
      ).data?.map((r) => r.permission_code as string) ?? []
    : [];

  const pastor = (positionsResult.data ?? []).some((r) => {
    const positions = r.church_positions as unknown as
      | { name: string }
      | { name: string }[];
    return [positions]
      .flat()
      .some((position) => position.name.toLowerCase() === "pastor");
  });

  return {
    auth: null,
    db,
    id: account.id,
    member,
    roles,
    permissions,
    pastor,
    credential: null,
    unlocked: true,
    adminVerified: true,
    inDefenseSession: false,
    sessionId: randomUUID(),
    aal: "aal2",
  };
}

export async function identity(
  existingAuth?: Awaited<ReturnType<typeof authClient>>,
  requestUrl?: URL,
) {
  if (!existingAuth && localDemoEnabled(requestUrl)) {
    return await demoIdentity();
  }
  const auth = existingAuth ?? (await authClient());
  const { data: user, error } = await auth.auth.getUser();
  if (
    error &&
    ((!error.status && error.name !== "AuthSessionMissingError") ||
      (error.status ?? 0) >= 500)
  )
    throw new RequestError(
      "The sign-in service is temporarily unavailable. Try again.",
      503,
    );
  if (!user.user || error) throw new RequestError("Sign in to continue.", 401);
  const claims = (await auth.auth.getClaims()).data?.claims;
  if (!claims?.session_id || claims.sub !== user.user.id)
    throw new RequestError("Sign in again.", 401);
  const db = database();
  const id = user.user.id;
  const account = result(
    await db
      .from("member_accounts")
      .select("member_id,account_status")
      .eq("id", id)
      .maybeSingle(),
  );
  if (!account)
    throw new RequestError("Waiting for membership approval.", 403, "membership_pending");
  if (account.account_status !== "active")
    throw new RequestError(
      "This account has not been approved for portal access.",
      403,
    );
  const [memberResult, rolesResult, positionsResult] = await Promise.all([
    db
      .from("members")
      .select("id,first_name,last_name,status")
      .eq("id", account.member_id)
      .single(),
    db
      .from("account_role_assignments")
      .select("role_code")
      .eq("account_id", id)
      .is("ended_at", null)
      .lte("granted_at", new Date().toISOString()),
    db
      .from("member_positions")
      .select("church_positions!inner(name)")
      .eq("member_id", account.member_id),
  ]);
  const member = result(memberResult);
  if (!member || member.status !== "active")
    throw new RequestError("This membership is not active.", 403);
  const roles = (result(rolesResult) ?? []).map((r) => r.role_code as string);
  const permissions = roles.length
    ? (
        result(
          await db
            .from("role_permissions")
            .select("permission_code")
            .in("role_code", roles),
        ) ?? []
      ).map((r) => r.permission_code as string)
    : [];
  const pastor = (result(positionsResult) ?? []).some((r) => {
    const positions = r.church_positions as unknown as
      | { name: string }
      | { name: string }[];
    return [positions]
      .flat()
      .some((position) => position.name.toLowerCase() === "pastor");
  });
  const credential = result(
    await db
      .from("member_pin_credentials")
      .select(
        "pin_verifier,credential_version,failed_attempts,locked_until,changed_at",
      )
      .eq("account_id", id)
      .maybeSingle(),
  );
  const now = new Date().toISOString();
  const sessionId = claims.session_id as string;
  const unlocked =
    credential &&
    result(
      await db
        .from("pin_unlock_sessions")
        .select("account_id")
        .eq("account_id", id)
        .eq("auth_session_id", sessionId)
        .eq("credential_version", credential.credential_version)
        .is("revoked_at", null)
        .gt("expires_at", now)
        .maybeSingle(),
    );
  const authenticators = claims.amr ?? [];
  const totpVerified = authenticators.some(
    (entry) =>
      typeof entry !== "string" &&
      ["totp", "mfa/totp"].includes(entry.method) &&
      entry.timestamp >= Date.now() / 1000 - 8 * 3600,
  );
  const aal = claims.aal === "aal2" && totpVerified ? "aal2" : "aal1";
  const defenseAccount =
    requestUrl &&
    defenseAccounts(requestUrl).find(
      (entry) =>
        entry.userId === id && entry.email === user.user.email?.toLowerCase(),
    );
  const inDefenseSession = Boolean(
    defenseAccount &&
    roles.includes(defenseAccount.role) &&
    authenticators.some(
      (entry) =>
        (typeof entry === "string" ? entry : entry.method) === "password",
    ),
  );
  return {
    auth,
    db,
    id,
    member,
    roles,
    permissions,
    pastor,
    credential,
    unlocked: Boolean(unlocked) || inDefenseSession,
    adminVerified: aal === "aal2" || inDefenseSession,
    inDefenseSession,
    sessionId,
    aal,
  };
}

export type Identity = Awaited<ReturnType<typeof identity>>;

export function requirePermission(
  user: Identity,
  permission: string,
  admin = false,
) {
  const allowed =
    user.permissions.includes(permission) ||
    (permission === "reservation.approve" && user.pastor);
  if (!allowed)
    throw new RequestError(
      "Your account does not have access to this feature.",
      403,
    );
  if (admin && !user.adminVerified)
    throw new RequestError("Complete authenticator verification first.", 403);
}

const derive = promisify(scrypt);
async function pinHash(pin: string, salt: string) {
  const pepper = process.env.CHMS_PIN_PEPPER;
  if (!pepper || pepper.length < 32)
    throw new RequestError(
      "PIN security is not configured on the server.",
      503,
    );
  return (await derive(pin + pepper, salt, 64)) as Buffer;
}

export async function unlock(user: Identity, pin: string) {
  if (!/^\d{6}$/.test(pin)) throw new RequestError("Enter a six-digit PIN.");
  const { db, id, credential } = user;
  const now = new Date();
  if (credential?.locked_until && new Date(credential.locked_until) > now) {
    throw new RequestError("Too many attempts. Try again in 15 minutes.", 429);
  }
  if (!credential) {
    const salt = randomBytes(24).toString("hex");
    const verifier = (await pinHash(pin, salt)).toString("hex");
    result(
      await db
        .from("member_pin_credentials")
        .insert({ account_id: id, pin_verifier: salt + ":" + verifier }),
    );
  } else {
    const [salt, verifier] = credential.pin_verifier.split(":");
    if (!salt || !/^[a-f0-9]{128}$/.test(verifier || ""))
      throw new RequestError(
        "This PIN needs to be reset by an administrator.",
        409,
      );
    const valid = timingSafeEqual(
      await pinHash(pin, salt),
      Buffer.from(verifier, "hex"),
    );
    const attempts = credential.locked_until
      ? 1
      : credential.failed_attempts + 1;
    const lock = !valid && attempts >= 5;
    let update = db
      .from("member_pin_credentials")
      .update({
        failed_attempts: valid ? 0 : attempts,
        locked_until: lock
          ? new Date(now.getTime() + 900_000).toISOString()
          : null,
      })
      .eq("account_id", id)
      .eq("credential_version", credential.credential_version)
      .eq("changed_at", credential.changed_at)
      .eq("failed_attempts", credential.failed_attempts);
    update = credential.locked_until
      ? update.eq("locked_until", credential.locked_until)
      : update.is("locked_until", null);
    if (!result(await update.select("account_id").maybeSingle()))
      throw new RequestError(
        "Another PIN attempt just completed. Try again.",
        409,
      );
    if (!valid)
      throw new RequestError(
        lock
          ? "Too many attempts. Try again in 15 minutes."
          : "The PIN did not match.",
        lock ? 429 : 400,
      );
  }
  result(
    await db.from("pin_unlock_sessions").upsert({
      account_id: id,
      auth_session_id: user.sessionId,
      unlocked_at: now.toISOString(),
      expires_at: new Date(now.getTime() + 8 * 3_600_000).toISOString(),
      revoked_at: null,
      credential_version: credential?.credential_version ?? 1,
    }),
  );
}

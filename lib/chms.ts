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

export function uuid(value: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
    throw new RequestError("Select a valid record.");
  return value;
}

// Return the database result or translate a known failure into a message for the portal.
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
      .is("ended_at", null)
      .lte("granted_at", new Date().toISOString()),
    db
      .from("member_positions")
      .select("church_positions!inner(name)")
      .eq("member_id", member.id),
  ]);

  const roles = (result(rolesResult) ?? []).map((r) => r.role_code as string).sort();
  const permissions = await readPermissions(db, roles);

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
    signInEmail: null,
    db,
    id: account.id,
    member,
    roles,
    permissions,
    pastor,
    credential: null,
    unlocked: true,
    inDefenseSession: false,
    sessionId: randomUUID(),
  };
}

async function readPermissions(db: ReturnType<typeof database>, roles: string[]) {
  if (!roles.length) return [];
  const grants = result(await db
    .from("role_permissions")
    .select("role_code,permission_code")
    .in("role_code", roles)) ?? [];
  // Editing member records requires a Membership Administrator assignment, including on a Super Admin account.
  return [...new Set(grants
    .filter(({ role_code, permission_code }) => permission_code !== "members.manage" || role_code === "membership_admin")
    .map(({ permission_code }) => permission_code as string))].sort();
}

// Confirm who is signed in, check membership, and load the account’s roles and PIN unlock status.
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
  const roles = (result(rolesResult) ?? []).map((r) => r.role_code as string).sort();
  const permissions = await readPermissions(db, roles);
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
    signInEmail: user.user.email ?? null,
    db,
    id,
    member,
    roles,
    permissions,
    pastor,
    credential,
    unlocked: Boolean(unlocked) || inDefenseSession,
    inDefenseSession,
    sessionId,
  };
}

export type Identity = Awaited<ReturnType<typeof identity>>;

export function canCreateBackup(user: Identity) {
  return Boolean(user.auth && user.unlocked && !user.inDefenseSession &&
    user.roles.includes("super_admin") && user.permissions.includes("security.roles"));
}

export function canManageCredentials(user: Identity) {
  return Boolean(user.auth && !user.inDefenseSession);
}

// Stop the request if the account lacks permission for this action, even if it reaches the server directly.
export function requirePermission(
  user: Identity,
  permission: string,
) {
  if (!user.permissions.includes(permission))
    throw new RequestError(
      "Your account does not have access to this feature.",
      403,
      "permission_denied",
    );
}

const derive = promisify(scrypt);
// Turn the PIN into a verifier so the original digits do not need to be stored.
async function pinHash(pin: string, salt: string) {
  const pepper = process.env.CHMS_PIN_PEPPER;
  if (!pepper || pepper.length < 32)
    throw new RequestError(
      "PIN security is not configured on the server.",
      503,
    );
  return (await derive(pin + pepper, salt, 64)) as Buffer;
}

function validatePin(pin: string) {
  if (!/^\d{6}$/.test(pin)) throw new RequestError("Enter a six-digit PIN.");
}

async function createPinVerifier(pin: string) {
  const salt = randomBytes(24).toString("hex");
  return salt + ":" + (await pinHash(pin, salt)).toString("hex");
}

// Use the same attempt limit and compare-and-swap for unlocks and PIN changes.
async function checkPin(
  user: Identity,
  credential: NonNullable<Identity["credential"]>,
  pin: string,
  now: Date,
  newPin?: string,
) {
  if (credential.locked_until && new Date(credential.locked_until) > now) {
    throw new RequestError("Too many attempts. Try again in 15 minutes.", 429);
  }
  const [salt, verifier] = credential.pin_verifier.split(":");
  if (!salt || !/^[a-f0-9]{128}$/.test(verifier || "")) {
    throw new RequestError("This PIN needs to be reset by an administrator.", 409);
  }
  const valid = timingSafeEqual(await pinHash(pin, salt), Buffer.from(verifier, "hex"));
  const attempts = credential.locked_until ? 1 : credential.failed_attempts + 1;
  const lock = !valid && attempts >= 5;
  const replacement = valid && newPin !== undefined ? {
    pin_verifier: await createPinVerifier(newPin),
    credential_version: credential.credential_version + 1,
    changed_at: now.toISOString(),
  } : {};
  let update = user.db.from("member_pin_credentials").update({
    ...replacement,
    failed_attempts: valid ? 0 : attempts,
    locked_until: lock ? new Date(now.getTime() + 900_000).toISOString() : null,
  }).eq("account_id", user.id)
    .eq("credential_version", credential.credential_version)
    .eq("changed_at", credential.changed_at)
    .eq("failed_attempts", credential.failed_attempts);
  update = credential.locked_until
    ? update.eq("locked_until", credential.locked_until)
    : update.is("locked_until", null);
  if (!result(await update.select("account_id").maybeSingle())) {
    throw new RequestError("Another PIN attempt just completed. Try again.", 409);
  }
  if (!valid) {
    throw new RequestError(
      lock ? "Too many attempts. Try again in 15 minutes." : "The PIN did not match.",
      lock ? 429 : 400,
    );
  }
}

export async function changePin(user: Identity, currentPin: string, newPin: string) {
  validatePin(currentPin);
  validatePin(newPin);
  if (currentPin === newPin) throw new RequestError("Choose a different PIN.");
  if (!user.credential) throw new RequestError("Set your portal PIN first.", 409);
  // Unlocks issued for earlier versions stop working as soon as the credential changes.
  await checkPin(user, user.credential, currentPin, new Date(), newPin);
}

// Set or check the PIN and unlock this browser session.
export async function unlock(user: Identity, pin: string) {
  validatePin(pin);
  const { db, id, credential } = user;
  const now = new Date();
  if (!credential) {
    result(
      await db
        .from("member_pin_credentials")
        .insert({ account_id: id, pin_verifier: await createPinVerifier(pin) }),
    );
  } else {
    await checkPin(user, credential, pin, now);
  }
  const version = credential?.credential_version ?? 1;
  const values = {
    unlocked_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 8 * 3_600_000).toISOString(),
    revoked_at: null,
    credential_version: version,
  };
  const inserted = result(await db.from("pin_unlock_sessions").upsert({
    account_id: id,
    auth_session_id: user.sessionId,
    ...values,
  }, { ignoreDuplicates: true }).select("account_id").maybeSingle());
  if (!inserted) {
    // An unlock already in flight must not overwrite one made with a newer PIN.
    result(await db.from("pin_unlock_sessions").update(values)
      .eq("account_id", id)
      .eq("auth_session_id", user.sessionId)
      .lte("credential_version", version));
  }
}

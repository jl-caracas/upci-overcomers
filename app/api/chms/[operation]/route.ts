import { after, NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  canManageCredentials,
  changePin,
  identity,
  RequestError,
  requirePermission,
  result,
  unlock,
  uuid,
} from "@/lib/chms";
import { portalAction } from "@/lib/portal-action";
import { portalData, receiptBucket, siteKeys } from "@/lib/portal-data";
import { defenseAccounts, defenseOptions } from "@/lib/defense";
import { demoAccounts, demoPassword, localDemoEnabled } from "@/lib/demo-login";
import { authClient, database, transientAuthClient } from "@/lib/supabase";
import { addPushDevice, deliverPendingPushes, deviceNotificationKey, findPushDevice, removePushDevice, sendDeviceTest } from "@/lib/web-push";

// Tell browsers and shared services not to save copies of portal responses.
const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};
type Context = { params: Promise<{ operation: string }> };

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: privateHeaders });
}
// Show expected errors in plain language and keep unexpected server details private.
function failure(error: unknown) {
  if (error instanceof RequestError)
    return json({ error: error.message, code: error.code }, error.status);
  const message =
    error instanceof Error && error.message.endsWith("configured.")
      ? error.message
      : "The portal could not complete the request.";
  return json({ error: message }, 503);
}

function authServiceError(
  error: { code?: string; status?: number },
  fallback: string,
) {
  if (error.status === 429 || error.code?.startsWith("over_"))
    return new RequestError(
      "Too many attempts. Wait a moment before trying again.",
      429,
    );
  if (!error.status || error.status >= 500)
    return new RequestError(fallback, 503);
  return new RequestError(fallback);
}

async function readForm(request: NextRequest) {
  try {
    return await request.formData();
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new RequestError("Submit a valid form.");
  }
}

// Confirm the password in a fresh Auth session without replacing the browser's cookies.
async function changePassword(user: Awaited<ReturnType<typeof identity>>, input: FormData) {
  if (!user.auth || !user.signInEmail) throw new RequestError("Password changes require an email sign-in account.", 403);
  const current = input.get("current_password");
  const password = input.get("new_password");
  if (typeof current !== "string" || !current || current.length > 128) {
    throw new RequestError("Enter your current password.");
  }
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    throw new RequestError("Enter a new password between 8 and 128 characters.");
  }
  if (password !== input.get("confirm_password")) throw new RequestError("The new passwords do not match.");
  if (password === current) throw new RequestError("Choose a different password.");

  const fresh = transientAuthClient();
  const { data, error } = await fresh.auth.signInWithPassword({ email: user.signInEmail, password: current });
  if (error) throw authServiceError(error, error.code === "invalid_credentials"
    ? "The current password did not match."
    : "Password verification is unavailable. Try again.");
  try {
    if (data.user?.id !== user.id || !data.session) {
      throw new RequestError("Sign in again before changing your password.", 401);
    }
    const { error: updateError } = await fresh.auth.updateUser({ password, current_password: current });
    if (updateError) {
      const messages: Record<string, string> = {
        weak_password: "Choose a stronger password.",
        same_password: "Choose a different password.",
        current_password_mismatch: "The current password did not match.",
      };
      throw authServiceError(updateError, messages[updateError.code ?? ""] || "Your password could not be changed. Try again.");
    }
    await user.auth.auth.signOut({ scope: "local" });
  } finally {
    await fresh.auth.signOut({ scope: "local" });
  }
}

// GET requests read information. Startup settings and public website text are available before sign-in.
export async function GET(request: NextRequest, context: Context) {
  const { operation } = await context.params;
  try {
    if (operation === "login-options")
      return json({ demoMode: localDemoEnabled(request.nextUrl) });
    if (operation === "defense-accounts")
      return json(defenseOptions(request.nextUrl));
    if (operation === "public") {
      return json(
        result(
          await database()
            .from("site_content")
            .select("key,value")
            .in("key", siteKeys),
        ),
      );
    }
    const user = await identity(undefined, request.nextUrl);
    // The sign-in screen needs to know whether to ask for a PIN before it can show private sections.
    if (operation === "status") {
      return json({
        name: user.member.first_name + " " + user.member.last_name,
        roles: user.roles,
        permissions: user.permissions,
        pastor: user.pastor,
        unlocked: user.unlocked,
        needsPin: !user.credential,
        defense: user.inDefenseSession,
      });
    }
    if (!user.unlocked)
      throw new RequestError("Unlock your portal with your PIN.", 423);
    if (operation === "push-settings") {
      requirePermission(user, "notifications.read_self");
      return json({ publicKey: await deviceNotificationKey(user.db) });
    }
    // Check that the person owns the receipt or can review it, then issue a link that lasts one minute.
    if (operation === "receipt") {
      const contribution = uuid(request.nextUrl.searchParams.get("id") || "");
      const canReview = user.permissions.includes("finance.verify");
      if (!canReview) requirePermission(user, "giving.read_self");
      const records = user.db
        .from("contributions")
        .select("current_receipt_id")
        .eq("id", contribution);
      const giving = result(
        await (
          canReview ? records : records.eq("member_id", user.member.id)
        ).maybeSingle(),
      );
      if (!giving?.current_receipt_id)
        throw new RequestError("Receipt unavailable.", 404);
      const receipt = result(
        await user.db
          .from("contribution_receipts")
          .select("storage_path")
          .eq("id", giving.current_receipt_id)
          .single(),
      );
      if (!receipt) throw new RequestError("Receipt unavailable.", 404);
      const signed = result(
        await user.db.storage
          .from(receiptBucket)
          .createSignedUrl(receipt.storage_path, 60),
      );
      if (!signed?.signedUrl)
        throw new RequestError("Receipt unavailable.", 404);
      return NextResponse.redirect(signed.signedUrl, {
        status: 302,
        headers: privateHeaders,
      });
    }
    return json(
      await portalData(user, operation, request.nextUrl.searchParams),
    );
  } catch (error) {
    return failure(error);
  }
}

// POST requests handle sign-in, form submissions, and other actions requested by the portal.
export async function POST(request: NextRequest, context: Context) {
  const { operation } = await context.params;
  try {
    const demoMode = localDemoEnabled(request.nextUrl);
    // Accept form requests from this site so other websites cannot submit actions using the visitor’s session.
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (origin !== request.nextUrl.origin && (!host || origin !== request.nextUrl.protocol + "//" + host))
      throw new RequestError(
        "Open the portal directly to submit this request.",
        403,
      );
    // Quick demo sign-in is available only on a configured local development server.
    if (operation === "demo-login") {
      if (!demoMode) throw new RequestError("Section not found.", 404);
      const jar = await cookies();
      const input = await readForm(request);
      const email = String(input.get("email") || "").trim().toLowerCase();
      const password = String(input.get("password") || "");
      if (password !== demoPassword || !demoAccounts.some((account) => account.email === email))
        throw new RequestError("Choose a quick demo account to sign in.", 401);
      const db = database();
      const member = await db
        .from("members")
        .select("id,email,status")
        .eq("email", email)
        .maybeSingle();
      if (member.error || !member.data || member.data.status !== "active")
        throw new RequestError("Account not found or not active.", 404);
      jar.set("demo_email", email, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 8,
      });
      return json({ ok: true });
    }
    if (demoMode) {
      if (operation === "send-code" || operation === "verify-code")
        return json({ ok: true });
      if (operation === "sign-out") {
        const jar = await cookies();
        jar.set("demo_email", "", { path: "/", maxAge: 0 });
        return json({ ok: true });
      }
      if (operation === "unlock") return json({ ok: true });
    }
    const input = await readForm(request);
    // This demo signs in to Supabase and confirms the account and role match the server configuration.
    if (operation === "defense-login") {
      const account = defenseAccounts(request.nextUrl).find(
        (entry) => entry.role === input.get("role"),
      );
      if (!account)
        throw new RequestError("That demo account is unavailable.", 404);
      const auth = await authClient();
      const { data, error } = await auth.auth.signInWithPassword({
        email: account.email,
        password: account.password,
      });
      if (error)
        throw authServiceError(
          error,
          "Demo sign-in failed. Check the account settings in Supabase.",
        );
      try {
        if (data.user?.id !== account.userId)
          throw new RequestError(
            "The demo account does not match its configured Supabase user ID.",
            403,
          );
        const user = await identity(auth, request.nextUrl);
        if (!user.inDefenseSession || !user.roles.includes(account.role))
          throw new RequestError(
            "Link this demo user and assign its role before the presentation.",
            403,
          );
      } catch (failure) {
        await auth.auth.signOut({ scope: "local" });
        throw failure;
      }
      return json({ ok: true });
    }
    if (operation === "password-sign-in" || operation === "register") {
      const email = String(input.get("email") || "").trim().toLowerCase();
      const password = String(input.get("password") || "");
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw new RequestError("Enter your email address.");
      if (!password || password.length > 128)
        throw new RequestError("Enter a valid password.");
      if (operation === "register" && password.length < 8)
        throw new RequestError("Choose a password with at least 8 characters.");
      // Check the account before keeping a signed-in session in the browser.
      const auth = transientAuthClient();
      if (operation === "register") {
        const { data, error } = await auth.auth.signUp({ email, password });
        if (error) {
          if (["user_already_exists", "email_exists"].includes(error.code ?? ""))
            throw new RequestError("An account already exists. Try signing in.", 409);
          if (error.code === "weak_password")
            throw new RequestError("Choose a stronger password.");
          throw authServiceError(error, "Registration is currently unavailable.");
        }
        if (data.session) await auth.auth.signOut({ scope: "local" });
        return json({ approvalPending: true, emailConfirmationRequired: !data.session }, 201);
      }
      const { data, error } = await auth.auth.signInWithPassword({ email, password });
      if (error)
        throw authServiceError(error, error.code === "invalid_credentials"
          ? "Email or password is incorrect."
          : "Password sign-in is currently unavailable.");
      try {
        await identity(auth, request.nextUrl);
        if (!data.session) throw new RequestError("Sign in again.", 401);
        const portal = await authClient();
        const { error: sessionError } = await portal.auth.setSession(data.session);
        if (sessionError) throw authServiceError(sessionError, "Could not start your portal session.");
      } catch (failure) {
        await auth.auth.signOut({ scope: "local" });
        throw failure;
      }
      return json({ ok: true });
    }
    if (operation === "send-code" || operation === "verify-code") {
      const email = String(input.get("email") || "")
        .trim()
        .toLowerCase();
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw new RequestError("Enter your email address.");
      const auth = await authClient();
      if (operation === "send-code") {
        const { error } = await auth.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false },
        });
        // Unknown and unapproved email addresses get the same response as approved ones.
        if (
          error &&
          ![
            "otp_disabled",
            "signup_disabled",
            "user_not_found",
            "email_address_not_authorized",
            "email_not_confirmed",
            "user_banned",
          ].includes(error.code ?? "")
        )
          throw authServiceError(
            error,
            "We could not send a sign-in email. Try again shortly. If it keeps failing, contact the portal administrator.",
          );
        return json({ ok: true });
      }
      const token = String(input.get("code") || "").trim();
      if (!/^\d{6,10}$/.test(token))
        throw new RequestError("Enter the code from your email.");
      const { error } = await auth.auth.verifyOtp({
        email,
        token,
        type: "email",
      });
      if (error)
        throw authServiceError(
          error,
          error.code === "otp_expired"
            ? "This email code is invalid or expired. Request a new code and enter the one from the latest message."
            : "The email code could not be verified. Check the latest message or request a new code.",
        );
      // Reject unlinked or disabled identities immediately, even if Supabase Auth accepted the code.
      try {
        await identity(auth, request.nextUrl);
      } catch (error) {
        if (error instanceof RequestError && error.status === 403)
          await auth.auth.signOut({ scope: "local" });
        throw error;
      }
      return json({ ok: true });
    }
    if (operation === "sign-out") {
      const auth = await authClient();
      const { error } = await auth.auth.signOut({ scope: "local" });
      if (error) throw new RequestError("Sign-out failed. Try again.", 502);
      return json({ ok: true });
    }
    const user = await identity(undefined, request.nextUrl);
    if (!demoMode && !user.auth)
      throw new RequestError("Authentication session unavailable.", 401);
    if (operation === "unlock") {
      await unlock(user, String(input.get("pin") || ""));
      return json({ ok: true });
    }
    if (!user.unlocked)
      throw new RequestError("Unlock your portal with your PIN.", 423);
    if (operation === "change-pin" || operation === "change-password") {
      requirePermission(user, "member.read_self");
      if (!canManageCredentials(user)) {
        throw new RequestError("Sign in with your member account to change credentials.", 403);
      }
      if (operation === "change-password") {
        await changePassword(user, input);
      } else {
        const currentPin = String(input.get("current_pin") || "");
        const newPin = String(input.get("new_pin") || "");
        if (newPin !== input.get("confirm_pin")) throw new RequestError("The new PINs do not match.");
        await changePin(user, currentPin, newPin);
      }
      return json({ ok: true });
    }
    if (["enable-device-notifications", "disable-device-notifications", "device-notification-status", "test-device-notification"].includes(operation)) {
      requirePermission(user, "notifications.read_self");
      if (operation === "disable-device-notifications") {
        await removePushDevice(user, input);
        return json({ ok: true });
      }
      const device = operation === "enable-device-notifications"
        ? await addPushDevice(user, input)
        : await findPushDevice(user, input);
      if (operation === "device-notification-status") return json({ enabled: Boolean(device) });
      const delivery = device ? await sendDeviceTest(user.db, device) : "expired";
      return json({ delivery });
    }
    // Hand off the form to its own rules and send phone alerts in the background when needed.
    await portalAction(user, operation, input);
    if (["record-giving", "upload-receipt", "review-receipt", "submit-announcement", "review-announcement"].includes(operation))
      after(() => deliverPendingPushes(user.db));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

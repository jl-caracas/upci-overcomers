import { after, NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  identity,
  RequestError,
  requirePermission,
  result,
  unlock,
} from "@/lib/chms";
import { portalAction, uuid } from "@/lib/portal-action";
import { portalData, receiptBucket, siteKeys } from "@/lib/portal-data";
import { defenseAccounts, defenseOptions } from "@/lib/defense";
import { demoAccounts, demoPassword, localDemoEnabled } from "@/lib/demo-login";
import { authClient, database, transientAuthClient } from "@/lib/supabase";
import { addPushDevice, deliverPendingPushes, deviceNotificationKey, removePushDevice, sendDeviceWelcome } from "@/lib/web-push";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};
type Context = { params: Promise<{ operation: string }> };

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: privateHeaders });
}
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
    if (operation === "status") {
      return json({
        name: user.member.first_name + " " + user.member.last_name,
        roles: user.roles,
        permissions: user.permissions,
        pastor: user.pastor,
        unlocked: user.unlocked,
        needsPin: !user.credential,
        mfa: user.adminVerified,
        defense: user.inDefenseSession,
      });
    }
    if (!user.unlocked)
      throw new RequestError("Unlock your portal with your PIN.", 423);
    if (operation === "push-settings") {
      requirePermission(user, "notifications.read_self");
      return json({ publicKey: await deviceNotificationKey(user.db) });
    }
    if (operation === "receipt") {
      const contribution = uuid(request.nextUrl.searchParams.get("id") || "");
      const canReview =
        user.adminVerified && user.permissions.includes("finance.verify");
      const records = user.db
        .from("contributions")
        .select("member_id,current_receipt_id")
        .eq("id", contribution);
      const giving = result(
        await (
          canReview ? records : records.eq("member_id", user.member.id)
        ).maybeSingle(),
      );
      if (!giving?.current_receipt_id)
        throw new RequestError("Receipt unavailable.", 404);
      if (giving.member_id !== user.member.id)
        requirePermission(user, "finance.verify", true);
      else if (!canReview) requirePermission(user, "giving.read_self");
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

export async function POST(request: NextRequest, context: Context) {
  const { operation } = await context.params;
  try {
    const demoMode = localDemoEnabled(request.nextUrl);
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (origin !== request.nextUrl.origin && (!host || origin !== request.nextUrl.protocol + "//" + host))
      throw new RequestError(
        "Open the portal directly to submit this request.",
        403,
      );
    if (operation === "demo-login") {
      if (!demoMode) throw new RequestError("Section not found.", 404);
      const jar = await cookies();
      const input = await request.formData();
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
    const input = await request.formData();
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
    if (demoMode && (operation === "mfa-start" || operation === "mfa-verify"))
      return json({ ok: true });
    if (operation === "unlock") {
      await unlock(user, String(input.get("pin") || ""));
      return json({ ok: true });
    }
    if (!user.unlocked)
      throw new RequestError("Unlock your portal with your PIN.", 423);
    if (operation === "enable-device-notifications" || operation === "disable-device-notifications") {
      requirePermission(user, "notifications.read_self");
      if (operation === "enable-device-notifications") {
        const device = await addPushDevice(user, input);
        after(() => sendDeviceWelcome(user.db, device));
      } else {
        await removePushDevice(user, input);
      }
      return json({ ok: true });
    }
    if (operation === "mfa-start") {
      const { data, error } = await user.auth!.auth.mfa.listFactors();
      if (error)
        throw new RequestError("Could not read authenticator setup.", 502);
      const factor = data.totp.find((item) => item.status === "verified");
      if (factor) return json({ id: factor.id });
      // Starting setup again replaces unfinished TOTP enrollments only.
      for (const pending of data.all.filter(
        (item) => item.factor_type === "totp" && item.status === "unverified",
      )) {
        const { error: removalError } = await user.auth!.auth.mfa.unenroll({
          factorId: pending.id,
        });
        if (removalError && removalError.code !== "mfa_factor_not_found")
          throw authServiceError(
            removalError,
            "Could not restart authenticator setup. Try again.",
          );
      }
      const { data: enrollment, error: enrollError } =
        await user.auth!.auth.mfa.enroll({ factorType: "totp" });
      if (enrollError)
        throw authServiceError(
          enrollError,
          enrollError.code === "mfa_totp_enroll_not_enabled"
            ? "Authenticator setup is disabled. Ask the portal administrator to enable TOTP enrollment in Supabase."
            : "Could not set up the authenticator. Try again.",
        );
      if (!enrollment)
        throw new RequestError("Could not set up the authenticator.", 502);
      const prefix = "data:image/svg+xml;utf-8,";
      const qr = enrollment.totp.qr_code;
      return json({
        id: enrollment.id,
        secret: enrollment.totp.secret,
        qrCode: qr.startsWith(prefix)
          ? "data:image/svg+xml;charset=utf-8," +
            encodeURIComponent(qr.slice(prefix.length))
          : undefined,
      });
    }
    if (operation === "mfa-verify") {
      const factorId = uuid(String(input.get("factor") || ""));
      const code = String(input.get("code") || "");
      if (!/^\d{6}$/.test(code))
        throw new RequestError("Enter the six-digit authenticator code.");
      const { data, error } = await user.auth!.auth.mfa.listFactors();
      if (
        error ||
        !data.all.some(
          (factor) => factor.id === factorId && factor.factor_type === "totp",
        )
      ) {
        throw new RequestError("Authenticator setup is unavailable.", 403);
      }
      const verification = await user.auth!.auth.mfa.challengeAndVerify({
        factorId,
        code,
      });
      if (verification.error)
        throw authServiceError(
          verification.error,
          verification.error.code === "mfa_totp_verify_not_enabled"
            ? "Authenticator verification is disabled. Ask the portal administrator to enable TOTP verification in Supabase."
            : "Use the current six-digit code for Overcomers in your authenticator app. If setup was restarted, add the new QR code first.",
        );
      return json({ ok: true });
    }
    await portalAction(user, operation, input);
    if (["record-giving", "upload-receipt", "review-receipt"].includes(operation))
      after(() => deliverPendingPushes(user.db));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

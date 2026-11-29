# UPCI Overcomers Church Management System

Next.js frontend for the Overcomers prototype and the Supabase CHMS V4 database. The public site is at `/` and the member portal is at `/portal`.

## Set up the existing Supabase project

1. Keep the four installed V4 migrations. Run [005_nextjs_portal.sql](supabase/005_nextjs_portal.sql), [006_giving_analytics.sql](supabase/006_giving_analytics.sql), and [007_web_push.sql](supabase/007_web_push.sql) in order if they have not been applied. These migrations add server-only portal functions and leave existing records intact.
2. Keep your existing Supabase URL and public key in `.env.local`. Add the project’s **server-only** service-role key as `SUPABASE_SERVICE_ROLE_KEY`, and a stable random secret as `CHMS_PIN_PEPPER`. Generate the PIN secret with `openssl rand -hex 32`. Do not rotate it casually because the PIN verifiers are derived using that secret. The same environment variables are needed for a Vercel deployment.
3. In Supabase Auth, enable the email provider and **Allow new users to sign up**. For the prototype, turn off **Confirm Email** so password registration can start a session immediately. Existing users can still request a sign-in code if the Magic Link template includes `{{ .Token }}`. The portal requests sign-in codes with automatic user creation disabled.
4. New registrations wait for membership approval. Once signed in, a Membership Administrator or Super Administrator can use **Member Management → Approve a registered account** to link the Auth identity to a member by matching email or user ID. Verify the registrant’s identity before approving. The link assigns the `member` role. Bootstrap the first Super Administrator in Supabase and assign other administrative roles separately through **Security & roles**. Pastor is a church position and grants booking review through the existing database rules.

The Supabase service key and PIN pepper belong in local or deployment secrets. The project archive does not contain either value.

## Run locally

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). If applying this version to your original project, copy in the application files and `supabase/` directory while keeping your existing `.env.local` and repository history.

For quick sign-in with the seeded demo accounts, set `DEMO_MODE=true` in `.env.local`, run `npm run dev -- --hostname 127.0.0.1`, and open [the local portal](http://127.0.0.1:3000/portal).

## Check the workflows

- **Authentication.** Sign in with an approved account and unlock with your six-digit portal PIN. Admin tools require the assigned role or permission. An unlinked or inactive account cannot access member data.
- **Giving.** In separate member and Finance sessions, record a cash envelope with two allocations, then record GCash. Check that the GCash amount is excluded from verified reports until approval. Upload fictional receipt evidence as the giver, reject it with a reason, upload a replacement on the same record, and verify it after simulating the external transfer check. Compare the verified report and pledge balance after each step.
- **Phone push notifications.** On iPhone and iPad, add the portal to the Home Screen and open it from its icon. Open the bell, choose **Enable on this device**, and allow notifications. Check for the test notification on the phone. Close the app while staying signed in and record a test GCash gift for that account from a different Finance session. The GCash workflow sends a phone alert when it creates an inbox update. Web Push runs on the existing backend and browser push services.
- **Reservations.** Submit overlapping whole-building requests. Approve one as Media or Pastor after TOTP, then confirm the other cannot also be approved.
- **Church management.** Review announcements, calendar, birthdays, family and department assignments, ministries, prayer assignments, role changes and audit records.

Giving records use integer centavos. Receipt links are short-lived and issued only after server-side authorization. Reports and pledge balances use the V4 verified-only views. Public content uses an explicit list of website fields. The portal has no Attendance or Prayer Request routes. Automated pledge reminders and offline access to member records are not implemented. Use the Supabase dashboard to provision the first administrative identity.

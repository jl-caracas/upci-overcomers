# UPCI Overcomers Church Management System

Next.js frontend for the Overcomers prototype and the Supabase CHMS V4 database. The public site is at `/` and the member portal is at `/portal`.

## Set up the existing Supabase project

1. Keep the four installed V4 migrations. Run [005_nextjs_portal.sql](supabase/005_nextjs_portal.sql) once in the same project. It adds server-only functions for atomic finance and organization changes and for reading the existing private views. It does not drop or recreate V4 tables.
2. Keep your existing Supabase URL and public key in `.env.local`. Add the project’s **server-only** service-role key as `SUPABASE_SERVICE_ROLE_KEY`, and a stable random secret as `CHMS_PIN_PEPPER`. Generate the PIN secret with `openssl rand -hex 32`. Do not rotate it casually because the PIN verifiers are derived using that secret. The same environment variables are needed for a Vercel deployment.
3. In Supabase Auth, enable email sign-in. Configure the Magic Link email template to show `{{ .Token }}` so pre-created users receive a code they can enter in the portal. The portal requests OTP with automatic user creation disabled. For a defense demo, use fictional members and email inboxes that you control.
4. Link each Auth user ID to its church member in `member_accounts` and assign the `member` system role. Add the appropriate administrative role separately. The first Super Administrator needs to be linked and assigned in Supabase. Once signed in, a Membership Administrator or Super Administrator can link other existing Auth identities through **Member management**. A Super Administrator can assign ordinary roles through **Security & roles**. Pastor is a church position and grants booking review through the existing database rules.

The Supabase service key and PIN pepper belong in local or deployment secrets. The project archive does not contain either value.

## Run locally

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). If applying this version to your original project, copy in the application files and `supabase/` directory while keeping your existing `.env.local` and repository history.

## Check the workflows

- **Authentication.** Sign in with an approved email, set a six-digit portal PIN, and unlock. For administrative work, enroll or verify a TOTP authenticator. An unlinked or inactive account cannot access member data.
- **Giving.** In separate member and Finance sessions, record a cash envelope with two allocations, then record GCash. Check that the GCash amount is excluded from verified reports until approval. Upload fictional receipt evidence as the giver, reject it with a reason, upload a replacement on the same record, and verify it after simulating the external transfer check. Compare the verified report and pledge balance after each step.
- **Reservations.** Submit overlapping whole-building requests. Approve one as Media or Pastor after TOTP, then confirm the other cannot also be approved.
- **Church management.** Review announcements, calendar, birthdays, family and department assignments, ministries, prayer assignments, role changes and audit records.

Giving records use integer centavos. Receipt links are short-lived and issued only after server-side authorization. Reports and pledge balances use the V4 verified-only views. Public content uses an explicit list of website fields. The portal has no Attendance or Prayer Request routes. Supervised lost-authenticator recovery, automated pledge reminders and offline access to member records are not implemented. Use the Supabase dashboard to provision the first administrative identity.

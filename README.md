# UPCI Overcomers Church Management System

Next.js frontend for the Overcomers prototype and the Supabase CHMS V4 database. The public site is at `/` and the member portal is at `/portal`.

## Capstone documentation

- [Requirements, user flows, and wireframes](docs/requirements.md)
- [API and integration reference](docs/api.md)
- [Portal user guide](docs/user-guide.md)
- [Defense rehearsal and test commands](docs/defense.md)

## Set up the existing Supabase project

For a fresh Supabase project, apply [foundation](supabase/001_foundation.sql), [integrity and security](supabase/002_integrity_and_security.sql), [reporting and notifications](supabase/003_reporting_and_notifications.sql), and [reference data and storage](supabase/004_reference_data_and_storage.sql) first. Create `.env.local` from [the environment template](.env.example) when setting up a new checkout.

1. Keep the four installed V4 migrations. Run [005_nextjs_portal.sql](supabase/005_nextjs_portal.sql), [006_giving_analytics.sql](supabase/006_giving_analytics.sql), [007_web_push.sql](supabase/007_web_push.sql), [008_event_collection_all_members.sql](supabase/008_event_collection_all_members.sql), [009_reservation_manager.sql](supabase/009_reservation_manager.sql), [010_specific_notifications.sql](supabase/010_specific_notifications.sql), and [011_cash_contribution_corrections.sql](supabase/011_cash_contribution_corrections.sql) in order if they have not been applied. These migrations add server-only portal functions and leave existing records intact.
2. Keep your existing Supabase URL and public key in `.env.local`. Add the project’s **server-only** service-role key as `SUPABASE_SERVICE_ROLE_KEY`, and a stable random secret as `CHMS_PIN_PEPPER`. Generate the PIN secret with `openssl rand -hex 32`. Do not rotate it casually because the PIN verifiers are derived using that secret. The same environment variables are needed for a Vercel deployment.
3. In Supabase Auth, enable the email provider and **Allow new users to sign up**. For the prototype, turn off **Confirm Email** so password registration can start a session immediately. Existing users can still request a sign-in code if the Magic Link template includes `{{ .Token }}`. The portal requests sign-in codes with automatic user creation disabled.
4. New registrations wait for membership approval. Once signed in, a Membership Administrator or Super Administrator can use **Member Management → Approve a registered account** to link the Auth identity to a member by matching email or user ID. Verify the registrant’s identity before approving. The link assigns the `member` role. Bootstrap the first Super Administrator in Supabase and assign other administrative roles separately through **Security & roles**. Editing member records requires the Membership Administrator role on the account. Booking decisions require the Reservation Manager or Super Administrator role.

The Supabase service key and PIN pepper belong in local or deployment secrets. The project archive does not contain either value.

## Run locally

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). If applying this version to your original project, copy in the application files and `supabase/` directory while keeping your existing `.env.local` and repository history.

For quick sign-in with the seeded demo accounts, set `DEMO_MODE=true` in `.env.local`, run `npm run dev -- --hostname 127.0.0.1`, and open [the local portal](http://127.0.0.1:3000/portal).

## Finance slip scanning

In **Finance → Transactions → Record contribution → Scan paper record**, Tesseract locates the printed template and TrOCR reads the cropped handwritten fields on the device. The first scan downloads about 68 MB of quantized model weights and tokenizer data, plus the browser runtime. The PWA caches the OCR assets for reuse. After one online scan, OCR can work in an already-open Finance session while offline. Loading portal data and saving contributions require connectivity.

Keep all four paper corners in the photo and move the slip close enough to read the handwriting. The scanner straightens the slip automatically when it can locate the writing boxes. If alignment fails, mark the paper corners clockwise from the top left and choose **Scan aligned slip**. Amounts from the **Others** box require a contribution category in the Finance form.

Tesseract checks TrOCR suggestions and reads fields that TrOCR cannot parse. Review flagged values, select the correct member if the name has no unique match, and confirm the imported data before saving.

## On-demand backups

An unlocked Super Administrator using an approved Supabase Auth account can open **Security & Roles** and download a database SQL dump or a separate `.tar.gz` archive of current receipt, envelope draft, and member photo files. The audit trail records each prepared backup. Store the downloads in restricted, encrypted storage because they contain private records.

To enable **Back up database**, install `pg_dump` from a PostgreSQL client at least as recent as the server and set the server-only `CHMS_BACKUP_DATABASE_URL` to the same project's direct PostgreSQL or IPv4 session pooler connection URL. Use the connection URL from **Connect** in Supabase and percent-encode special characters in the password. The server verifies TLS using system root certificates by default. Set `CHMS_BACKUP_CA_FILE` to the path of the Supabase CA certificate if needed. Set `CHMS_PG_DUMP_PATH` if `pg_dump` is outside the runtime `PATH`. The file archive uses the existing service-role configuration.

The PostgreSQL client must be available in the runtime that serves the backup route. For Vercel, the backup route packages files staged at `backup-runtime/` during the build. Stage a runtime-compatible Linux `pg_dump` and its required libraries there and set `CHMS_PG_DUMP_PATH=./backup-runtime/bin/pg_dump`. A regular Node.js host can use its installed client. Keep the connection URL in deployment secrets.

The SQL dump covers the `public`, `app_private`, `auth`, and `storage` schemas. Keep the project migrations and Supabase configuration as well. To validate a dump, use `psql -X -v ON_ERROR_STOP=1 -f backup.sql` against a separate compatible recovery database with the required roles and extensions. The dump creates the four named schemas, so prepare the test database without those schemas before importing. For hosted Supabase recovery, follow [Supabase's restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) to handle the preinstalled managed schemas. The upload archive preserves bucket names and object paths for restoring files through Storage.

## Check the workflows

- **Authentication.** Sign in with an approved account and unlock with your six-digit portal PIN. Admin tools require the assigned role or permission. An unlinked or inactive account cannot access member data.
- **Giving.** In separate member and Finance sessions, record a cash envelope with two allocations, then record GCash. Check that the GCash amount is excluded from verified reports until approval. Upload fictional receipt evidence as the giver, reject it with a reason, upload a replacement on the same record, and verify it after simulating the external transfer check. Compare the verified report and pledge balance after each step.
- **Phone push notifications.** On iPhone and iPad, add the portal to the Home Screen and open it from its icon. Open the bell, choose **Enable on this device**, and allow notifications. Check for the test notification on the phone. Close the app while staying signed in and record a test GCash gift for that account from a different Finance session. The GCash workflow sends a phone alert when it creates an inbox update. Web Push runs on the existing backend and browser push services.
- **Church notifications.** In a test project, publish a sample announcement and check that its title and message appear in the Activity inbox and on an enabled phone. Check the daily job with a member birthday and an outstanding monthly pledge. Running the job again on the same date should leave one birthday message for that day and one pledge reminder for the month.
- **Reservations.** Under **Security & Roles**, grant **Reservation Manager** to the account responsible for bookings. Submit overlapping whole-building requests as a member. Approve one as a Reservation Manager or Super Administrator, then confirm the other cannot also be approved. Approval access follows the Reservation Manager and Super Administrator roles.
- **Church management.** Review announcements, calendar, birthdays, family and department assignments, ministries, prayer assignments, role changes and audit records.

Giving records use integer centavos. Receipt links are short-lived and issued only after server-side authorization. Reports and pledge balances use the V4 verified-only views. Public content uses an explicit list of website fields. The portal has no Attendance or Prayer Request routes. Offline access to member records is not implemented. Use the Supabase dashboard to provision the first administrative identity.

## Scheduled notifications

Apply migration 010 before deploying the app. Set a server-only `CRON_SECRET` in the Vercel production environment, using a generated value such as `openssl rand -hex 32`. [Vercel Cron Jobs](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs) call `/api/cron/notifications` starting at 8 a.m. Manila time each day. On another host, schedule an equivalent GET with `Authorization: Bearer <CRON_SECRET>`. Phone alerts require each member to enable notifications on their device.

Published announcements send immediately to members with calendar access. The daily job names active members whose birthday falls on that date and sends one monthly reminder to members with an outstanding active monthly pledge, starting on the Friday before the last Sunday. The pledge reminder includes the due date and asks GCash payers to send their receipt through Giving.

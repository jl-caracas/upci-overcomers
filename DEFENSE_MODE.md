# Defense mode with Supabase

This mode uses the existing Supabase tables and authenticated user IDs. The portal signs in to Supabase with the selected demo account's server-side password. On this local run, allowed demo accounts open without email OTP, portal PIN, or authenticator prompts. The ordinary role permissions, audit attribution, and GCash receipt review still apply.

## Set up once before the presentation

1. Use a Supabase project that contains only fictional records. You can reuse your existing project if all of its records are fictional. Review the database before enabling the setting.
2. In Supabase **Authentication → Users**, create five dedicated accounts using fictional addresses, separate strong passwords, and **Auto Confirm User**. Record their User UIDs. If an account already exists, use it only if it is a dedicated demo account and you know its password.
3. Sign in as your regular Super Admin before the presentation. In **Member management**, create one fictional member per account and use **Link an approved Supabase Auth account** to link each User UID. This gives each account the base Member role. In **Security & roles**, assign Finance Admin, Media Admin, and Church Leader to their intended accounts. The portal protects the Super Admin role from changes, so use the SQL below once for the dedicated demo Super Admin.
4. Add the settings shown below to your local `.env.local` and fill in the five account entries. These settings are server-only. Do not commit them or use them as Vercel environment variables.
5. Stop the current dev server and run `npm run dev -- --hostname 127.0.0.1`. Open [http://localhost:3000/portal](http://localhost:3000/portal) and select **Open as …** under **Defense accounts**. A current normal session may need to sign out first. Use **Switch account** during the demonstration.

### Assign the dedicated demo Super Admin

Replace the UUID placeholder with the User UID of the dedicated fictional administrator. Run this after linking that account to its fictional member. Run it only in the database chosen for the defense.

```sql
insert into public.account_role_assignments (account_id, role_code)
select id, 'super_admin'
from public.member_accounts
where id = 'REPLACE_WITH_DEMO_USER_UUID'::uuid
  and account_status = 'active'
  and not exists (
    select 1 from public.account_role_assignments r
    where r.account_id = member_accounts.id
      and r.role_code = 'super_admin'
      and r.ended_at is null
  );
```

### Local settings

```dotenv
CHMS_DEFENSE_MODE=fictional-data-only
CHMS_DEFENSE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co

CHMS_DEFENSE_SUPER_ADMIN_UID=
CHMS_DEFENSE_SUPER_ADMIN_EMAIL=
CHMS_DEFENSE_SUPER_ADMIN_PASSWORD=

CHMS_DEFENSE_FINANCE_ADMIN_UID=
CHMS_DEFENSE_FINANCE_ADMIN_EMAIL=
CHMS_DEFENSE_FINANCE_ADMIN_PASSWORD=

CHMS_DEFENSE_MEDIA_ADMIN_UID=
CHMS_DEFENSE_MEDIA_ADMIN_EMAIL=
CHMS_DEFENSE_MEDIA_ADMIN_PASSWORD=

CHMS_DEFENSE_CHURCH_LEADER_UID=
CHMS_DEFENSE_CHURCH_LEADER_EMAIL=
CHMS_DEFENSE_CHURCH_LEADER_PASSWORD=

CHMS_DEFENSE_MEMBER_UID=
CHMS_DEFENSE_MEMBER_EMAIL=
CHMS_DEFENSE_MEMBER_PASSWORD=
```

Use the exact value of `NEXT_PUBLIC_SUPABASE_URL` for the defense URL. Any role missing its UID, email, or password is hidden. Demo passwords must contain at least 12 characters. The chooser is available only on a local Next.js development server. To turn it off, remove `CHMS_DEFENSE_MODE` and restart.

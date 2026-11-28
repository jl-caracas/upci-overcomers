-- UPCI Overcomers CHMS / V4 / migration 004
-- Reference rows only, no actual member personal information or financial records.
BEGIN;

INSERT INTO public.system_roles(code,label,is_administrative) VALUES
 ('member','Member',false),
 ('church_leader','Church Leader',false),
 ('membership_admin','Membership Administrator',true),
 ('finance_admin','Finance Administrator',true),
 ('media_admin','Media Administrator',true),
 ('super_admin','Super Administrator',true)
ON CONFLICT(code) DO NOTHING;

INSERT INTO public.permissions(code,description) VALUES
 ('member.read_self','Read permitted own profile'),
 ('member.edit_basic','Edit permitted own contact information'),
 ('member.directory','Read limited member directory'),
 ('giving.read_self','Read own verified giving and pending transactions'),
 ('giving.receipt_upload','Upload receipt for own pending GCash giving'),
 ('pledge.read_self','Read own pledge status'),
 ('reservation.request','Request church building use'),
 ('announcement.submit','Submit announcement for review'),
 ('notifications.read_self','Read own notifications'),
 ('members.manage','Manage member records and status'),
 ('members.invite','Invite pre-recorded members to access system'),
 ('organization.manage','Manage families, departments, ministries and church positions'),
 ('prayer.manage','Manage weekday prayer chain assignments'),
 ('finance.record','Record contributions and allocations'),
 ('finance.verify','Approve/reject GCash receipts after real-world validation'),
 ('finance.reverse','Reverse verified transactions with reason'),
 ('finance.pledges','Manage pledge commitments and installments'),
 ('finance.event_fees','Manage event fee obligations'),
 ('finance.reports','Read confidential finance reports'),
 ('announcement.review','Review and publish announcements'),
 ('events.manage','Create or edit church events'),
 ('site.manage','Manage approved public website content'),
 ('reservation.approve','Approve/reject whole-building bookings'),
 ('security.roles','Manage system-role assignments under policy'),
 ('security.verifier_designations','Designate MFA identity verifiers'),
 ('security.recovery_approve','Approve supervised lost-TOTP recovery'),
 ('security.audit','Read restricted audit records')
ON CONFLICT(code) DO NOTHING;

INSERT INTO public.role_permissions(role_code,permission_code)
SELECT 'member',p.code FROM public.permissions p
WHERE p.code IN ('member.read_self','member.edit_basic','member.directory','giving.read_self','giving.receipt_upload','pledge.read_self','reservation.request','announcement.submit','notifications.read_self')
ON CONFLICT DO NOTHING;
INSERT INTO public.role_permissions(role_code,permission_code)
SELECT 'church_leader',p.code FROM public.permissions p
WHERE p.code IN ('member.read_self','member.edit_basic','member.directory','giving.read_self','giving.receipt_upload','pledge.read_self','reservation.request','announcement.submit','notifications.read_self')
ON CONFLICT DO NOTHING;
INSERT INTO public.role_permissions(role_code,permission_code)
SELECT 'membership_admin',p.code FROM public.permissions p
WHERE p.code IN ('members.manage','members.invite','organization.manage','prayer.manage')
ON CONFLICT DO NOTHING;
INSERT INTO public.role_permissions(role_code,permission_code)
SELECT 'finance_admin',p.code FROM public.permissions p
WHERE p.code IN ('finance.record','finance.verify','finance.reverse','finance.pledges','finance.event_fees','finance.reports')
ON CONFLICT DO NOTHING;
INSERT INTO public.role_permissions(role_code,permission_code)
SELECT 'media_admin',p.code FROM public.permissions p
WHERE p.code IN ('announcement.review','events.manage','site.manage','reservation.approve')
ON CONFLICT DO NOTHING;
INSERT INTO public.role_permissions(role_code,permission_code)
SELECT 'super_admin',p.code FROM public.permissions p
WHERE p.code IN ('members.manage','members.invite','organization.manage','prayer.manage','announcement.review','events.manage','site.manage','security.roles','security.verifier_designations','security.recovery_approve','security.audit')
ON CONFLICT DO NOTHING;

INSERT INTO public.church_positions(name) VALUES
 ('Pastor'),('Pastor''s wife'),('Leader'),('Finance Leader'),('Youth Leader'),('Member')
ON CONFLICT(name) DO NOTHING;

INSERT INTO public.contribution_types(code,name,classification) VALUES
 ('tithes','Tithes','donation'),
 ('offering','Offering','donation'),
 ('pledge','Pledge','pledge'),
 ('special_pledge','Special Pledge','pledge'),
 ('event_fee','Event Fee','event_fee')
ON CONFLICT(code) DO NOTHING;

INSERT INTO public.site_content(key,value) VALUES
 ('site_name','UPCI Overcomers Church')
ON CONFLICT(key) DO NOTHING;
COMMIT;

-- These buckets are private: no direct public access / no authenticated upload policies.
-- Store only generated opaque object paths. Serve short-lived signed URLs through authorized APIs.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES ('chms-gcash-receipts','chms-gcash-receipts',false,4194304,ARRAY['image/png','image/jpeg','image/webp'])
 ON CONFLICT(id) DO NOTHING;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES ('chms-envelope-drafts','chms-envelope-drafts',false,4194304,ARRAY['image/png','image/jpeg','image/webp'])
 ON CONFLICT(id) DO NOTHING;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES ('chms-member-photos','chms-member-photos',false,4194304,ARRAY['image/png','image/jpeg','image/webp'])
 ON CONFLICT(id) DO NOTHING;

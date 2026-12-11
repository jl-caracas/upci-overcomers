"use client";

import { usePortalText } from "./preferences";
import { Action, Card, Field } from "./ui";

type ProfileData = {
  first_name: string;
  last_name: string;
  member_number: string;
  email: string | null;
  contact: string | null;
  address: string | null;
  signInEmail: string | null;
  canManageCredentials: boolean;
};

const passwordField = { type: "password", maxLength: 128, required: true } as const;
const pinField = {
  type: "password", inputMode: "numeric", pattern: "[0-9]{6}", maxLength: 6, autoComplete: "off", required: true,
} as const;

export function Profile({ data, canEdit, refresh, recheck }: {
  data: ProfileData;
  canEdit: boolean;
  refresh: () => void;
  recheck: () => void;
}) {
  const t = usePortalText();
  return (
    <>
      <Card title="Member information">
        <dl className="member-profile profile-details">
          <div><dt>{t("Name")}</dt><dd>{data.first_name} {data.last_name}</dd></div>
          <div><dt>{t("Member number")}</dt><dd>{data.member_number}</dd></div>
          {data.signInEmail && <div><dt>{t("Sign-in email")}</dt><dd>{data.signInEmail}</dd></div>}
        </dl>
      </Card>
      <Card title="Contact information">
        {canEdit ? (
          <Action path="save-profile" label="Save contact information" onDone={refresh}
            reset={false} successMessage="Contact information saved." clearFeedbackOnInput>
            <div className="grid2">
              <Field label="Contact email" name="email" type="email" autoComplete="email"
                defaultValue={data.email ?? ""} maxLength={254} />
              <Field label="Phone number" name="contact" type="tel" autoComplete="tel"
                defaultValue={data.contact ?? ""} maxLength={50} />
            </div>
            <Field label="Address">
              <textarea name="address" autoComplete="street-address" defaultValue={data.address ?? ""} maxLength={500} rows={3} />
            </Field>
          </Action>
        ) : (
          <dl className="member-profile profile-details">
            <div><dt>{t("Contact email")}</dt><dd>{data.email || "—"}</dd></div>
            <div><dt>{t("Phone number")}</dt><dd>{data.contact || "—"}</dd></div>
            <div><dt>{t("Address")}</dt><dd>{data.address || "—"}</dd></div>
          </dl>
        )}
      </Card>
      {data.canManageCredentials && (
        <div className="grid2">
          {data.signInEmail && (
            <Card title="Change password">
              <p className="muted small">{t("Sign in again after changing your password.")}</p>
              <Action path="change-password" label="Update password" onDone={recheck}
                successMessage="Password updated." clearFeedbackOnInput>
                <input type="hidden" name="username" autoComplete="username" value={data.signInEmail} />
                <Field {...passwordField} label="Current password" name="current_password" autoComplete="current-password" />
                <Field {...passwordField} label="New password" name="new_password" autoComplete="new-password" minLength={8} />
                <Field {...passwordField} label="Confirm new password" name="confirm_password" autoComplete="new-password" minLength={8} />
              </Action>
            </Card>
          )}
          <Card title="Change portal PIN">
            <p className="muted small">{t("Use six digits. Changing your PIN locks the portal on every device.")}</p>
            <Action path="change-pin" label="Update PIN" onDone={recheck}
              successMessage="PIN updated." clearFeedbackOnInput>
              <Field {...pinField} label="Current PIN" name="current_pin" />
              <Field {...pinField} label="New PIN" name="new_pin" />
              <Field {...pinField} label="Confirm new PIN" name="confirm_pin" />
            </Action>
          </Card>
        </div>
      )}
    </>
  );
}

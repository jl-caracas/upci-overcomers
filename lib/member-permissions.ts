const memberManagementPermissions = [
  "members.manage",
  "members.invite",
  "organization.manage",
  "prayer.manage",
];

export function canOpenMemberManagement(permissions: readonly string[]) {
  return memberManagementPermissions.some((permission) => permissions.includes(permission));
}

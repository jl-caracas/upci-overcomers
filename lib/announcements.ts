export function canPublishAnnouncements({ roles, permissions }: {
  roles: string[];
  permissions: string[];
}) {
  return roles.includes("media_admin") && permissions.includes("announcement.review");
}

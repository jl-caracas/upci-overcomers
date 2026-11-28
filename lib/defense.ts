const roles = {
  super_admin: "Super Admin",
  finance_admin: "Finance Admin",
  media_admin: "Media Admin",
  church_leader: "Church Leader",
  member: "Member",
} as const;

type Role = keyof typeof roles;
type DefenseAccount = {
  role: Role;
  userId: string;
  email: string;
  password: string;
};

export function demoModeEnabled(requestUrl?: URL) {
  return process.env.NODE_ENV === "development" &&
    !process.env.VERCEL &&
    process.env.DEMO_MODE === "true" &&
    Boolean(requestUrl && ["localhost", "127.0.0.1", "[::1]"].includes(requestUrl.hostname));
}

export function defenseAccounts(requestUrl: URL): DefenseAccount[] {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.VERCEL ||
    process.env.CHMS_DEFENSE_MODE !== "fictional-data-only" ||
    requestUrl.protocol !== "http:" ||
    !["localhost", "127.0.0.1"].includes(requestUrl.hostname) ||
    !process.env.CHMS_DEFENSE_SUPABASE_URL ||
    process.env.CHMS_DEFENSE_SUPABASE_URL !==
      process.env.NEXT_PUBLIC_SUPABASE_URL
  )
    return [];

  const accounts: DefenseAccount[] = [];
  for (const role of Object.keys(roles) as Role[]) {
    const prefix = "CHMS_DEFENSE_" + role.toUpperCase();
    const userId = process.env[prefix + "_UID"]?.trim();
    const email = process.env[prefix + "_EMAIL"]?.trim().toLowerCase();
    const password = process.env[prefix + "_PASSWORD"];
    if (
      userId &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(userId) &&
      email &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
      password &&
      password.length >= 12
    )
      accounts.push({ role, userId, email, password });
  }
  return accounts.filter(
    ({ userId, email }) =>
      accounts.filter(
        (account) => account.userId === userId || account.email === email,
      ).length === 1,
  );
}

export function defenseOptions(requestUrl: URL) {
  return defenseAccounts(requestUrl).map(({ role }) => ({
    role,
    label: roles[role],
  }));
}

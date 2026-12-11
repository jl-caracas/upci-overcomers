import { expect, test } from "@playwright/test";
import { demoAccounts, demoPassword } from "../lib/demo-login";

const checks = [
  { label: "Member", finance: 403, security: 403 },
  { label: "Finance Admin", finance: 200, security: 403 },
  { label: "Super Admin", security: 200 },
];

function demoOrigin(baseURL: string | undefined) {
  const url = new URL(baseURL!);
  expect(url.protocol).toBe("http:");
  expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
  return url.origin;
}

for (const { label, finance: expectedFinance, security } of checks) {
  test(label + " reads only the sections allowed for its role", async ({ request, baseURL }) => {
    const origin = demoOrigin(baseURL);
    const options = await request.get("/api/chms/login-options");
    expect(await options.json()).toMatchObject({ demoMode: true });

    const account = demoAccounts.find((entry) => entry.label === label)!;
    const login = await request.post("/api/chms/demo-login", {
      headers: { Origin: origin },
      form: { email: account.email, password: demoPassword },
    });
    expect(login.status()).toBe(200);
    const status = await (await request.get("/api/chms/status")).json();
    expect(status).toMatchObject({ unlocked: true });
    const finance = expectedFinance ?? (status.roles.includes("finance_admin") ? 200 : 403);
    const directory = await request.get("/api/chms/directory");
    expect(directory.status()).toBe(200);
    const { people } = await directory.json();
    expect((await request.get("/api/chms/giving")).status()).toBe(200);
    expect((await request.get("/api/chms/reservations")).status()).toBe(200);
    const bookingCalendar = await request.get("/api/chms/booking-calendar?month=12&year=2026");
    expect(bookingCalendar.status()).toBe(200);
    expect(await bookingCalendar.json()).toMatchObject({
      events: expect.any(Array), reservations: expect.any(Array), announcements: expect.any(Array),
    });
    expect((await request.get("/api/chms/calendar?month=12&year=2026")).status()).toBe(200);
    expect((await request.get("/api/chms/calendar?month=13&year=2026")).status()).toBe(400);
    expect((await request.get("/api/chms/finance?view=analytics")).status()).toBe(finance);
    expect((await request.get("/api/chms/finance")).status()).toBe(finance);
    const scopedFinance = await request.get("/api/chms/finance", { params: { member: people[0].id } });
    expect(scopedFinance.status()).toBe(finance);
    if (finance === 200) {
      const data = await scopedFinance.json();
      expect(data.people.map((person: { id: string }) => person.id)).toEqual([people[0].id]);
      expect(data.rows.every((row: { member_id: string }) => row.member_id === people[0].id)).toBe(true);
      expect(data.analytics).toBeNull();
      expect(data.report).toEqual([]);
    }
    if (label === "Member") {
      for (const operation of ["record-giving", "correct-cash-giving", "create-pledge"]) {
        const response = await request.post("/api/chms/" + operation, {
          headers: { Origin: origin },
          form: {},
        });
        expect(response.status(), operation).toBe(403);
      }
    }
    expect((await request.get("/api/chms/security")).status()).toBe(security);
  });
}

for (const { label, allowed } of [
  { label: "Member", allowed: false },
  { label: "Membership Admin", allowed: true },
  { label: "Super Admin" },
]) {
  test(label + " has the expected access to a private directory record", async ({ request, baseURL }) => {
    const origin = demoOrigin(baseURL);
    const account = demoAccounts.find((entry) => entry.label === label)!;
    const login = await request.post("/api/chms/demo-login", {
      headers: { Origin: origin },
      form: { email: account.email, password: demoPassword },
    });
    expect(login.ok()).toBe(true);
    const status = await (await request.get("/api/chms/status")).json();
    const canEdit = allowed ?? status.roles.includes("membership_admin");
    expect(status.permissions.includes("members.manage")).toBe(canEdit);
    if (label === "Super Admin") {
      expect(status.permissions).toEqual(expect.arrayContaining(["members.invite", "security.roles"]));
      const management = await request.get("/api/chms/members");
      expect(management.ok()).toBe(true);
      const { people } = await management.json();
      expect(people[0]).toHaveProperty("member_number");
      if (!canEdit) expect(people[0]).not.toHaveProperty("email");
    }
    const directory = await request.get("/api/chms/directory");
    expect(directory.ok()).toBe(true);
    const { people } = await directory.json();
    const member = people[0];
    expect(member).toHaveProperty("id");
    expect(member).not.toHaveProperty("email");
    expect(member).not.toHaveProperty("birth_date");
    expect(member).not.toHaveProperty("contact");
    const record = await request.get("/api/chms/member-record", { params: { id: member.id } });
    expect(record.status()).toBe(canEdit ? 200 : 403);
    expect(record.headers()["cache-control"]).toContain("no-store");
    if (canEdit) {
      const data = await record.json();
      expect(data.id).toBe(member.id);
      expect(data).toHaveProperty("email");
      expect(data).toHaveProperty("contact");
    } else {
      const save = await request.post("/api/chms/save-member", {
        headers: { Origin: origin },
        form: { id: member.id },
      });
      expect(save.status()).toBe(403);
    }
  });
}

test("a fictional member signs in and navigates the mobile portal", async ({ page, baseURL }) => {
  demoOrigin(baseURL);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/portal");
  await page.getByRole("button", { name: "Member", exact: true }).click();
  await expect(page.getByLabel("Email address")).toHaveValue(/@overcomers\.example$/);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible({ timeout: 15_000 });
  const dock = page.getByRole("navigation", { name: "Portal navigation" });
  await expect(dock.getByRole("button", { name: "Finance", exact: true })).toHaveCount(0);
  await expect(dock.getByRole("button", { name: "Security", exact: true })).toHaveCount(0);
  await dock.getByRole("button", { name: "Overview", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(dock.getByRole("button", { name: "Directory", exact: true })).toBeFocused();
  await dock.getByRole("button", { name: "Calendar", exact: true }).click();
  await expect(dock.getByRole("button", { name: "Calendar", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Church Calendar", exact: true })).toBeVisible();
});

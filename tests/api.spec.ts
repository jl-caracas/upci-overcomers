import { expect, test } from "@playwright/test";

test("production public content returns only public fields", async ({ request }) => {
  const response = await request.get("/api/chms/public");
  expect(response.status()).toBe(200);
  const allowed = ["site_name", "hero_title", "hero_subtitle", "service_info", "location"];
  const rows: { key: string; value: string }[] = await response.json();
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    expect(allowed).toContain(row.key);
    expect(typeof row.value).toBe("string");
  }
  const manifest = await request.get("/manifest.webmanifest");
  expect(await manifest.json()).toMatchObject({ start_url: "/portal", display: "standalone" });
});

test("anonymous users cannot read private records or request a backup", async ({ request, baseURL }) => {
  for (const resource of ["status", "profile", "directory", "member-record", "giving", "finance", "security"]) {
    const response = await request.get("/api/chms/" + resource);
    expect(response.status(), resource).toBe(401);
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
  for (const action of ["save-profile", "change-password", "change-pin", "edit-event", "delete-event", "edit-announcement", "delete-announcement"]) {
    const response = await request.post("/api/chms/" + action, {
      headers: { Origin: new URL(baseURL!).origin },
      form: {},
    });
    expect(response.status(), action).toBe(401);
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
  const backup = await request.post("/api/chms/backup?kind=files", {
    headers: { Origin: new URL(baseURL!).origin },
  });
  expect(backup.status()).toBe(401);
  expect((await request.get("/api/cron/notifications")).status()).toBe(401);
});

test("production disables the demo chooser and validates malformed input", async ({ request, baseURL }) => {
  expect(await (await request.get("/api/chms/login-options")).json()).toEqual({ demoMode: false });
  expect(await (await request.get("/api/chms/defense-accounts")).json()).toEqual([]);
  const malformed = await request.post("/api/chms/password-sign-in", {
    headers: { Origin: new URL(baseURL!).origin },
    form: { email: "invalid-email" },
  });
  expect(malformed.status()).toBe(400);
  expect(await malformed.json()).toMatchObject({ error: "Enter your email address." });
  const invalidForm = await request.post("/api/chms/password-sign-in", {
    headers: {
      Origin: new URL(baseURL!).origin,
      "Content-Type": "multipart/form-data; boundary=missing",
    },
    data: "Incomplete form",
  });
  expect(invalidForm.status()).toBe(400);
  expect(await invalidForm.json()).toEqual({ error: "Submit a valid form." });
});

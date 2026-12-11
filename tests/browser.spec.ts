import { expect, test } from "@playwright/test";
import axe from "axe-core";

test.use({ serviceWorkers: "block" });

test("portal shows a readable message when sign-in returns a non-JSON error", async ({ page }) => {
  await page.route("**/api/chms/login-options", (route) => route.fulfill({ json: { demoMode: false } }));
  await page.route("**/api/chms/status", (route) => route.fulfill({ status: 401, json: { error: "Sign in to continue." } }));
  await page.route("**/api/chms/password-sign-in", (route) => route.fulfill({
    status: 503,
    contentType: "text/html",
    body: "<h1>Service unavailable</h1>",
  }));
  await page.goto("/portal");
  await page.getByLabel("Email address").fill("member@overcomers.example");
  await page.getByLabel("Password", { exact: true }).fill("fictional-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("The request could not be completed.");
});

test.beforeEach(async ({ page }) => {
  // Check the iframe URL while keeping third-party page requests out of the test.
  await page.route("https://www.facebook.com/**", (route) => route.abort());
});

test("a member updates contact details, changes their PIN, and changes their password", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  let unlocked = true;
  let signedIn = true;
  let email = "old@overcomers.example";
  const signInEmail = "member@overcomers.example";
  await page.route("**/api/chms/**", async (route) => {
    const operation = new URL(route.request().url()).pathname.split("/").pop();
    const data = route.request().postData() ?? "";
    switch (operation) {
      case "login-options":
        return route.fulfill({ json: { demoMode: false } });
      case "status":
        return signedIn
          ? route.fulfill({ json: {
              name: "Test Member", roles: ["member"], unlocked, needsPin: false,
              permissions: ["member.read_self", "member.edit_basic", "notifications.read_self"],
            } })
          : route.fulfill({ status: 401, json: { error: "Sign in to continue." } });
      case "profile":
        return route.fulfill({ json: {
          first_name: "Test", last_name: "Member", member_number: "T-001", email,
          contact: "09171234567", address: null, signInEmail, canManageCredentials: true,
        } });
      case "save-profile":
        expect(data).toContain("new@overcomers.example");
        expect(data).toContain("Fixture address");
        email = "new@overcomers.example";
        return route.fulfill({ json: { ok: true } });
      case "change-pin":
        if (data.includes("999999")) return route.fulfill({ status: 400, json: { error: "The PIN did not match." } });
        expect(data).toContain("234567");
        unlocked = false;
        return route.fulfill({ json: { ok: true } });
      case "unlock":
        expect(data).toContain("234567");
        unlocked = true;
        return route.fulfill({ json: { ok: true } });
      case "change-password":
        expect(data).toContain("new-test-password");
        signedIn = false;
        return route.fulfill({ json: { ok: true } });
      case "notifications":
        return route.fulfill({ json: { rows: [], unreadCount: 0 } });
      default:
        return route.fulfill({ json: {} });
    }
  });
  await page.goto("/portal");
  const openProfile = page.getByRole("button", { name: "My Profile" });
  await openProfile.press("Enter");
  await expect(page.getByRole("heading", { name: "My Profile" })).toBeVisible();
  await expect(page.getByText(signInEmail, { exact: true })).toBeVisible();
  await page.getByLabel("Contact email").fill("new@overcomers.example");
  await page.getByLabel("Address", { exact: true }).fill("Fixture address");
  await page.getByRole("button", { name: "Save contact information" }).click();
  await expect(page.getByText("Contact information saved.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  await page.getByLabel("Current PIN").fill("999999");
  await page.getByLabel("New PIN", { exact: true }).fill("234567");
  await page.getByLabel("Confirm new PIN").fill("234567");
  await page.getByRole("button", { name: "Update PIN" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("The PIN did not match.");
  await page.getByLabel("Current PIN").fill("123456");
  await page.getByRole("button", { name: "Update PIN" }).click();
  await expect(page.getByRole("heading", { name: "Unlock your portal" })).toBeVisible();
  await page.getByLabel("Six-digit PIN").fill("234567");
  await page.getByRole("button", { name: "Unlock portal" }).click();
  await expect(page.getByLabel("Contact email")).toHaveValue("new@overcomers.example");

  await page.getByLabel("Current password").fill("old-test-password");
  await page.getByLabel("New password", { exact: true }).fill("new-test-password");
  await page.getByLabel("Confirm new password").fill("new-test-password");
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByRole("heading", { name: "Member sign-in" })).toBeVisible();
});

test("portal accessibility preferences support keyboard use and persist", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.route("**/api/chms/**", (route) => {
    const operation = new URL(route.request().url()).pathname.split("/").pop();
    if (operation === "status") return route.fulfill({ json: {
      name: "Portal User", roles: ["member"], permissions: ["member.directory"], unlocked: true, needsPin: false,
    } });
    if (operation === "login-options") return route.fulfill({ json: { demoMode: false } });
    if (operation === "directory") return route.fulfill({ json: {
      people: [], departments: [], ministries: [], hasNext: false,
    } });
    if (operation === "calendar") return route.fulfill({ json: { events: [] } });
    if (operation === "announcements") return route.fulfill({ json: { rows: [] } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/portal");
  const trigger = page.getByRole("button", { name: "Accessibility settings", exact: true });
  await trigger.press("Enter");
  const settings = page.getByRole("dialog", { name: "Accessibility settings" });
  await settings.getByLabel("Appearance").selectOption("system");
  const portal = page.locator(".portal-preferences");
  await expect(portal).toHaveAttribute("data-theme", "dark");
  await settings.getByLabel("Appearance").selectOption("dark");
  await settings.getByLabel("Text size").selectOption("larger");
  await settings.getByLabel("High contrast").check();
  await settings.getByLabel("Reduce motion").check();
  await settings.getByLabel("Language").selectOption("fil");
  await expect(page.getByRole("dialog", { name: "Mga setting ng accessibility" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Mga setting ng accessibility" })).toBeFocused();
  const dock = page.getByRole("navigation", { name: "Nabigasyon sa portal" });
  await dock.getByRole("button", { name: "Direktoryo", exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Direktoryo ng mga Miyembro", exact: true })).toBeVisible();
  await expect(page.getByLabel("Maghanap ayon sa pangalan")).toBeVisible();
  await expect(page.getByRole("main").locator(".card").first()).toHaveCSS("background-color", "rgb(35, 30, 42)");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  await page.reload();
  await expect(portal).toHaveAttribute("lang", "fil");
  await expect(portal).toHaveAttribute("data-theme", "dark");
  await expect(portal).toHaveAttribute("data-text-size", "larger");
  await expect(portal).toHaveAttribute("data-high-contrast", "true");
  await expect(portal).toHaveAttribute("data-reduce-motion", "true");
  await page.getByRole("button", { name: "Mga setting ng accessibility" }).press("Enter");
  await page.getByRole("button", { name: "Ibalik ang mga paunang setting" }).click();
  await expect(settings).toBeVisible();
  await expect(portal).toHaveAttribute("data-theme", "light");
  await expect(portal).toHaveAttribute("lang", "en");
});

test("PIN feedback clears on retry and waits for the unlocked session", async ({ page }) => {
  let attempts = 0;
  let finishUnlock!: () => void;
  const unlockConfirmed = new Promise<void>((resolve) => { finishUnlock = resolve; });
  await page.route("**/api/chms/**", async (route) => {
    switch (new URL(route.request().url()).pathname.split("/").pop()) {
      case "status":
        if (attempts === 3) await unlockConfirmed;
        return route.fulfill({ json: {
          name: "Member", roles: ["member"], permissions: [], needsPin: attempts === 0, unlocked: attempts === 3,
        } });
      case "login-options":
        return route.fulfill({ json: { demoMode: false } });
      case "unlock":
        attempts++;
        return attempts === 2
          ? route.fulfill({ status: 400, json: { error: "The PIN did not match." } })
          : route.fulfill({ json: { ok: true } });
      default:
        return route.fulfill({ status: 404, json: {} });
    }
  });

  await page.goto("/portal");
  const pin = page.getByLabel("Six-digit PIN");
  const saved = page.getByText("Saved.", { exact: true });
  const feedback = page.getByRole("main").getByRole("alert");
  await pin.fill("123456");
  await page.getByRole("button", { name: "Set PIN and unlock" }).click();
  await expect(page.getByRole("heading", { name: "Unlock your portal" })).toBeVisible();
  await expect(feedback).toHaveText("The portal is still locked. Enter your PIN again.");
  await expect(saved).toHaveCount(0);

  await pin.fill("654321");
  await expect(feedback).toHaveCount(0);
  await page.getByRole("button", { name: "Unlock portal" }).click();
  await expect(feedback).toHaveText("The PIN did not match.");
  await pin.fill("123456");
  await expect(feedback).toHaveCount(0);
  const statusRequest = page.waitForRequest("**/api/chms/status");
  await page.getByRole("button", { name: "Unlock portal" }).click();
  try {
    await statusRequest;
    await expect(page.getByRole("button", { name: "Please wait…" })).toBeDisabled();
    await expect(saved).toHaveCount(0);
  } finally {
    finishUnlock();
  }
  await expect(page.getByRole("navigation", { name: "Portal navigation" })).toBeVisible();
  await expect(saved).toHaveCount(0);
});

for (const canManageMembers of [true, false]) {
  test(`directory popup ${canManageMembers ? "edits and saves a member" : "keeps member records private"}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    let membershipRoleActive = canManageMembers;
    const member = {
      id: "53450000-0000-0000-0000-000000000001",
      member_number: "M-001",
      first_name: "Jamie",
      last_name: "Cruz",
      birth_date: "1990-12-30",
      email: "jamie@example.com",
      contact: "09123456789",
      membership_type: "regular_attendee",
      status: "active",
    };
    const recordRequests: string[] = [];
    let saveAttempts = 0;
    await page.route("**/api/chms/**", (route) => {
      const url = new URL(route.request().url());
      switch (url.pathname.split("/").pop()) {
        case "status":
          return route.fulfill({ json: {
            name: "Portal User",
            roles: membershipRoleActive ? ["membership_admin", "super_admin"] : ["super_admin"],
            permissions: membershipRoleActive ? ["member.directory", "members.manage"] : ["member.directory"],
            unlocked: true,
            needsPin: false,
          } });
        case "directory":
          return route.fulfill({ json: {
            people: [{
              id: member.id, first_name: member.first_name, last_name: member.last_name,
              birthday: "12-30", families: [], departments: [], ministries: [], prayerDays: [], positions: [],
            }],
            departments: [], ministries: [], hasNext: false,
          } });
        case "member-record":
          recordRequests.push(url.searchParams.get("id") ?? "");
          return route.fulfill({ json: member });
        case "save-member":
          saveAttempts++;
          if (saveAttempts === 1)
            return route.fulfill({ status: 409, json: { error: "That member number is already in use." } });
          expect(route.request().postData()).toContain(member.id);
          expect(route.request().postData()).toContain("jamie.updated@example.com");
          member.first_name = "Jaime";
          return route.fulfill({ json: { ok: true } });
        default:
          return route.fulfill({ status: 404, json: {} });
      }
    });

    await page.goto("/portal");
    await page.getByRole("button", { name: "Directory", exact: true }).click();
    await page.getByRole("button", { name: "View Jamie Cruz" }).click();
    const profile = page.getByRole("dialog");
    await expect(profile.getByText("December 30")).toBeVisible();
    await expect(profile.getByLabel("Email")).toHaveCount(0);
    expect(recordRequests).toEqual([]);
    const edit = profile.getByRole("button", { name: "Edit member" });
    if (!canManageMembers) {
      await expect(edit).toHaveCount(0);
      await expect(profile.getByRole("button", { name: "Add contribution" })).toHaveCount(0);
      await expect(profile.getByRole("button", { name: "View contributions" })).toHaveCount(0);
      return;
    }

    await edit.click();
    await expect(profile.getByLabel("Birth date")).toHaveValue(member.birth_date);
    await expect(profile.getByLabel("Contact")).toHaveValue(member.contact);
    await expect(profile.getByLabel("Email")).toHaveValue(member.email);
    await profile.getByLabel("Email").fill("discard@example.com");
    await profile.getByRole("button", { name: "Cancel", exact: true }).click();
    await edit.click();
    await expect(profile.getByLabel("Email")).toHaveValue(member.email);
    await profile.getByLabel("First name").fill("Jaime");
    await profile.getByLabel("Email").fill("jamie.updated@example.com");
    const save = profile.getByRole("button", { name: "Save changes" });
    await save.click();
    await expect(profile.getByRole("alert")).toHaveText("That member number is already in use.");
    await expect(profile.getByLabel("Email")).toHaveValue("jamie.updated@example.com");
    await save.click();
    await expect(profile).toBeHidden();
    await expect(page.getByText("Member changes saved.")).toBeVisible();
    await expect(page.getByRole("button", { name: "View Jaime Cruz" })).toBeVisible();
    expect(recordRequests.length).toBeGreaterThanOrEqual(2);
    expect([...new Set(recordRequests)]).toEqual([member.id]);

    await page.getByRole("button", { name: "View Jaime Cruz" }).click();
    await profile.getByRole("button", { name: "Edit member" }).click();
    await expect(profile.getByLabel("Email")).toBeVisible();
    membershipRoleActive = false;
    await page.evaluate(() => {
      const channel = new BroadcastChannel("chms-portal-permissions-changed");
      channel.postMessage(null);
      channel.close();
    });
    await expect(profile).toBeHidden();
    await page.getByRole("button", { name: "View Jaime Cruz" }).click();
    await expect(profile.getByLabel("Email")).toHaveCount(0);
    await expect(profile.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expect(profile.getByRole("button", { name: "Edit member" })).toHaveCount(0);
    await expect(profile.getByText("December 30")).toBeVisible();
  });
}

for (const superAdmin of [false, true]) {
  test(`${superAdmin ? "Super Admin after a Finance grant" : "Finance Admin"} saves from Finance popups`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    const member = { id: "53450000-0000-0000-0000-000000000002", first_name: "Jamie", last_name: "Cruz", member_number: "M-001" };
    const cash = {
      id: "cash-entry", member_id: member.id, method: "cash", status: "verified",
      amount_cents: 20000, given_on: "2026-12-01", reference: null,
      current_receipt_id: null, rejection_reason: null, contribution_reversals: [],
      members: member, contribution_allocations: [{
        id: "allocation", type_id: "offering", amount_cents: 20000,
        pledge_period_id: null, event_fee_obligation_id: null,
      }],
    };
    const gcash = { ...cash, id: "gcash-entry", method: "gcash", status: "pending_receipt", given_on: "2026-12-02" };
    let financeGranted = !superAdmin;
    const submitted = new Map<string, FormData>();
    const financeMemberQueries: string[] = [];
    let profileCorrectionAttempts = 0;
    await page.route("**/api/chms/**", async (route) => {
      const url = new URL(route.request().url());
      const operation = url.pathname.split("/").pop()!;
      if (operation === "status") return route.fulfill({ json: {
        name: superAdmin ? "Super Admin" : "Finance Admin",
        roles: [...(superAdmin ? ["super_admin"] : []), ...(financeGranted ? ["finance_admin"] : [])],
        permissions: financeGranted ? ["member.directory", "finance.record", "finance.reverse", "finance.pledges"] : ["member.directory"],
        unlocked: true, needsPin: false,
      } });
      if (operation === "directory") return route.fulfill({ json: {
        people: [{ ...member, birthday: null, families: [], departments: [], ministries: [], prayerDays: [], positions: [] }],
        departments: [], ministries: [], hasNext: false,
      } });
      if (operation === "finance") {
        const memberFilter = url.searchParams.get("member");
        if (memberFilter) financeMemberQueries.push(memberFilter);
        return route.fulfill({ json: {
          rows: [cash, gcash], people: [member], pledgeTargets: [], feeTargets: [], report: [], analytics: null,
          types: [
            { id: "offering", name: "Offering", code: "offering", classification: "donation" },
            { id: "pledge", name: "Pledge", code: "pledge", classification: "pledge" },
          ],
        } });
      }
      if (["record-giving", "correct-cash-giving", "create-pledge"].includes(operation)) {
        const request = route.request();
        const payload = request.postDataBuffer();
        const body = new Response(payload ? Uint8Array.from(payload) : null, {
          headers: { "content-type": request.headers()["content-type"] },
        });
        const fields = await body.formData();
        submitted.set(operation, fields);
        if (operation === "correct-cash-giving" && fields.get("reason") === "Corrected in Directory" && ++profileCorrectionAttempts === 1)
          return route.fulfill({ status: 503, json: { error: "Could not save the correction. Try again." } });
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({ status: 404, json: {} });
    });

    await page.goto("/portal");
    const dock = page.getByRole("navigation", { name: "Portal navigation" });
    const divider = dock.locator(".dock-divider");
    const finance = dock.getByRole("button", { name: "Finance", exact: true });
    if (superAdmin) {
      await expect(dock).toBeVisible();
      await expect(finance).toHaveCount(0);
      await expect(divider).toHaveCount(0);
      financeGranted = true;
      await page.evaluate(() => {
        const channel = new BroadcastChannel("chms-portal-permissions-changed");
        channel.postMessage(null);
        channel.close();
      });
    }
    await expect(divider).toBeVisible();
    await expect(divider).toHaveCSS("width", "2px");
    await expect(divider).toHaveCSS("background-color", "rgb(99, 99, 99)");
    await expect(dock.locator(".dock-divider + button")).toHaveText("Finance");
    await finance.click();
    await page.getByRole("button", { name: "Add contribution", exact: true }).click();
    const contribution = page.getByRole("dialog", { name: "Add contribution" });
    await contribution.getByRole("combobox", { name: "Category", exact: true }).selectOption("offering");
    await contribution.getByLabel("Amount (₱)", { exact: true }).fill("75");
    await contribution.getByRole("button", { name: "Save contribution" }).click();
    await expect(contribution).toBeHidden();
    await expect(page.getByText("Contribution saved.", { exact: true })).toBeVisible();
    expect(submitted.get("record-giving")?.get("amount")).toBe("75");

    const ledger = page.getByRole("region", { name: "Giving ledger entries" });
    const gcashEntry = ledger.getByRole("article").filter({ hasText: "Receipt needed" });
    await expect(gcashEntry.getByText("GCash", { exact: true })).toBeVisible();
    await expect(gcashEntry.getByRole("button", { name: "Edit contribution" })).toHaveCount(0);
    const cashEntry = ledger.getByRole("article").filter({ hasText: "verified" });
    await expect(cashEntry.locator("details")).not.toHaveAttribute("open");
    const edit = cashEntry.getByRole("button", { name: "Edit contribution" });
    await expect(edit).toBeVisible();
    await edit.click();
    const correction = page.getByRole("dialog", { name: "Edit cash contribution" });
    await expect(correction.getByRole("combobox", { name: "Giver" })).toHaveValue("Jamie Cruz (M-001)");
    await expect(correction.getByLabel("Amount (₱)", { exact: true })).toHaveValue("200.00");
    await correction.getByLabel("Amount (₱)", { exact: true }).fill("220");
    await correction.getByLabel("Reason for correction").fill("Corrected cash amount");
    await correction.getByRole("button", { name: "Save correction" }).click();
    await expect(correction).toBeHidden();
    await expect(page.getByText("Contribution corrected.", { exact: true })).toBeVisible();
    expect(submitted.get("correct-cash-giving")?.get("id")).toBe(cash.id);
    expect(submitted.get("correct-cash-giving")?.get("amount")).toBe("220");

    await page.getByRole("button", { name: "Add pledge", exact: true }).click();
    const pledge = page.getByRole("dialog", { name: "Add pledge" });
    await pledge.getByLabel("Pledge title").fill("Youth outreach");
    await pledge.getByRole("combobox", { name: "Member", exact: true }).fill("Jamie");
    await pledge.getByRole("option", { name: "Jamie Cruz (M-001)" }).click();
    await pledge.getByRole("combobox", { name: "Contribution category" }).selectOption("pledge");
    await pledge.getByRole("combobox", { name: "Frequency" }).selectOption("one_time");
    await expect(pledge.getByLabel("End month")).toHaveCount(0);
    await pledge.getByLabel("Expected amount per installment (₱)").fill("250");
    await pledge.getByRole("button", { name: "Save pledge schedule" }).click();
    await expect(pledge).toBeHidden();
    await expect(page.getByText("Pledge schedule saved.", { exact: true })).toBeVisible();
    expect(submitted.get("create-pledge")?.get("title")).toBe("Youth outreach");
    expect(submitted.get("create-pledge")?.get("member")).toBe(member.id);

    await dock.getByRole("button", { name: "Directory", exact: true }).press("Enter");
    await page.getByRole("button", { name: "View Jamie Cruz" }).click();
    const profile = page.getByRole("dialog", { name: "Jamie Cruz", exact: true });
    await expect(profile.getByRole("button", { name: "Edit member" })).toHaveCount(0);

    await profile.getByRole("button", { name: "Add contribution", exact: true }).click();
    await expect(contribution.getByText("Jamie Cruz", { exact: true })).toBeVisible();
    await contribution.getByRole("combobox", { name: "Category", exact: true }).selectOption("offering");
    await contribution.getByLabel("Amount (₱)", { exact: true }).fill("125");
    await contribution.getByRole("button", { name: "Save contribution" }).click();
    await expect(profile.getByText("Contribution saved.", { exact: true })).toBeVisible();
    expect(submitted.get("record-giving")?.get("member")).toBe(member.id);

    await profile.getByRole("button", { name: "Add pledge", exact: true }).click();
    await expect(pledge.getByText("Jamie Cruz", { exact: true })).toBeVisible();
    await pledge.getByLabel("Pledge title").fill("Directory pledge");
    await pledge.getByRole("combobox", { name: "Contribution category" }).selectOption("pledge");
    await pledge.getByRole("combobox", { name: "Frequency" }).selectOption("one_time");
    await pledge.getByLabel("Expected amount per installment (₱)").fill("300");
    await pledge.getByRole("button", { name: "Save pledge schedule" }).click();
    await expect(profile.getByText("Pledge schedule saved.", { exact: true })).toBeVisible();
    expect(submitted.get("create-pledge")?.get("member")).toBe(member.id);

    await profile.getByRole("button", { name: "View contributions" }).click();
    const memberLedger = page.getByRole("dialog", { name: "Contributions for Jamie Cruz" });
    const editInProfile = memberLedger.getByRole("button", { name: "Edit contribution" });
    await expect(editInProfile).toHaveCount(1);
    await editInProfile.click();
    await expect(correction.getByLabel("Amount (₱)", { exact: true })).toHaveValue("200.00");
    await correction.getByLabel("Amount (₱)", { exact: true }).fill("275");
    await correction.getByLabel("Reason for correction").fill("Corrected in Directory");
    await correction.getByRole("button", { name: "Save correction" }).click();
    await expect(correction.getByRole("alert")).toHaveText("Could not save the correction. Try again.");
    await expect(correction.getByLabel("Amount (₱)", { exact: true })).toHaveValue("275");
    await correction.getByRole("button", { name: "Save correction" }).click();
    await expect(profile.getByText("Contribution corrected.", { exact: true })).toBeVisible();
    expect(submitted.get("correct-cash-giving")?.get("id")).toBe(cash.id);
    expect(submitted.get("correct-cash-giving")?.get("member")).toBe(member.id);
    expect(financeMemberQueries.length).toBeGreaterThanOrEqual(3);
    expect([...new Set(financeMemberQueries)]).toEqual([member.id]);
  });
}

test("Bookings shows the Manila schedule and fills request dates from the calendar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 750 });
  await page.clock.setFixedTime(new Date("2026-12-09T09:00:00+08:00"));
  const reservation = {
    id: "year-end", title: "Year-end booking", purpose: "",
    starts_at: "2026-12-31T15:00:00Z", ends_at: "2027-01-01T16:00:00Z",
  };
  let submitted: FormData | undefined;
  await page.route("**/api/chms/**", async (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname.split("/").pop()) {
      case "status":
        return route.fulfill({ json: { name: "Member", roles: ["member"], permissions: ["reservation.request"], unlocked: true, needsPin: false } });
      case "reservations":
        return route.fulfill({ json: { rows: [], review: false, request: true } });
      case "booking-calendar":
        return route.fulfill({ json: {
          reservations: [reservation],
          events: [],
          announcements: url.searchParams.get("year") === "2027"
            ? [{ id: "announcement", title: "New Year fellowship", event_date: "2027-01-02", content: "" }]
            : [],
        } });
      case "request-reservation": {
        const request = route.request();
        const payload = request.postDataBuffer();
        submitted = await new Response(payload ? Uint8Array.from(payload) : null, {
          headers: { "content-type": request.headers()["content-type"] },
        }).formData();
        return route.fulfill({ json: { ok: true } });
      }
      default:
        return route.fulfill({ status: 404, json: {} });
    }
  });

  await page.goto("/portal");
  await page.getByRole("navigation", { name: "Portal navigation" }).getByRole("button", { name: "Bookings", exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Booking calendar" })).toBeVisible();
  await page.getByRole("button", { name: /Dec 31, 2026, Approved bookings/ }).click();
  await expect(page.getByText("Year-end booking", { exact: true })).toBeVisible();
  await page.getByLabel("Activity name").fill("Team meeting");
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.getByText("January 2027", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Jan 1, 2027, Approved bookings/ })).toBeVisible();
  await page.getByRole("button", { name: /Jan 2, 2027, Church events or announcements/ }).click();
  await expect(page.getByText("New Year fellowship", { exact: true })).toBeVisible();
  await expect(page.getByText("Year-end booking", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Start date", { exact: true })).toHaveValue("2027-01-02");
  await expect(page.getByLabel("End date", { exact: true })).toHaveValue("2027-01-02");
  await expect(page.getByLabel("Activity name")).toHaveValue("Team meeting");
  await page.getByLabel("Purpose").fill("Plan the next meeting");
  await page.getByLabel("Start time (Manila)").fill("10:00");
  await page.getByLabel("End time (Manila)").fill("11:00");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(submitted?.get("starts_at")).toBe("2027-01-02T10:00");
  expect(submitted?.get("ends_at")).toBe("2027-01-02T11:00");
});

test("calendar maintenance edits and confirms deletion of an event and an announcement", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-09T09:00:00+08:00"));
  let canManage = false;
  let event = { id: "event", title: "Worship Evening", description: "Music and prayer",
    starts_at: "2026-12-11T10:00:00Z", ends_at: "2026-12-11T12:00:00Z" };
  let announcement = { id: "notice", title: "Fellowship Update", content: "Meet in the fellowship hall.",
    event_date: "2026-12-12", status: "published" };
  const deleted = new Set<string>();
  await page.route("**/api/chms/**", async (route) => {
    const request = route.request();
    const operation = new URL(request.url()).pathname.split("/").pop();
    switch (operation) {
      case "status":
        return route.fulfill({ json: { name: "Member", roles: canManage ? ["member", "media_admin"] : ["member"],
          permissions: canManage ? ["member.directory", "events.manage", "announcement.review", "announcement.submit"] : ["member.directory"],
          unlocked: true, needsPin: false } });
      case "login-options":
        return route.fulfill({ json: { demoMode: false } });
      case "calendar":
      case "announcements": {
        const feed = { rows: deleted.has("notice") ? [] : [announcement], review: canManage };
        if (operation === "announcements") return route.fulfill({ json: feed });
        return route.fulfill({ json: { events: deleted.has("event") ? [] : [event],
          announcements: feed.rows, announcementFeed: feed, reservations: [], birthdays: [] } });
      }
      case "edit-event":
      case "edit-announcement":
      case "delete-event":
      case "delete-announcement": {
        const payload = request.postDataBuffer();
        const form = await new Response(payload ? Uint8Array.from(payload) : null, {
          headers: { "content-type": request.headers()["content-type"] },
        }).formData();
        const id = String(form.get("id"));
        if (operation === "edit-event") {
          expect(id).toBe(event.id);
          expect(form.get("starts_at")).toBe("2026-12-11T18:00");
          event = { ...event, title: String(form.get("title")) };
        } else if (operation === "edit-announcement") {
          expect(id).toBe(announcement.id);
          expect(form.get("event_date")).toBe("2026-12-12");
          announcement = { ...announcement, title: String(form.get("title")) };
        } else {
          expect(id).toBe(operation === "delete-event" ? event.id : announcement.id);
          deleted.add(id);
        }
        return route.fulfill({ json: { ok: true } });
      }
      default:
        return route.fulfill({ status: 404, json: {} });
    }
  });

  async function openCalendar() {
    await page.goto("/portal");
    await page.getByRole("navigation", { name: "Portal navigation" }).getByRole("button", { name: "Calendar", exact: true }).click();
  }
  await openCalendar();
  await page.getByRole("button", { name: "Church event: Worship Evening" }).click();
  let dialog = page.getByRole("dialog", { name: "Worship Evening" });
  await expect(dialog.getByRole("button", { name: "Edit event" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Delete event" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close details" }).click();
  await expect(page.getByRole("button", { name: "Edit announcement" })).toHaveCount(0);

  canManage = true;
  await openCalendar();
  await page.getByRole("button", { name: "Church event: Worship Evening" }).click();
  dialog = page.getByRole("dialog", { name: "Worship Evening" });
  await dialog.getByRole("button", { name: "Edit event" }).click();
  const starts = dialog.getByLabel("Starts (Manila time)");
  const ends = dialog.getByLabel("Ends (Manila time)");
  await expect(starts).toHaveValue("2026-12-11T18:00");
  await expect(ends).toHaveValue("2026-12-11T20:00");
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    const startBox = (await starts.boundingBox())!;
    const endBox = (await ends.boundingBox())!;
    const dialogBox = (await dialog.boundingBox())!;
    expect(endBox.y).toBeGreaterThanOrEqual(startBox.y + startBox.height);
    expect(Math.max(startBox.x + startBox.width, endBox.x + endBox.width))
      .toBeLessThan(dialogBox.x + dialogBox.width);
  }
  await dialog.getByLabel("Title").fill("Evening Worship");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Church event: Evening Worship" }).click();

  dialog = page.getByRole("dialog", { name: "Evening Worship" });
  await dialog.getByRole("button", { name: "Delete event" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(deleted.size).toBe(0);
  await dialog.getByRole("button", { name: "Delete event" }).click();
  await dialog.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(page.getByRole("button", { name: "Church event: Evening Worship" })).toHaveCount(0);

  const feed = page.getByRole("region", { name: "Announcements", exact: true });
  const toggle = feed.getByRole("button", { name: "Edit announcements", exact: true });
  const editAnnouncement = feed.getByRole("button", { name: "Edit announcement", exact: true });
  const deleteAnnouncement = feed.getByRole("button", { name: "Delete announcement" });
  await expect(feed.getByRole("button", { name: "Add announcement" })).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(editAnnouncement).toHaveCount(0);
  await expect(deleteAnnouncement).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(editAnnouncement).toHaveText("");
  await expect(deleteAnnouncement).toHaveText("");
  await toggle.click();
  await expect(editAnnouncement).toHaveCount(0);
  await expect(deleteAnnouncement).toHaveCount(0);
  await toggle.click();
  await editAnnouncement.click();
  const announcementRecord = feed.getByRole("article").filter({ hasText: "Fellowship Update" });
  await announcementRecord.getByLabel("Title").fill("Fellowship Reminder");
  await announcementRecord.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Announcement: Fellowship Reminder" }).click();
  dialog = page.getByRole("dialog", { name: "Fellowship Reminder" });
  await dialog.getByRole("button", { name: "Delete announcement" }).click();
  await dialog.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(page.getByRole("button", { name: "Announcement: Fellowship Reminder" })).toHaveCount(0);
  await expect(feed.getByText("No announcements yet.")).toBeVisible();
});

test("landing fits phone, tablet, and desktop viewports", async ({ page }) => {
  const location = "Mother Ignacia, Diliman, Quezon City";
  await page.route("**/api/chms/public", (route) => route.fulfill({ json: [
    { key: "service_info", value: "9:00 AM" },
    { key: "location", value: location },
  ] }));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Watch Live" })).toHaveAttribute(
    "href", "https://www.youtube.com/@theovercomerchurch",
  );
  const timeline = page.getByTitle("UPCI Overcomers Church Facebook timeline");
  await timeline.scrollIntoViewIfNeeded();
  await expect(timeline).toHaveAttribute("src", /facebook\.com\/plugins\/page\.php/, { timeout: 15_000 });
  const hero = page.locator("main > section").first();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => {
      const { clientWidth, scrollWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    })).toBe(0);
    await expect.poll(() => hero.evaluate((section) => {
      const bounds = section.getBoundingClientRect();
      return Math.round(bounds.left) === 0 &&
        Math.round(bounds.right) === document.documentElement.clientWidth;
    })).toBe(true);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(page.getByText("You Are Welcome Here", { exact: true })).toBeInViewport();
  await expect(hero.getByText("An Apostolic Church", { exact: true })).toBeInViewport();
  await expect(page.getByRole("banner").getByRole("link", { name: "Member Portal" })).toHaveAttribute("href", "/portal");

  const planVisit = hero.getByRole("link", { name: "Plan a Visit" });
  await expect(planVisit).toHaveAttribute("href", "https://www.facebook.com/theovercomerchurch");
  await expect(planVisit).toHaveAttribute("target", "_blank");
  const worship = hero.getByRole("region", { name: "Sunday Worship" });
  await expect(worship.getByText("9:00 AM")).toBeVisible();
  const map = await worship.getByRole("link", { name: "Get Directions" }).getAttribute("href");
  expect(new URL(map!).searchParams.get("destination")).toBe(location);
});

test("mobile keyboard opens the menu, tabs through links, and restores focus", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/");
  // Desktop WebKit's default keyboard-navigation preference skips links with plain Tab.
  const tabToLink = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  await page.keyboard.press(tabToLink);
  await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  const toggle = page.locator('[aria-controls="church-navigation"]');
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(navigation.getByRole("link", { name: "Home", exact: true })).toBeFocused();
  await page.keyboard.press(tabToLink);
  await expect(navigation.getByRole("link", { name: "About Us" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
});

test("Quick Give links to Facebook and the reel autoplays muted", async ({ page }, testInfo) => {
  await page.route("**/api/chms/public", (route) => route.fulfill({ json: [] }));
  const videoRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/overcomers/church-video.mp4")) videoRequests.push(request.url());
  });
  await page.goto("/");
  const reel = page.locator("video");
  await reel.scrollIntoViewIfNeeded();
  await expect(reel).toHaveJSProperty("autoplay", true);
  await expect(reel).toHaveJSProperty("muted", true);
  await expect(reel).toHaveJSProperty("controls", true);
  await expect.poll(() => reel.evaluate((video) => (video as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
  expect(videoRequests.length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "₱50", exact: true }).click();
  const givingLink = page.getByRole("link", { name: "Ask about giving ₱50", exact: true });
  await expect(givingLink).toHaveAttribute("href", "https://www.facebook.com/theovercomerchurch");
  await expect(givingLink).toHaveAttribute("target", "_blank");
  await expect(reel).toHaveAttribute("poster", "/overcomers/church-reel-poster.webp");
  await expect(reel.locator('track[kind="captions"][srclang="en"]')).toHaveAttribute("src", "/overcomers/church-reel-en.vtt");
  await page.getByText("Read the sanctuary reel description", { exact: true }).click();
  await expect(page.locator("#sanctuary-reel-description")).toBeVisible();
  const metrics = await page.evaluate(() => {
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    return {
      domContentLoadedMs: Math.round(navigation.domContentLoadedEventEnd),
      documentTransferBytes: navigation.transferSize,
    };
  });
  await testInfo.attach("landing-navigation", {
    body: JSON.stringify({ ...metrics, videoRequests: videoRequests.length }, null, 2),
    contentType: "application/json",
  });
});

for (const route of ["/", "/portal"]) {
  test("WCAG A and AA automated checks for " + route, async ({ page }) => {
    await page.goto(route);
    if (route === "/portal") await expect(page.getByLabel("Email address")).toBeVisible();
    await page.addScriptTag({ content: axe.source });
    const violations = await page.evaluate(async () => {
      const audit = (window as typeof window & { axe: typeof axe }).axe;
      const result = await audit.run({ exclude: [["iframe"]] }, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      });
      return result.violations.map(({ id, nodes }) => ({
        id, targets: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
      }));
    });
    expect(violations).toEqual([]);
  });
}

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
    if (superAdmin) {
      await expect(page.getByRole("navigation", { name: "Portal navigation" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Finance", exact: true })).toHaveCount(0);
      financeGranted = true;
      await page.evaluate(() => {
        const channel = new BroadcastChannel("chms-portal-permissions-changed");
        channel.postMessage(null);
        channel.close();
      });
    }
    await page.getByRole("button", { name: "Finance", exact: true }).click();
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

    const dock = page.getByRole("navigation", { name: "Portal navigation" });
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

test("landing fits phone, tablet, and desktop viewports", async ({ page }) => {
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
        Math.round(bounds.right) === document.documentElement.clientWidth &&
        Math.round(bounds.bottom + scrollY) >= innerHeight;
    })).toBe(true);
  }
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

test("Quick Give links to Facebook and the reel waits for playback", async ({ page }, testInfo) => {
  const videoRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/overcomers/church-video.mp4")) videoRequests.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "₱50", exact: true }).click();
  const givingLink = page.getByRole("link", { name: "Ask about giving ₱50", exact: true });
  await expect(givingLink).toHaveAttribute("href", "https://www.facebook.com/theovercomerchurch");
  await expect(givingLink).toHaveAttribute("target", "_blank");
  const reel = page.locator("video");
  await expect(reel).toHaveAttribute("preload", "none");
  await expect(reel).toHaveAttribute("poster", "/overcomers/church-reel-poster.webp");
  await expect(reel.locator('track[kind="captions"][srclang="en"]')).toHaveAttribute("src", "/overcomers/church-reel-en.vtt");
  await page.getByText("Read the sanctuary reel description", { exact: true }).click();
  await expect(page.locator("#sanctuary-reel-description")).toBeVisible();
  expect(await reel.getAttribute("autoplay")).toBeNull();
  expect(videoRequests).toEqual([]);
  const metrics = await page.evaluate(() => {
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    return {
      domContentLoadedMs: Math.round(navigation.domContentLoadedEventEnd),
      documentTransferBytes: navigation.transferSize,
    };
  });
  await testInfo.attach("landing-navigation", {
    body: JSON.stringify({ ...metrics, videoRequestsBeforePlay: videoRequests.length }, null, 2),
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

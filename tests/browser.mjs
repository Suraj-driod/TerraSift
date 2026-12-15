import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";

const base = process.env.TEST_BASE_URL || "http://127.0.0.1:4173/TerraSift/";
const browser = await chromium.launch({
  channel:
    process.env.TEST_BROWSER_CHANNEL ||
    (process.platform === "win32" ? "msedge" : undefined),
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 960 },
  deviceScaleFactor: 1,
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (err) => errors.push(err.message));
const screenshots = new URL("../docs/screenshots/", import.meta.url);
const capture = async (name) => {
  if (process.env.CAPTURE_SCREENSHOTS === "1") {
    await mkdir(screenshots, { recursive: true });
    await page.screenshot({
      fullPage: name.startsWith("reports"),
      path: fileURLToPath(new URL(name, screenshots)),
    });
  }
};
try {
  await page.goto(base);
  await page.getByText("Live data", { exact: true }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.match(
    await page
      .getByRole("link", { name: "Report on Telegram" })
      .getAttribute("href"),
    /^https:\/\/t.me\/[a-zA-Z\d_]+$/,
  );
  await capture("landing.png");
  await page.getByRole("navigation").getByText("How it works").click();
  assert.match(page.url(), /workflow$/);
  await page.getByRole("navigation").getByText("About").click();
  assert.match(page.url(), /about$/);
  await page
    .getByRole("navigation")
    .getByText("Reports", { exact: true })
    .click();
  await page.reload();
  await page.getByText("Live data", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "Community Reports" }).waitFor();
  const records = page.locator("tbody tr");
  if (await records.count()) {
    const id = await records.first().locator("td").first().innerText();
    await page.getByPlaceholder("Report ID or waste type").fill(id);
    assert.equal(await records.count(), 1);
    await page.getByRole("button", { name: "View " + id, exact: true }).click();
    await page.getByRole("dialog").getByText("Cleanup timeline").waitFor();
    await page.keyboard.press("Escape");
    await page
      .getByPlaceholder("Report ID or waste type")
      .fill("no_such_record");
    await page.getByText("No reports match your filters.").waitFor();
    await page.getByRole("button", { name: "Clear all filters" }).click();
  }
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("Waste category").waitFor();
  await page.getByLabel("From (IST)").fill("2100-01-01");
  await page.getByRole("button", { name: "Clear all filters" }).click();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("button", { name: "Refresh reports" }).click();
  await page.waitForFunction(
    () => !document.querySelector('[aria-label="Refresh reports"]').disabled,
  );
  await capture("reports.png");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
  await capture("reports-mobile.png");
  await page.getByRole("button", { name: "Navigation menu" }).click();
  await page.getByRole("navigation").getByText("Home", { exact: true }).click();
  await page.locator(".hero-art img").waitFor();
  await capture("landing-mobile.png");
  await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
  console.log(
    "Live production build, navigation, report details, refresh and mobile layout passed.",
  );

  // Isolated browser-only data exercises larger datasets, updates and failure recovery.
  await page.setViewportSize({ width: 1280, height: 900 });
  const at = "2026-12-15T10:00:00.000Z";
  let count = 26,
    resolved = false,
    fail = false,
    calls = 0;
  await page.route("**/reports?*", async (route) => {
    calls++;
    if (fail)
      return route.fulfill({
        status: 503,
        headers: { "Access-Control-Allow-Origin": "*" },
        body: "{}",
      });
    const reports = Array.from({ length: count }, (_, i) => ({
      id: "TS-" + (100 + i),
      createdAt: at,
      updatedAt: null,
      history: [],
      status: i === 0 && resolved ? "resolved" : "open",
      priority: i === 0 ? "High" : "Medium",
      wasteType: i === 0 ? "Plastic" : "Paper",
    }));
    const stats = {
      total: count,
      resolutionRate: resolved ? Math.round(100 / count) : 0,
      byStatus: {
        open: count - Number(resolved),
        assigned: 0,
        in_progress: 0,
        resolved: Number(resolved),
      },
      byCategory: count ? { Plastic: 1, Paper: count - 1 } : {},
      byDay: count ? { "2026-12-15": count } : {},
    };
    return route.fulfill({
      json: {
        reports,
        total: count,
        page: 1,
        pageSize: 100,
        revision: "test",
        asOf: at,
        stats,
      },
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await page.clock.install();
  await page.goto(base + "#/reports");
  await page.reload();
  await page.getByText("26 submitted").waitFor();
  await page.getByRole("button", { name: "Next page" }).click();
  assert.equal(
    await records.first().locator("td").first().innerText(),
    "TS-110",
  );
  await page.getByLabel("Rows").selectOption("25");
  assert.equal(await records.count(), 25);
  await page.getByLabel("Priority", { exact: true }).selectOption("High");
  assert.equal(await records.count(), 1);
  await page.getByRole("button", { name: "Clear all filters" }).click();
  await page.getByLabel("Sort", { exact: true }).selectOption("oldest");
  assert.equal(
    await records.first().locator("td").first().innerText(),
    "TS-125",
  );
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("Waste category").selectOption("Plastic");
  assert.equal(await records.count(), 1);
  await page.getByRole("button", { name: "Clear all filters" }).click();

  count++;
  resolved = true;
  await page.clock.fastForward(61000);
  await page.getByText("27 submitted").waitFor();
  await page.getByLabel("Status", { exact: true }).selectOption("resolved");
  assert.equal(
    await records.first().locator("td").first().innerText(),
    "TS-100",
  );
  const before = calls;
  await page.evaluate(() =>
    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    }),
  );
  await page.clock.fastForward(61000);
  assert.equal(calls, before);
  await page.evaluate(() => {
    delete document.visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  fail = true;
  await page.getByRole("button", { name: "Refresh reports" }).click();
  await page.getByText(/Showing the last successful update/).waitFor();
  await page.getByText("Offline", { exact: true }).waitFor();
  fail = false;
  count = 0;
  resolved = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await page.getByText("No submitted reports yet.").waitFor();
  await page.goto(base + "#/reports?report=INVALID");
  await page.getByRole("heading", { name: "Invalid report ID" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Isolated pagination, filters, visible-tab polling, status changes, empty, invalid ID and stale/error recovery passed.",
  );
} finally {
  await browser.close();
}


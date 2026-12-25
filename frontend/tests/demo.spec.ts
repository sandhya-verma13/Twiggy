import { test, expect } from "@playwright/test";

test.use({
  launchOptions: process.platform === "win32" ? { channel: "msedge" } : {},
});

test("demo access works in a fresh browser and isolates visitors", async ({
  browser,
}) => {
  const base = process.env.DEMO_URL || "http://localhost:5173";
  async function visit() {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(base);
    await page.getByRole("button", { name: "Try demo" }).click();
    await expect(
      page.getByRole("heading", { name: "What sounds good?" }),
    ).toBeVisible();
    await expect(page.getByText(/Bengaluru.*veg/).first()).toBeVisible();
    return page;
  }
  const a = await visit();
  await a.getByRole("button", { name: "Explore" }).click();
  await a.setViewportSize({ width: 375, height: 812 });
  await a.getByRole("button", { name: "Dosa", exact: true }).click();
  await expect(a.getByLabel("Search catalogue")).toHaveValue("Dosa");
  await expect(a.getByText("Clear filters")).toBeVisible();
  await a.getByText("Clear filters").click();
  await expect(a.getByLabel("Search catalogue")).toHaveValue("");
  await a.getByLabel("Search catalogue").fill("D0001");
  await expect(a.locator(".dish-grid article")).toHaveCount(1);
  await a.getByRole("button", { name: "Add", exact: true }).click();
  await expect(a.locator("aside")).toContainText("Mysore Masala Dosa");
  await a.getByRole("button", { name: "Cart (1)", exact: true }).click();
  await expect(a.getByText("Preview order")).toBeInViewport();
  expect(
    await a.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  const b = await visit();
  await expect(b.locator("aside")).toContainText("Add a dish");
  await expect(b.locator("aside")).not.toContainText("Mysore Masala Dosa");
  await a.context().close();
  await b.context().close();
});

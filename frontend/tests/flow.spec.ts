import { test, expect } from "@playwright/test";
test.use({
  launchOptions: process.platform === "win32" ? { channel: "msedge" } : {},
});
test("signup, commerce, tracking and mobile chat", async ({ page }) => {
  test.setTimeout(90000);
  page.on("pageerror", (e) => console.log(e.stack));

  await page.goto("http://localhost:5173");
  await page.getByText("Create account").click();
  await page.locator("[name=email]").fill("user" + Date.now() + "@example.org");
  await page.locator("[name=password]").fill(crypto.randomUUID());
  await page.locator("[name=address]").fill("1 Test Street");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Explore" }).click();
  await expect(page.getByText("3,000 dishes")).toBeVisible();
  await page.getByLabel("Catalogue page").first().selectOption("125");
  await expect(page.getByText(/D3000/)).toBeVisible();
  await page.getByLabel("Search catalogue").fill("D0001");
  await expect(page.locator(".dish-grid article")).toHaveCount(1);
  await expect(page.getByText(/D0001/)).toBeVisible();
  await page.getByRole("button", { name: "Nearby kitchens" }).click();
  await expect
    .poll(() =>
      page
        .locator("section .dish-row img")
        .first()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.getByText("Menu →").first().click();
  await expect
    .poll(() =>
      page
        .locator("section .dish-row img")
        .first()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: /^\+ ₹/ }).first().click();
  await expect
    .poll(() =>
      page
        .locator("aside img")
        .first()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.getByText("Preview order").click();
  await page.getByText("Confirm and place order").click();
  await expect(page.getByText("Cancel order")).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator("section .photo-line img")
        .first()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.getByText("Cancel order").click();
  await expect(page.getByText("CANCELLED")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Genie" }).click();
  await page.getByLabel("Message").fill("order dosa");
  await page.getByText("Send").click();
  await expect(page.getByText(/Reply yes or no/)).toBeVisible({
    timeout: 60000,
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

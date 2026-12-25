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
  await expect(page.locator(".dish-grid article").last()).toContainText(
    "Chilli Paneer (Special)",
  );
  await page.getByLabel("Search catalogue").fill("D0001");
  await expect(page.locator(".dish-grid article")).toHaveCount(1);
  await expect(page.locator(".dish-grid")).toContainText("Mysore Masala Dosa");
  await expect(page.locator(".dish-grid")).not.toContainText("D0001");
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
  await page.getByRole("button", { name: "Genie", exact: true }).click();
  await expect(page.locator(".thread")).not.toContainText(
    /Ollama|qwen|show desserts|showdataset/i,
  );
  await page.getByLabel("Message").fill("order dosa");
  await page.getByText("Send").click();
  await expect(page.getByText(/Reply yes or no/)).toBeVisible({
    timeout: 60000,
  });
  await page
    .locator(".thread details")
    .first()
    .evaluate((el) => ((el as HTMLDetailsElement).open = true));
  await expect(page.locator(".thread")).not.toContainText(
    /D\d{4}|R\d{3}|Model request|confirmation_id/,
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

test("signup handles a missing API without exposing a JSON parser error", async ({
  page,
}) => {
  await page.route("**/api/signup", (route) =>
    route.fulfill({
      status: 404,
      contentType: "text/plain",
      body: "The page could not be found",
    }),
  );
  await page.goto("http://localhost:5173");
  await page.getByText("Create account").click();
  await page.locator("[name=email]").fill("sample@example.org");
  await page.locator("[name=password]").fill(crypto.randomUUID());
  await page.locator("[name=address]").fill("Test address");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert")).toContainText("API could not be found");
});

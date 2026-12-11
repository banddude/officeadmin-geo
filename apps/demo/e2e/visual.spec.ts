import { expect, test, type Page } from "@playwright/test";

const TOKEN_STORAGE_KEY = "officeadmin-geo.mapbox-public-token";

async function stubMapboxNetwork(page: Page) {
  await page.route("**/api.mapbox.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        version: 8,
        name: "Stub Style",
        sources: {},
        layers: [{ id: "bg", type: "background", paint: { "background-color": "#e2e8f0" } }],
      }),
    }),
  );
  await page.route("**/events.mapbox.com/**", (route) =>
    route.fulfill({ status: 204, body: "" }),
  );
}

async function openMapShell(page: Page) {
  await stubMapboxNetwork(page);
  await page.addInitScript((key) => {
    window.localStorage.setItem(key, "pk.visual-regression-stub-token");
  }, TOKEN_STORAGE_KEY);
  await page.goto("/");
  await expect(page.locator(".topbar h1")).toHaveText("Los Angeles operations");
  await expect(page.locator(".demo-nav")).toBeVisible();
  await expect(page.locator(".floating-panel")).toBeVisible();
}

test("setup screen matches desktop baseline", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator(".setup-card h1")).toHaveText("Connect Mapbox");
  await expect(page).toHaveScreenshot("setup-desktop.png");
});

test("operations map shell matches desktop baseline", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openMapShell(page);
  await expect(page).toHaveScreenshot("map-shell-desktop.png");
});

test("2D toggle, Clean theme, and job selection match desktop baseline", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openMapShell(page);

  await page.getByRole("button", { name: "Job view" }).click();
  await page.getByRole("button", { name: "3D" }).click();
  await page.getByRole("button", { name: "Natural" }).click();

  await expect(page.locator(".floating-panel h2")).toHaveText("Silver Lake TI");
  await expect(page.getByRole("button", { name: "2D" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Clean" })).toBeVisible();
  await expect(page).toHaveScreenshot("map-shell-desktop-2d-selected.png");
});

test("operations map shell matches iPad baseline", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await openMapShell(page);
  await expect(page).toHaveScreenshot("map-shell-ipad.png");
});

test("operations map shell matches iPhone baseline", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openMapShell(page);
  await expect(page).toHaveScreenshot("map-shell-iphone.png");
});

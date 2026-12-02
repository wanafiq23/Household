import { test, expect } from "@playwright/test";
for (const path of [
  "/",
  "/shopping-list",
  "/purchases",
  "/household",
  "/settings",
]) {
  test(`unconfigured ${path} requires setup`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
    await expect(
      page.getByRole("heading", { name: "Welcome home." }),
    ).toBeVisible();
    await expect(page.getByText(/Household setup is incomplete/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Sign in", exact: true }),
    ).toBeDisabled();
  });
}
test("registration and password help are accessible from login", async ({
  page,
}) => {
  await page.goto("/login");
  await page
    .getByRole("link", { name: "Create an account", exact: true })
    .click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByLabel("Username", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel("Confirm password", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create account", exact: true }),
  ).toBeDisabled();
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await page.getByRole("link", { name: "Password help" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(
    page.getByRole("heading", { name: "Password help" }),
  ).toBeVisible();
  await expect(
    page.getByText(/Email password resets are unavailable/),
  ).toBeVisible();
  await expect(page.locator("form")).toHaveCount(0);
});

test("registration retries a taken username without creating a second account", async ({
  page,
}) => {
  const requests: Record<string, unknown>[] = [];
  await page.route("**/auth/session", async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({
      status: requests.length === 1 ? 409 : 200,
      contentType: "application/json",
      body: JSON.stringify(
        requests.length === 1
          ? {
              account_created: true,
              error: "That username is already in use. Choose another.",
            }
          : { message: "Username saved." },
      ),
    });
  });
  await page.goto("/register");
  await page.getByLabel("Username", { exact: true }).fill("Family_One");
  await page
    .getByLabel("Email address", { exact: true })
    .fill("family@example.com");
  await page.getByLabel("Password", { exact: true }).fill("abcdef");
  await page.getByLabel("Confirm password", { exact: true }).fill("abcdef");
  // Submit the form directly: the isolated server deliberately disables its
  // submit button because it has no Supabase credentials. All requests are mocked.
  await page
    .locator("form")
    .evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(page.locator("form").getByRole("alert")).toContainText("already in use");
  await expect(page.getByLabel("Email address", { exact: true })).toHaveCount(
    0,
  );
  await page.getByLabel("Username", { exact: true }).fill("Family_Two");
  await page
    .locator("form")
    .evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(page.getByRole("status")).toHaveText("Username saved.");
  expect(requests).toHaveLength(2);
  expect(requests[0]).toMatchObject({
    action: "register",
    username: "Family_One",
  });
  expect(requests[1]).toMatchObject({
    action: "username",
    username: "Family_Two",
    email: null,
    password: null,
  });
});
test("unconfigured APIs reject access without touching a family project", async ({
  request,
}) => {
  for (const method of ["GET", "POST"]) {
    const response = await request.fetch("/api/items", { method });
    expect(response.status()).toBe(503);
    expect((await response.json()).error.code).toBe("NOT_CONFIGURED");
  }
  const same = await request.post("/auth/session", {
    headers: { origin: "http://127.0.0.1:3100" },
    data: {
      action: "login",
      email: "test@example.com",
      password: "test-only-password",
    },
  });
  expect(same.status()).toBe(503);
  const cross = await request.post("/auth/session", {
    headers: { origin: "https://unrelated.example" },
    data: { action: "login" },
  });
  expect(cross.status()).toBe(403);
  expect((await request.get("/not-a-page")).status()).toBe(404);
  for (const path of [
    "/dashboard",
    "/inventory",
    "/products",
    "/products/old-product",
    "/prices",
    "/reports",
  ]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(404);
  }
});
test("auth forms fit mobile widths", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/login", "/register"]) {
    await page.goto(path);
    await expect(
      page.getByLabel("Email address", { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SpendingPrint } from "../../src/components/spending-print";

test("spending PDF includes filtered totals and hides account content", async ({
  page,
}) => {
  const report = renderToStaticMarkup(
    createElement(SpendingPrint, {
      householdName: "Family <home>",
      date: "2026-12-02",
      from: "2026-12-01",
      to: "2026-12-02",
      search: "Rice",
      purchases: [
        {
          id: "rice",
          name: "Rice <preferred>",
          quantity: 0.5,
          unit: "kg",
          unit_price_sen: 3290,
          total_sen: 1645,
          purchase_date: "2026-12-01",
          shopping_item_id: null,
          version: 1,
        },
      ],
    }),
  );
  const css = readFileSync("src/app/globals.css", "utf8");
  await page.setContent(
    `<style>${css}</style><div class="app"><header>Private account</header><main>App controls</main>${report}</div>`,
  );
  const printable = page.getByRole("region", {
    name: "Printable spending report",
    includeHidden: true,
  });
  await expect(printable).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(printable).toBeVisible();
  await expect(page.locator("header")).toBeHidden();
  await expect(page.locator("main")).toBeHidden();
  await expect(printable).toContainText("Family <home>");
  await expect(printable).toContainText("1 Dec 2026 to 2 Dec 2026");
  await expect(printable).toContainText("Item search: Rice");
  await expect(printable.locator(".spending-print-total")).toHaveText(
    "Total spending: RM 16.45 (1 purchase)",
  );
  await expect(printable.locator("tbody tr")).toHaveCount(1);
  await expect(printable.locator("tbody")).toContainText("Rice <preferred>");
  const pdf = await page.pdf({ format: "A4" });
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
});

test("empty spending report shows zero and explains missing purchases", async ({
  page,
}) => {
  const report = renderToStaticMarkup(
    createElement(SpendingPrint, {
      householdName: "Family",
      date: "2026-12-02",
      from: "",
      to: "",
      search: "",
      purchases: [],
    }),
  );
  await page.setContent(report);
  await expect(page.getByRole("region")).toContainText(
    "Total spending: RM 0.00 (0 purchases)",
  );
  await expect(page.getByRole("region")).toContainText(
    "No purchases match these filters.",
  );
});

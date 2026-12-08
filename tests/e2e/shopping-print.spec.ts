import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ShoppingListPrint } from "../../src/components/shopping-list-print";

test("shopping print includes pending quantities and hides private app content", async ({ page }) => {
  const printout = renderToStaticMarkup(
    createElement(ShoppingListPrint, {
      householdName: "Family <home>",
      date: "2026-12-02",
      items: [
        { id: "1", name: "Rice", quantity: 2, unit: "kg", status: "active", version: 1, note: "Brand A <preferred>" },
        { id: "2", name: "Milk", quantity: 3, unit: "bottles", status: "active", version: 1 },
        { id: "4", name: "Bread in basket", quantity: 1, unit: "pack", status: "active", version: 1, in_basket: true },
        { id: "3", name: "Purchased eggs", quantity: 0, unit: "tray", status: "purchased", version: 1 },
      ],
    }),
  );
  const css = readFileSync("src/app/globals.css", "utf8");
  await page.setContent(`<style>${css}</style><div class="app"><main>Private account and budget</main>${printout}</div>`);
  const printable = page.getByRole("region", { name: "Printable shopping list", includeHidden: true });
  await expect(printable).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(printable).toBeVisible();
  await expect(page.locator("main")).toBeHidden();
  await expect(printable).toContainText("Family <home> — Shopping List");
  await expect(printable).toContainText("2 Dec 2026");
  await expect(printable.locator("li")).toHaveText(["Milk — 3 bottles", "Rice — 2 kgBrand A <preferred>"]);
  await expect(printable.locator(".item-note")).toHaveText("Brand A <preferred>");
  await expect(printable.locator(".print-checkbox")).toHaveCount(2);
  await expect(printable).not.toContainText("Purchased eggs");
  await expect(printable).not.toContainText("Bread in basket");
});

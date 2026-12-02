import test from "node:test";
import assert from "node:assert/strict";
import {
  grocerySummary,
  budgetAlertLevel,
  groceryTotal,
  type GroceryData,
  groceryItemSchema,
  groceryPurchaseSchema,
} from "../src/lib/grocery";
const state = (): GroceryData => ({
  household: { id: "home", name: "Family" },
  email: "test@example.com",
  role: "owner",
  items: [
    {
      id: "list",
      name: "Rice",
      quantity: 2,
      unit: "kg",
      status: "active",
      version: 1,
    },
  ],
  purchases: [
    {
      id: "p",
      name: "Rice",
      quantity: 2,
      unit: "kg",
      unit_price_sen: 500,
      total_sen: 1000,
      purchase_date: "2026-12-01",
      shopping_item_id: null,
      version: 1,
    },
  ],
  budgets: [{ month_start: "2026-12-01", amount_sen: 2000 }],
});
test("monthly summaries update after purchase edits and deletes", () => {
  const data = state();
  assert.deepEqual(grocerySummary(data, "2026-12"), {
    spent: 1000,
    budget: 2000,
    remaining: 1000,
    pending: 1,
    usage: 50,
  });
  data.purchases[0].total_sen = 2500;
  assert.equal(grocerySummary(data, "2026-12").remaining, -500);
  data.purchases = [];
  assert.equal(grocerySummary(data, "2026-12").spent, 0);
  assert.equal(grocerySummary(data, "2026-11").budget, undefined);
});
test("unit prices and fractional quantities round consistently to sen", () => {
  assert.equal(groceryTotal(2, 500), 1000);
  assert.equal(groceryTotal(0.125, 3290), 411);
  assert.equal(groceryTotal(0.5, 1), 1);
  assert.equal(groceryTotal(3, 3.333333), 10);
});
test("direct item and purchase validation requires no product or shop", () => {
  assert.equal(
    groceryItemSchema.safeParse({
      name: "Rice",
      quantity: 2,
      unit: "kg",
      request_id: crypto.randomUUID(),
    }).success,
    true,
  );
  assert.equal(
    groceryPurchaseSchema.safeParse({
      name: "Rice",
      quantity: 2,
      unit: "kg",
      unit_price_sen: 500,
      purchase_date: "2026-12-01",
      request_id: crypto.randomUUID(),
    }).success,
    true,
  );
  assert.equal(
    groceryItemSchema.safeParse({
      name: "Rice",
      quantity: 0,
      unit: "kg",
      request_id: crypto.randomUUID(),
    }).success,
    false,
  );
});

test("a zero budget differs from an unset budget and purchase totals are bounded", () => {
  const data = state();
  data.budgets[0].amount_sen = 0;
  assert.equal(grocerySummary(data, "2026-12").remaining, -1000);
  data.budgets = [];
  assert.equal(grocerySummary(data, "2026-12").remaining, undefined);
  assert.equal(
    groceryPurchaseSchema.safeParse({
      name: "Rice",
      quantity: 999999,
      unit: "kg",
      unit_price_sen: 100000000,
      purchase_date: "2026-12-01",
      request_id: crypto.randomUUID(),
    }).success,
    false,
  );
});

test("budget alerts use exact 80 and 100 percent thresholds", () => {
  for (const [spent, expected] of [
    [0, null],
    [7999, null],
    [8000, "warning"],
    [9999, "warning"],
    [10000, "reached"],
    [10001, "exceeded"],
  ] as const)
    assert.equal(budgetAlertLevel(spent, 10000), expected);
  assert.equal(budgetAlertLevel(80, 101), null);
  assert.equal(budgetAlertLevel(81, 101), "warning");
  assert.equal(budgetAlertLevel(10000, undefined), null);
  assert.equal(budgetAlertLevel(0, 0), null);
  assert.equal(budgetAlertLevel(1, 0), "exceeded");
});
test("budget alerts clear after purchase removal and follow the selected month", () => {
  const data = state();
  data.purchases[0].total_sen = 1600;
  const selected = grocerySummary(data, "2026-12");
  assert.equal(budgetAlertLevel(selected.spent, selected.budget), "warning");
  const other = grocerySummary(data, "2026-11");
  assert.equal(budgetAlertLevel(other.spent, other.budget), null);
  data.purchases = [];
  const cleared = grocerySummary(data, "2026-12");
  assert.equal(budgetAlertLevel(cleared.spent, cleared.budget), null);
});

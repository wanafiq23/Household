import { z } from "zod";
import { categoryIds } from "./categories";
export type ListItem = {
  id: string;
  name: string;
  note?: string;
  quantity: number;
  unit: string;
  status: "active" | "purchased";
  category?: string;
  in_basket?: boolean;
  version: number;
  created_by?: string | null;
};
export type GroceryPurchase = {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  unit_price_sen: number;
  total_sen: number;
  purchase_date: string;
  shopping_item_id: string | null;
  version: number;
  created_by?: string | null;
};
export type HouseholdMember = {
  user_id: string;
  username: string | null;
  role: string;
};
export type GroceryData = {
  household: { id: string; name: string };
  email: string;
  role: string;
  user_id?: string;
  username?: string | null;
  members?: HouseholdMember[];
  profiles_ready?: boolean;
  /** False until the basket, categories and members migration is applied. */
  features_ready?: boolean;
  items: ListItem[];
  purchases: GroceryPurchase[];
  budgets: { month_start: string; amount_sen: number }[];
};
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,24}$/, "Use 3-24 letters, numbers or underscores.");
export function contributorName(
  userId: string | null | undefined,
  members: HouseholdMember[],
) {
  if (!userId) return "Not recorded";
  const member = members.find((m) => m.user_id === userId);
  if (!member) return "Former member";
  return member.username ? `@${member.username}` : "Household member";
}
const name = z.string().trim().min(1, "Enter an item name.").max(120);
const quantity = z
  .number()
  .positive()
  .max(999999)
  .refine(
    (v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 0.000001,
    "Use up to three decimal places.",
  );
export const groceryItemSchema = z.object({
  name,
  note: z
    .string()
    .trim()
    .max(500, "Use at most 500 characters for the note.")
    .default(""),
  quantity,
  unit: z.string().trim().min(1).max(20),
  status: z.enum(["active", "purchased"]).default("active"),
  category: z.enum(categoryIds).optional(),
  version: z.number().int().positive().optional(),
  request_id: z.uuid(),
});
export const groceryPurchaseSchema = z
  .object({
    name,
    quantity,
    unit: z.string().trim().min(1).max(20),
    unit_price_sen: z.number().min(0).max(100000000000),
    purchase_date: z.iso.date(),
    shopping_item_id: z.uuid().nullable().optional(),
    version: z.number().int().positive().optional(),
    request_id: z.uuid(),
  })
  .refine(
    (value) => groceryTotal(value.quantity, value.unit_price_sen) <= 100000000,
    {
      message: "A purchase total cannot exceed RM1,000,000.",
    },
  );
export function grocerySummary(data: GroceryData, month: string) {
  const purchases = data.purchases.filter((p) =>
    p.purchase_date.startsWith(month),
  );
  const spent = purchases.reduce((sum, p) => sum + Number(p.total_sen), 0);
  const budget = data.budgets.find(
    (b) => b.month_start === month + "-01",
  )?.amount_sen;
  return {
    spent,
    budget,
    remaining: budget === undefined ? undefined : budget - spent,
    usage: budget ? (spent / budget) * 100 : spent ? 100 : 0,
  };
}

export function budgetAlertLevel(
  spent: number,
  budget: number | undefined,
): "warning" | "reached" | "exceeded" | null {
  if (budget === undefined || (budget === 0 && spent === 0)) return null;
  if (spent > budget) return "exceeded";
  if (spent === budget) return "reached";
  return spent * 100 >= budget * 80 ? "warning" : null;
}

/** The unit price that reproduces an exact total after PostgreSQL rounding. */
export function unitPriceFromTotal(totalSen: number, quantity: number) {
  return Number((totalSen / quantity).toFixed(6));
}

export function groceryTotal(quantity: number, unitPriceSen: number) {
  if (
    !Number.isFinite(quantity) ||
    !Number.isFinite(unitPriceSen) ||
    quantity <= 0 ||
    unitPriceSen < 0
  )
    return 0;
  const q = BigInt(quantity.toFixed(3).replace(".", ""));
  const price = BigInt(unitPriceSen.toFixed(6).replace(".", ""));
  return Number((q * price + BigInt(500000000)) / BigInt(1000000000));
}

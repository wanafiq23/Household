import "server-only";
import type { Context } from "./server";
import type { GroceryData } from "./grocery";
import { householdMembers } from "./member-server";
export async function grocerySnapshot(ctx: Context): Promise<GroceryData> {
  async function all(table: string) {
    const rows: Record<string, unknown>[] = [];
    for (let offset = 0; offset < 50000; offset += 500) {
      let query = ctx.db
        .from(table)
        .select("*")
        .eq("household_id", ctx.household);
      if (table !== "monthly_budgets") query = query.is("deleted_at", null);
      if (table === "grocery_list_items") query = query.eq("status", "active");
      const { data, error } = await query
        .order("id")
        .range(offset, offset + 499);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 500) return rows;
    }
    throw new Error(
      "Too many records to display. Contact the household owner.",
    );
  }
  // Older databases lack the basket and category columns.
  async function featuresReady() {
    const { error } = await ctx.db
      .from("grocery_list_items")
      .select("in_basket")
      .limit(1);
    if (error && error.code !== "42703") throw error;
    return !error;
  }
  const [house, items, purchases, budgets, people, ready] = await Promise.all([
    ctx.db
      .from("households")
      .select("id,name")
      .eq("id", ctx.household)
      .single(),
    all("grocery_list_items"),
    all("grocery_purchases"),
    all("monthly_budgets"),
    householdMembers(ctx),
    featuresReady(),
  ]);
  if (house.error) throw house.error;
  return {
    household: house.data,
    email: ctx.user.email ?? "",
    role: ctx.role,
    user_id: ctx.user.id,
    username:
      people.members.find((m) => m.user_id === ctx.user.id)?.username ?? null,
    members: people.members,
    profiles_ready: people.ready,
    features_ready: ready,
    items: items.map((i) => ({ ...i, quantity: Number(i.quantity) })),
    purchases: purchases.map((p) => ({
      ...p,
      quantity: Number(p.quantity),
      unit_price_sen: Number(p.unit_price_sen),
      total_sen: Number(p.total_sen),
    })),
    budgets: budgets.map((b) => ({ ...b, amount_sen: Number(b.amount_sen) })),
  } as GroceryData;
}

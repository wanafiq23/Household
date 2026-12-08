// Keep in step with private.normal_unit and private.convert_quantity in
// supabase/migrations/202612080001_basket_categories_members.sql.
const aliases: Record<string, string[]> = {
  kg: ["kg", "kgs", "kilo", "kilos", "kilogram", "kilograms"],
  g: ["g", "gm", "gram", "grams"],
  litre: ["l", "litre", "litres", "liter", "liters"],
  ml: ["ml", "millilitre", "millilitres", "milliliter", "milliliters"],
  piece: ["pc", "pcs", "piece", "pieces"],
};
export function normalUnit(unit: string): string {
  const value = unit.trim().toLowerCase();
  for (const [name, names] of Object.entries(aliases))
    if (names.includes(value)) return name;
  return value.length > 2 && value.endsWith("s") ? value.slice(0, -1) : value;
}
/** Returns null when the units cannot be compared, such as pack and kg. */
export function convertQuantity(
  quantity: number,
  from: string,
  to: string,
): number | null {
  const pair = `${normalUnit(from)}>${normalUnit(to)}`;
  if (normalUnit(from) === normalUnit(to)) return quantity;
  if (pair === "g>kg" || pair === "ml>litre")
    return Math.round(quantity) / 1000;
  if (pair === "kg>g" || pair === "litre>ml")
    return Math.round(quantity * 1000000) / 1000;
  return null;
}

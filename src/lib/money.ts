export function parseMoney(value: string): number {
  const normalized = value.trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(normalized))
    throw new Error("Enter an amount with up to two decimal places.");
  const [whole, fraction = ""] = normalized.split(".");
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (result > 100_000_000)
    throw new Error("Amount must not exceed RM1,000,000.");
  return result;
}
export function money(sen: number): string {
  return new Intl.NumberFormat("en-MY", {
    style: "currency",
    currency: "MYR",
  }).format(sen / 100);
}
export function quantity(value: number): string {
  return new Intl.NumberFormat("en-MY", { maximumFractionDigits: 3 }).format(
    value,
  );
}

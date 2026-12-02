import type { GroceryPurchase } from "@/lib/grocery";
import { dateLabel } from "@/lib/dates";
import { money, quantity } from "@/lib/money";

export function SpendingPrint({
  householdName,
  date,
  purchases,
  from,
  to,
  search,
}: {
  householdName: string;
  date: string;
  purchases: GroceryPurchase[];
  from: string;
  to: string;
  search: string;
}) {
  const total = purchases.reduce(
    (sum, purchase) => sum + purchase.total_sen,
    0,
  );
  return (
    <section className="spending-print" aria-label="Printable spending report">
      <h1>{householdName} — Spending Report</h1>
      <p>Exported: {dateLabel(date)}</p>
      <p>
        Period: {from ? dateLabel(from) : "Beginning of history"} to{" "}
        {to ? dateLabel(to) : "Latest purchase"}
      </p>
      {search && <p>Item search: {search}</p>}
      <p className="spending-print-total">
        Total spending: <strong>{money(total)}</strong> ({purchases.length}{" "}
        {purchases.length === 1 ? "purchase" : "purchases"})
      </p>
      {purchases.length ? (
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Item</th>
              <th>Quantity</th>
              <th>Unit price</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {purchases.map((purchase) => (
              <tr key={purchase.id}>
                <td>{dateLabel(purchase.purchase_date)}</td>
                <td>{purchase.name}</td>
                <td>
                  {quantity(purchase.quantity)} {purchase.unit}
                </td>
                <td>{money(purchase.unit_price_sen)}</td>
                <td>{money(purchase.total_sen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No purchases match these filters.</p>
      )}
    </section>
  );
}

import type { ListItem } from "@/lib/grocery";
import { dateLabel } from "@/lib/dates";
import { quantity } from "@/lib/money";

export function ShoppingListPrint({
  householdName,
  date,
  items,
}: {
  householdName: string;
  date: string;
  items: ListItem[];
}) {
  const pending = items
    .filter((item) => item.status === "active" && !item.in_basket)
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <section className="shopping-print" aria-label="Printable shopping list">
      <h1>{householdName} — Shopping List</h1>
      <p>Date: {dateLabel(date)}</p>
      {pending.length ? (
        <ul>
          {pending.map((item) => (
            <li key={item.id}>
              <span className="print-checkbox" aria-hidden="true" />
              <span>
                {item.name} — {quantity(item.quantity)} {item.unit}
                {item.note && <small className="item-note">{item.note}</small>}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>No items left to buy.</p>
      )}
    </section>
  );
}

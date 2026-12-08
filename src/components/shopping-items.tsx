"use client";
import { useEffect, useRef } from "react";
import { groupByCategory } from "@/lib/categories";
import {
  contributorName,
  type HouseholdMember,
  type ListItem,
} from "@/lib/grocery";
import { quantity } from "@/lib/money";
import { RowMenu } from "./row-menu";
type RowProps = {
  members: HouseholdMember[];
  ready: boolean;
  busy: boolean;
  onTick: (item: ListItem, inBasket: boolean) => void;
  onBuy: (item: ListItem) => void;
  onEdit: (item: ListItem) => void;
  onDelete: (item: ListItem) => void;
};
function ItemList({
  rows,
  members,
  ready,
  busy,
  onTick,
  onBuy,
  onEdit,
  onDelete,
}: RowProps & { rows: ListItem[] }) {
  return (
    <ul className="shopping-items">
      {rows.map((i) => (
        <li key={i.id} className={i.in_basket ? "in-basket" : ""}>
          <label className="shopping-item">
            {ready && (
              <input
                id={`tick-${i.id}`}
                type="checkbox"
                checked={Boolean(i.in_basket)}
                aria-label={`${i.name} in basket`}
                onChange={(e) => onTick(i, e.target.checked)}
              />
            )}
            <span>
              <span className="shopping-line">
                <strong>{i.name}</strong>
                <small>
                  {quantity(i.quantity)} {i.unit}
                </small>
              </span>
              {i.note && <span className="item-note">{i.note}</span>}
            </span>
          </label>
          <button
            className={`button small ${i.in_basket || !ready ? "" : "wide-only"}`}
            disabled={busy}
            aria-label={`${i.in_basket ? "Add price for" : "Record purchase of"} ${i.name}`}
            onClick={() => onBuy(i)}
          >
            {i.in_basket ? "Add price" : "Record purchase"}
          </button>
          <RowMenu
            label={`More options for ${i.name}`}
            note={`Added by ${contributorName(i.created_by, members)}`}
          >
            {!i.in_basket && ready && (
              <button
                className="narrow-only"
                disabled={busy}
                onClick={() => onBuy(i)}
              >
                Record purchase
              </button>
            )}
            <button disabled={busy} onClick={() => onEdit(i)}>
              Edit
            </button>
            <button
              className="danger-text"
              disabled={busy}
              onClick={() => onDelete(i)}
            >
              Delete
            </button>
          </RowMenu>
        </li>
      ))}
    </ul>
  );
}
export function ShoppingItems({
  items,
  members,
  ready,
  busy,
  searching,
  onTick,
  onBuy,
  onEdit,
  onDelete,
}: RowProps & { items: ListItem[]; searching: boolean }) {
  // Ticking moves a row to another section, so keep keyboard focus on it.
  const ticked = useRef<string | null>(null);
  useEffect(() => {
    const id = ticked.current;
    if (!id) return;
    ticked.current = null;
    if (document.activeElement === document.body)
      document.getElementById(`tick-${id}`)?.focus({ preventScroll: true });
  }, [items]);
  function tick(item: ListItem, inBasket: boolean) {
    ticked.current = item.id;
    onTick(item, inBasket);
  }
  const needed = items.filter((i) => !i.in_basket);
  const basket = items.filter((i) => i.in_basket);
  const groups = groupByCategory(needed);
  const showGroups = ready && groups.some((g) => g.id !== "other");
  const list = (rows: ListItem[]) => (
    <ItemList
      rows={rows}
      members={members}
      ready={ready}
      busy={busy}
      onTick={tick}
      onBuy={onBuy}
      onEdit={onEdit}
      onDelete={onDelete}
    />
  );
  if (!items.length)
    return (
      <section className="panel">
        <div className="empty">
          <h3>
            {searching ? "No matching items" : "Your shopping list is clear"}
          </h3>
          <p>
            {searching
              ? "Try another item name."
              : "Add an item to plan your next shop."}
          </p>
        </div>
      </section>
    );
  return (
    <>
      <section className="panel list-panel" aria-label="Items to buy">
        {!needed.length ? (
          <p className="all-found">
            {searching
              ? "No matching items left to find."
              : "Everything is in the basket."}
          </p>
        ) : showGroups ? (
          groups.map((g) => (
            <div key={g.id} className="item-group">
              <h2>{g.label}</h2>
              {list(g.items)}
            </div>
          ))
        ) : (
          list(needed)
        )}
      </section>
      {basket.length > 0 && (
        <section className="panel list-panel" aria-label="In basket">
          <div className="basket-head">
            <h2>In basket ({basket.length})</h2>
            <p>Add prices now or after you pay.</p>
          </div>
          {list(basket)}
        </section>
      )}
    </>
  );
}

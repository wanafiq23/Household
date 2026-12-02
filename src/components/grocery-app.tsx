"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { request } from "@/lib/api-client";
import { supabaseBrowser } from "@/lib/supabase/browser";
import {
  grocerySummary,
  budgetAlertLevel,
  contributorName,
  type GroceryData,
  type ListItem,
  type GroceryPurchase,
} from "@/lib/grocery";
import { money, quantity } from "@/lib/money";
import { today, dateLabel, monthLabel } from "@/lib/dates";
import { ShoppingListPrint } from "./shopping-list-print";
import { SpendingPrint } from "./spending-print";
import {
  ItemForm,
  PurchaseForm,
  BudgetForm,
  SettingsForm,
} from "./grocery-forms";
type Dialog =
  | { kind: "item"; item?: ListItem }
  | { kind: "purchase"; item?: ListItem; purchase?: GroceryPurchase }
  | { kind: "budget"; month: string }
  | { kind: "settings" }
  | null;
const tabs = [
  ["shopping-list", "Shopping List"],
  ["purchases", "Purchases"],
];
export function GroceryApp({
  initial,
  section,
}: {
  initial: GroceryData;
  section: string;
}) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [currentMonth, setCurrentMonth] = useState(today().slice(0, 7));
  const [month, setMonth] = useState(currentMonth);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [sync, setSync] = useState("Connecting");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const requestNumber = useRef(0);
  const profile = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const checkMonth = () => {
      const nextMonth = today().slice(0, 7);
      if (nextMonth === currentMonth) return;
      setCurrentMonth(nextMonth);
      setMonth((selected) =>
        selected === currentMonth ? nextMonth : selected,
      );
    };
    const interval = setInterval(checkMonth, 30000);
    window.addEventListener("focus", checkMonth);
    document.addEventListener("visibilitychange", checkMonth);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", checkMonth);
      document.removeEventListener("visibilitychange", checkMonth);
    };
  }, [currentMonth]);
  const refresh = useCallback(async () => {
    const n = ++requestNumber.current;
    const next = await request("/api/snapshot");
    if (n === requestNumber.current) setData(next);
  }, []);
  useEffect(() => {
    const db = supabaseBrowser();
    let mounted = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reload = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void refresh().catch(() => {
          if (mounted) setSync("Offline");
        });
      }, 120);
    };
    const channel = db.channel(`household:${initial.household.id}`);
    for (const table of [
      "grocery_list_items",
      "grocery_purchases",
      "monthly_budgets",
    ])
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          filter: `household_id=eq.${initial.household.id}`,
        },
        reload,
      );
    channel
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "member_profiles" },
        reload,
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "member_profiles" },
        reload,
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "households",
          filter: `id=eq.${initial.household.id}`,
        },
        reload,
      )
      .subscribe((status: string) => {
        if (!mounted) return;
        if (status === "SUBSCRIBED") {
          setSync("Live");
          reload();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT")
          setSync("Reconnecting");
      });
    const interval = setInterval(reload, 30000);
    window.addEventListener("focus", reload);
    window.addEventListener("online", reload);
    const {
      data: { subscription },
    } = db.auth.onAuthStateChange((event: string) => {
      if (event === "SIGNED_OUT") {
        router.replace("/login");
        router.refresh();
      }
    });
    return () => {
      mounted = false;
      if (timer) clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener("focus", reload);
      window.removeEventListener("online", reload);
      subscription.unsubscribe();
      void db.removeChannel(channel);
    };
  }, [initial.household.id, refresh, router]);
  const summary = grocerySummary(data, month);
  const needsCurrentBudget = !data.budgets.some(
    (budget) => budget.month_start === `${currentMonth}-01`,
  );
  const budgetAlert = budgetAlertLevel(summary.spent, summary.budget);
  const items = data.items
    .filter(
      (i) =>
        i.status === "active" &&
        i.name.toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const purchases = [...data.purchases]
    .filter(
      (p) =>
        (!from || p.purchase_date >= from) &&
        (!to || p.purchase_date <= to) &&
        p.name.toLowerCase().includes(search.toLowerCase()),
    )
    .sort(
      (a, b) =>
        b.purchase_date.localeCompare(a.purchase_date) ||
        a.name.localeCompare(b.name),
    );
  const purchaseTotal = purchases.reduce(
    (sum, purchase) => sum + purchase.total_sen,
    0,
  );
  async function run(action: () => Promise<void>, message: string) {
    setBusy(true);
    setNotice("");
    try {
      await action();
      await refresh();
      setNotice(message);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not save changes.");
    } finally {
      setBusy(false);
    }
  }
  const saved = async () => {
    await refresh();
    setNotice("Saved. Your household is up to date.");
  };
  function openSettings() {
    profile.current?.removeAttribute("open");
    setDialog({ kind: "settings" });
  }
  function history(rows: GroceryPurchase[]) {
    return rows.length ? (
      <div className="table-wrap">
        <table className="records">
          <thead>
            <tr>
              <th>Item</th>
              <th>Quantity</th>
              <th>Unit price</th>
              <th>Total</th>
              <th>Date</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td className="item-name">
                  {p.name}
                  <span className="record-author">
                    Added by {contributorName(p.created_by, data.members ?? [])}
                  </span>
                </td>
                <td>
                  <span className="cell-label">Quantity</span>
                  {quantity(p.quantity)} {p.unit}
                </td>
                <td>
                  <span className="cell-label">Unit price</span>
                  {money(p.unit_price_sen)}
                </td>
                <td className="amount">
                  <span className="cell-label">Total</span>
                  {money(p.total_sen)}
                </td>
                <td>
                  <span className="cell-label">Date</span>
                  {dateLabel(p.purchase_date)}
                </td>
                <td className="row-actions">
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => setDialog({ kind: "purchase", purchase: p })}
                    aria-label={`Edit purchase ${p.name}`}
                  >
                    Edit
                  </button>
                  <button
                    className="text-button danger-text"
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          `Delete the purchase of ${p.name}? Spending will update and any linked shopping quantity will be restored.`,
                        )
                      )
                        void run(async () => {
                          await request(`/api/purchases/${p.id}`, "DELETE", {
                            version: p.version,
                          });
                        }, "Purchase deleted.");
                    }}
                    aria-label={`Delete purchase ${p.name}`}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <div className="empty">
        <h3>No purchases yet</h3>
        <p>Record a purchase to start tracking your spending.</p>
      </div>
    );
  }
  return (
    <div className="app">
      <header className="app-header">
        <div className="header-inner">
          <Link href="/shopping-list" className="brand">
            <span className="brand-symbol" aria-hidden="true">
              H
            </span>
            <span>Household</span>
          </Link>
          <nav aria-label="Main navigation">
            {tabs.map(([href, label]) => (
              <Link
                key={href}
                href={`/${href}`}
                aria-current={section === href ? "page" : undefined}
              >
                {label}
              </Link>
            ))}
          </nav>
          <details className="profile" ref={profile}>
            <summary aria-label="Profile menu">
              <span className="avatar">
                {(data.username || data.email).slice(0, 1).toUpperCase()}
              </span>
            </summary>
            <div className="profile-menu">
              <strong>{data.household.name}</strong>
              <span>{data.username ? `@${data.username}` : data.email}</span>
              <button onClick={openSettings}>Account settings</button>
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await request("/auth/session", "POST", {
                      action: "logout",
                    });
                    router.replace("/login");
                    router.refresh();
                  }, "Signed out.")
                }
              >
                Sign out
              </button>
            </div>
          </details>
        </div>
      </header>
      <main className="main">
        <div className="page-heading">
          <div>
            <p className="eyebrow">{data.household.name}</p>
            <h1>
              {section === "shopping-list"
                ? "Your shopping list"
                : "Your purchases"}
            </h1>
            <p className="subtitle">
              {section === "shopping-list"
                ? "Plan groceries and track your monthly budget."
                : "Record what you bought and keep your budget in sight."}
            </p>
          </div>
          <span
            className={`sync ${sync === "Live" ? "is-live" : ""}`}
            role="status"
          >
            <span aria-hidden="true" />
            {sync}
          </span>
        </div>
        {notice && (
          <div className="notice" role="status">
            <span>{notice}</span>
            <button
              className="icon-button"
              aria-label="Dismiss notification"
              onClick={() => setNotice("")}
            >
              &times;
            </button>
          </div>
        )}
        {needsCurrentBudget && (
          <div
            className="budget-alert budget-warning"
            role="status"
            aria-atomic="true"
          >
            <strong>Set your {monthLabel(currentMonth)} budget</strong>
            <p>
              Each month needs its own grocery budget. Set this month&apos;s
              budget to track your spending and remaining balance.
            </p>
            <button
              className="button"
              onClick={() => {
                setMonth(currentMonth);
                setDialog({ kind: "budget", month: currentMonth });
              }}
            >
              Set this month&apos;s budget
            </button>
          </div>
        )}
        {budgetAlert && (
          <div
            className={`budget-alert ${budgetAlert === "warning" ? "budget-warning" : "budget-danger"}`}
            role={budgetAlert === "warning" ? "status" : "alert"}
            aria-atomic="true"
          >
            <strong>
              {budgetAlert === "exceeded"
                ? "Monthly budget exceeded"
                : budgetAlert === "reached"
                  ? "Monthly budget reached"
                  : "Budget almost used"}
            </strong>
            <p>
              {budgetAlert === "exceeded"
                ? `You're ${money(summary.spent - summary.budget!)} over your ${monthLabel(month)} budget.`
                : budgetAlert === "reached"
                  ? `You've used 100% of your ${monthLabel(month)} budget. No budget remains.`
                  : `You've used ${Math.floor(summary.usage)}% of your ${monthLabel(month)} budget. ${money(summary.remaining!)} remains.`}
            </p>
          </div>
        )}
        {section === "shopping-list" && (
          <>
            <div className="toolbar">
              <label className="month-picker">
                Month
                <input
                  aria-label="Budget month"
                  type="month"
                  value={month}
                  onChange={(e) => {
                    if (e.target.value) setMonth(e.target.value);
                  }}
                />
              </label>
              <button
                className="button"
                onClick={() => setDialog({ kind: "budget", month })}
              >
                {summary.budget === undefined
                  ? "Set monthly budget"
                  : "Edit monthly budget"}
              </button>
            </div>
            <div className="stats">
              <article>
                <p>Monthly budget</p>
                <strong>
                  {summary.budget === undefined
                    ? "Not set"
                    : money(summary.budget)}
                </strong>
              </article>
              <article>
                <p>Total spending</p>
                <strong>{money(summary.spent)}</strong>
              </article>
              <article>
                <p>Remaining budget</p>
                <strong
                  className={
                    summary.remaining !== undefined && summary.remaining < 0
                      ? "danger-text"
                      : ""
                  }
                >
                  {summary.remaining === undefined
                    ? "Not set"
                    : money(summary.remaining)}
                </strong>
              </article>
            </div>
            <section className="panel budget-panel">
              <div className="panel-heading">
                <h2>Budget usage</h2>
                <span>
                  {summary.budget === undefined
                    ? "Set a budget to get started"
                    : `${Math.floor(summary.usage)}% used`}
                </span>
              </div>
              <div
                className="budget-track"
                role="progressbar"
                aria-label="Monthly budget usage"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, Math.floor(summary.usage))}
                aria-valuetext={
                  summary.budget === undefined
                    ? "No budget set"
                    : `${Math.floor(summary.usage)} percent used`
                }
              >
                <div
                  className={
                    budgetAlert === "warning"
                      ? "budget-warning"
                      : budgetAlert
                        ? "budget-danger"
                        : ""
                  }
                  style={{ width: `${Math.min(100, summary.usage)}%` }}
                />
              </div>
            </section>
            <div className="toolbar">
              <label className="search-label">
                <span className="sr-only">Search shopping items</span>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search your list..."
                />
              </label>
              <div className="row-actions">
                <button
                  className="button"
                  onClick={() => window.print()}
                  title="Print all items still needed, or choose Save as PDF"
                >
                  Export PDF
                </button>
                <button
                  className="button primary"
                  onClick={() => setDialog({ kind: "item" })}
                >
                  Add item
                </button>
              </div>
            </div>
            <p className="export-hint">
              Export all items still needed. Choose Save as PDF in the print
              dialog.
            </p>
            <section className="panel">
              {items.length ? (
                <ul className="shopping-items">
                  {items.map((i) => (
                    <li key={i.id}>
                      <div className="shopping-item">
                        <span>
                          <strong>{i.name}</strong>
                          {i.note && (
                            <span className="item-note">{i.note}</span>
                          )}
                          <small>
                            {quantity(i.quantity)} {i.unit}
                          </small>
                          <span className="record-author">
                            Added by{" "}
                            {contributorName(i.created_by, data.members ?? [])}
                          </span>
                        </span>
                      </div>
                      <div className="row-actions">
                        <button
                          className="button small"
                          disabled={busy}
                          onClick={() =>
                            setDialog({ kind: "purchase", item: i })
                          }
                        >
                          Record purchase
                        </button>
                        <button
                          className="text-button"
                          disabled={busy}
                          aria-label={`Edit item ${i.name}`}
                          onClick={() => setDialog({ kind: "item", item: i })}
                        >
                          Edit
                        </button>
                        <button
                          className="text-button danger-text"
                          disabled={busy}
                          aria-label={`Delete item ${i.name}`}
                          onClick={() => {
                            if (
                              confirm(
                                `Remove ${i.name} from the shopping list?`,
                              )
                            )
                              void run(async () => {
                                await request(`/api/items/${i.id}`, "DELETE", {
                                  version: i.version,
                                });
                              }, "Item removed.");
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="empty">
                  <h3>
                    {search
                      ? "No matching items"
                      : "Your shopping list is clear"}
                  </h3>
                  <p>
                    {search
                      ? "Try another item name."
                      : "Add an item, its quantity and unit to plan your next shop."}
                  </p>
                </div>
              )}
            </section>
          </>
        )}
        {section === "purchases" && (
          <>
            <div className="toolbar purchases-toolbar">
              <div className="search-label">
                <label className="sr-only" htmlFor="purchase-search">
                  Search purchases
                </label>
                <input
                  id="purchase-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search purchases..."
                />
              </div>
              <button
                className="button"
                disabled={Boolean(from && to && from > to)}
                onClick={() => window.print()}
                title="Export total spending and matching purchases. Choose Save as PDF in the print dialog."
              >
                Export PDF
              </button>
            </div>
            <div className="date-filter">
              <label>
                From
                <input
                  aria-label="Purchases from date"
                  type="date"
                  value={from}
                  max={to || today()}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label>
                To
                <input
                  aria-label="Purchases to date"
                  type="date"
                  value={to}
                  min={from}
                  max={today()}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
              {(from || to) && (
                <button
                  className="text-button"
                  onClick={() => {
                    setFrom("");
                    setTo("");
                  }}
                >
                  Clear dates
                </button>
              )}
              <section className="filtered-total" aria-label="Purchase summary">
                <span className="purchase-total-label">Total spending</span>
                <strong>
                  <output aria-label="Total spending" aria-live="polite">
                    {money(purchaseTotal)}
                  </output>
                </strong>
                <span>
                  {purchases.length}{" "}
                  {purchases.length === 1 ? "purchase" : "purchases"}
                </span>
              </section>
            </div>
            <p className="export-hint">
              Export total spending and purchases matching your date and search
              filters. Choose Save as PDF in the print dialog.
            </p>
            {from && to && from > to ? (
              <p className="error" role="alert">
                The end date must be on or after the start date.
              </p>
            ) : (
              <section className="panel">{history(purchases)}</section>
            )}
          </>
        )}
        <footer className="app-footer">
          Groceries, together. <span>MYR / Malaysian Ringgit</span>
        </footer>
      </main>
      {section === "shopping-list" && (
        <ShoppingListPrint
          householdName={data.household.name}
          date={today()}
          items={data.items}
        />
      )}
      {section === "purchases" && !(from && to && from > to) && (
        <SpendingPrint
          householdName={data.household.name}
          date={today()}
          purchases={purchases}
          from={from}
          to={to}
          search={search}
        />
      )}
      {dialog?.kind === "item" && (
        <ItemForm
          item={dialog.item}
          onDone={saved}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "purchase" && (
        <PurchaseForm
          purchase={dialog.purchase}
          item={dialog.item}
          onDone={saved}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "budget" && (
        <BudgetForm
          key={dialog.month}
          month={dialog.month}
          amount={grocerySummary(data, dialog.month).budget}
          onDone={saved}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "settings" && (
        <SettingsForm
          email={data.email}
          username={data.username}
          userId={data.user_id}
          onDone={saved}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

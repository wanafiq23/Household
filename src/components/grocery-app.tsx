"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { request, RequestError } from "@/lib/api-client";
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
  type Suggestion,
} from "./grocery-forms";
import { BudgetCard } from "./budget-card";
import { SettingsPage } from "./settings-page";
import { ShoppingItems } from "./shopping-items";
type Dialog =
  | { kind: "item"; item?: ListItem }
  | { kind: "purchase"; item?: ListItem; purchase?: GroceryPurchase }
  | { kind: "budget"; month: string }
  | null;
type Notice = {
  text: string;
  error?: boolean;
  undo?: () => Promise<void>;
} | null;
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
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [sync, setSync] = useState("Connecting");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // Ticks being saved, shown immediately.
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const ready = data.features_ready ?? false;
  const requestNumber = useRef(0);
  const subscribed = useRef(false);
  const profile = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = setTimeout(() => setNotice(null), 10000);
    return () => clearTimeout(timer);
  }, [notice]);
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
    try {
      const next = await request("/api/snapshot");
      if (n === requestNumber.current) setData(next);
      const online = subscribed.current ? "Live" : "Reconnecting";
      setSync((current) => (current === "Offline" ? online : current));
    } catch (error) {
      // Removed from the household, possibly while this page was open.
      if (error instanceof RequestError && error.code === "NO_HOUSEHOLD") {
        router.replace("/household");
        router.refresh();
      }
      throw error;
    }
  }, [router]);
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
        subscribed.current = status === "SUBSCRIBED";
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
  // The budget card already says so when it shows the current month.
  const showBudgetReminder =
    needsCurrentBudget &&
    (section === "purchases" ||
      (section === "shopping-list" && month !== currentMonth));
  const budgetAlert = budgetAlertLevel(summary.spent, summary.budget);
  const items = data.items
    .map((i) => (i.id in ticks ? { ...i, in_basket: ticks[i.id] } : i))
    .filter(
      (i) =>
        i.status === "active" &&
        i.name.toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const suggestions = useMemo(() => {
    const names = new Map<string, Suggestion>();
    for (const p of [...data.purchases].sort((a, b) =>
      b.purchase_date.localeCompare(a.purchase_date),
    )) {
      const key = p.name.toLowerCase();
      if (!names.has(key)) names.set(key, { name: p.name, unit: p.unit });
      if (names.size === 200) break;
    }
    return [...names.values()];
  }, [data.purchases]);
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
  // Once a save succeeds, a failed reload is not a failed save.
  const reload = () => refresh().catch(() => setSync("Offline"));
  async function run(
    action: () => Promise<void>,
    message: string,
    undo?: () => Promise<void>,
  ) {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      setNotice({ text: message, undo });
      await reload();
    } catch (e) {
      setNotice({
        text: e instanceof Error ? e.message : "Could not save changes.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }
  const saved = async () => {
    await reload();
    setNotice({ text: "Saved. Your household is up to date." });
  };
  async function tick(item: ListItem, inBasket: boolean) {
    if (item.id in ticks) return;
    setTicks((current) => ({ ...current, [item.id]: inBasket }));
    try {
      await request(`/api/items/${item.id}`, "PUT", { in_basket: inBasket });
      setData((current) => ({
        ...current,
        items: current.items.map((i) =>
          i.id === item.id ? { ...i, in_basket: inBasket } : i,
        ),
      }));
    } catch (e) {
      setNotice({
        text: e instanceof Error ? e.message : `Could not update ${item.name}.`,
        error: true,
      });
    }
    setTicks((current) => {
      const next = { ...current };
      delete next[item.id];
      return next;
    });
    void reload();
  }
  function remove(
    resource: "items" | "purchases",
    record: ListItem | GroceryPurchase,
  ) {
    // Without the latest migration there is no undo, so ask first.
    if (!ready && !confirm(`Delete ${record.name}?`)) return;
    const url = `/api/${resource}/${record.id}`;
    void run(
      async () => {
        await request(url, "DELETE", { version: record.version });
      },
      `${record.name} deleted.`,
      ready
        ? async () => {
            await request(url, "PUT", { restore: true });
          }
        : undefined,
    );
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
                    onClick={() => remove("purchases", p)}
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
        <h3>
          {data.purchases.length ? "No matching purchases" : "No purchases yet"}
        </h3>
        <p>
          {data.purchases.length
            ? "Try another name or date range."
            : "Add a purchase to start tracking your spending."}
        </p>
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
              <Link href="/settings">Settings</Link>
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
      <main
        className={`main ${section === "settings" ? "" : "has-action-bar"}`}
      >
        <div className="page-heading">
          <div>
            <p className="eyebrow">{data.household.name}</p>
            <h1>
              {section === "shopping-list"
                ? "Your shopping list"
                : section === "settings"
                  ? "Settings"
                  : "Your purchases"}
            </h1>
            <p className="subtitle">
              {section === "shopping-list"
                ? "Plan groceries and track your monthly budget."
                : section === "settings"
                  ? "Manage your household and account."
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
        {showBudgetReminder && (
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
        {budgetAlert && section === "purchases" && (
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
            <BudgetCard
              month={month}
              summary={summary}
              onMonth={setMonth}
              onEdit={() => setDialog({ kind: "budget", month })}
            />
            <div className="toolbar list-toolbar">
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
                  title="Print the items still needed, or choose Save as PDF in the print dialog"
                >
                  Export PDF
                </button>
                <button
                  className="button primary wide-only"
                  onClick={() => setDialog({ kind: "item" })}
                >
                  Add item
                </button>
              </div>
            </div>
            <ShoppingItems
              items={items}
              members={data.members ?? []}
              ready={ready}
              busy={busy}
              searching={Boolean(search)}
              onTick={(item, inBasket) => void tick(item, inBasket)}
              onBuy={(item) => setDialog({ kind: "purchase", item })}
              onEdit={(item) => setDialog({ kind: "item", item })}
              onDelete={(item) => remove("items", item)}
            />
          </>
        )}
        {section === "settings" && (
          <SettingsPage
            email={data.email}
            username={data.username}
            userId={data.user_id}
            ready={ready}
            onDone={reload}
            onLeft={() => {
              router.replace("/household");
              router.refresh();
            }}
          />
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
              <div className="row-actions">
                <button
                  className="button"
                  disabled={Boolean(from && to && from > to)}
                  onClick={() => window.print()}
                  title="Export total spending and matching purchases. Choose Save as PDF in the print dialog."
                >
                  Export PDF
                </button>
                <button
                  className="button primary wide-only"
                  onClick={() => setDialog({ kind: "purchase" })}
                >
                  Add purchase
                </button>
              </div>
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
      {section !== "settings" && (
        <div className="action-bar">
          <button
            className="button primary full"
            onClick={() =>
              setDialog({
                kind: section === "shopping-list" ? "item" : "purchase",
              })
            }
          >
            {section === "shopping-list" ? "Add item" : "Add purchase"}
          </button>
        </div>
      )}
      <div
        className={`toast-area ${section === "settings" ? "" : "above-bar"}`}
        role="status"
      >
        {notice && (
          <div className={`toast ${notice.error ? "is-error" : ""}`}>
            <span>{notice.text}</span>
            {notice.undo && (
              <button
                className="toast-undo"
                disabled={busy}
                onClick={() => void run(notice.undo!, "Restored.")}
              >
                Undo
              </button>
            )}
            <button
              className="icon-button"
              aria-label="Dismiss notification"
              onClick={() => setNotice(null)}
            >
              &times;
            </button>
          </div>
        )}
      </div>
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
          suggestions={suggestions}
          ready={ready}
          onDone={saved}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "purchase" && (
        <PurchaseForm
          purchase={dialog.purchase}
          item={dialog.item}
          suggestions={suggestions}
          ready={ready}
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
    </div>
  );
}

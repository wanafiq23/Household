"use client";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { request } from "@/lib/api-client";
import { categories, guessCategory } from "@/lib/categories";
import { money, parseMoney, quantity as formatQuantity } from "@/lib/money";
import { convertQuantity } from "@/lib/units";
import { today } from "@/lib/dates";
import {
  groceryTotal,
  unitPriceFromTotal,
  type ListItem,
  type GroceryPurchase,
} from "@/lib/grocery";

function Modal({
  title,
  onClose,
  children,
  busy = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const overflow = document.body.style.overflow;
    dialog?.showModal();
    // showModal focuses the close button; React does not render autofocus.
    dialog?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = overflow;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
      aria-label={title}
    >
      <header className="modal-head">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close dialog"
          disabled={busy}
          onClick={onClose}
        >
          &times;
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Failure({ error }: { error: string }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}
function UnitInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label>
      Unit
      <input
        name="unit"
        list="grocery-units"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        maxLength={20}
        placeholder="e.g. kg, pack, piece"
      />
      <datalist id="grocery-units">
        {["piece", "pack", "kg", "g", "litre", "ml", "bottle", "bunch"].map(
          (u) => (
            <option key={u} value={u} />
          ),
        )}
      </datalist>
    </label>
  );
}
export type Suggestion = { name: string; unit: string };
function NameOptions({ id, names }: { id: string; names: Suggestion[] }) {
  return (
    <datalist id={id}>
      {names.map((s) => (
        <option key={s.name} value={s.name} />
      ))}
    </datalist>
  );
}
export function ItemForm({
  item,
  suggestions,
  ready,
  onDone,
  onClose,
}: {
  item?: ListItem;
  suggestions: Suggestion[];
  ready: boolean;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [quantity, setQuantity] = useState(String(item?.quantity || 1));
  // Null follows the item name until the person chooses a value.
  const [chosenUnit, setUnit] = useState<string | null>(item?.unit ?? null);
  const [chosenCategory, setCategory] = useState<string | null>(
    item?.category ?? null,
  );
  const [note, setNote] = useState(item?.note ?? "");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  const nameInput = useRef<HTMLInputElement>(null);
  const unit =
    chosenUnit ??
    suggestions.find((s) => s.name.toLowerCase() === name.trim().toLowerCase())
      ?.unit ??
    "piece";
  const category = chosenCategory ?? guessCategory(name);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await request(
        `/api/items${item ? "/" + item.id : ""}`,
        item ? "PATCH" : "POST",
        {
          name,
          quantity: Number(quantity),
          unit,
          status: "active",
          note,
          ...(ready ? { category } : {}),
          request_id: requestId,
          version: item?.version,
        },
      );
      if (item) {
        await onDone();
        onClose();
        return;
      }
      // Stay open so the next item can be typed straight away.
      setAdded((names) => [...names, name.trim()]);
      setRequestId(crypto.randomUUID());
      setName("");
      setQuantity("1");
      setUnit(null);
      setCategory(null);
      setNote("");
      nameInput.current?.focus();
      void onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save item.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={item ? "Edit shopping item" : "Add shopping items"}
      onClose={onClose}
      busy={busy}
    >
      <form className="form" onSubmit={submit}>
        {!item && (
          <p className={added.length ? "success" : "hint"} role="status">
            {added.length
              ? `Added ${added.at(-1)}. ${added.length} ${added.length === 1 ? "item" : "items"} so far.`
              : "Type a name and press Enter, then add the next one."}
          </p>
        )}
        <label>
          Item name
          <input
            data-autofocus=""
            ref={nameInput}
            value={name}
            readOnly={busy}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Rice"
            list="item-names"
            autoComplete="off"
            required
            maxLength={120}
          />
        </label>
        <NameOptions id="item-names" names={suggestions} />
        <div className="form-grid">
          <label>
            Quantity
            <input
              type="number"
              inputMode="decimal"
              min="0.001"
              max="999999"
              step="0.001"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
            />
          </label>
          <UnitInput value={unit} onChange={setUnit} />
        </div>
        {ready && (
          <label>
            Category
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {categories.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Note (optional)
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Unsweetened, preferred brand, or a substitute"
            maxLength={500}
            rows={2}
          />
        </label>
        <Failure error={error} />
        <div className="form-actions">
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={onClose}
          >
            {item ? "Cancel" : "Done"}
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? "Saving..." : item ? "Save item" : "Add item"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function PurchaseForm({
  purchase,
  item,
  suggestions,
  ready,
  onDone,
  onClose,
}: {
  purchase?: GroceryPurchase;
  item?: ListItem;
  suggestions: Suggestion[];
  ready: boolean;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(purchase?.name ?? item?.name ?? "");
  const [quantity, setQuantity] = useState(
    String(purchase?.quantity ?? item?.quantity ?? 1),
  );
  const [unit, setUnit] = useState(purchase?.unit ?? item?.unit ?? "piece");
  // Prices saved from a total can have fractions of a sen, so edit the total.
  const [mode, setMode] = useState<"unit" | "total">(
    purchase && !Number.isInteger(purchase.unit_price_sen) ? "total" : "unit",
  );
  const original = (kind: "unit" | "total") =>
    purchase
      ? (
          (kind === "unit" ? purchase.unit_price_sen : purchase.total_sen) / 100
        ).toFixed(2)
      : "";
  const [price, setPrice] = useState(original(mode));
  const [date, setDate] = useState(purchase?.purchase_date ?? today());
  const [requestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const amount = Number(quantity);
  function unitPrice() {
    if (
      purchase &&
      price === original(mode) &&
      (mode === "unit" || amount === purchase.quantity)
    )
      return purchase.unit_price_sen;
    const sen = parseMoney(price);
    return mode === "unit" ? sen : unitPriceFromTotal(sen, amount);
  }
  let priceSen: number | undefined;
  try {
    if (amount > 0) priceSen = unitPrice();
  } catch {}
  const bought = item ? convertQuantity(amount, unit, item.unit) : null;
  const left =
    item && bought !== null
      ? Math.max(0, Math.round((item.quantity - bought) * 1000) / 1000)
      : 0;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await request(
        `/api/purchases${purchase ? "/" + purchase.id : ""}`,
        purchase ? "PATCH" : "POST",
        {
          name,
          quantity: amount,
          unit,
          unit_price_sen: unitPrice(),
          purchase_date: date,
          shopping_item_id: purchase?.shopping_item_id ?? item?.id ?? null,
          version: purchase?.version,
          request_id: requestId,
        },
      );
      await onDone();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save purchase.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={
        purchase ? "Edit purchase" : item ? "Record purchase" : "Add purchase"
      }
      onClose={onClose}
      busy={busy}
    >
      <form className="form" onSubmit={submit}>
        <label>
          Item name
          <input
            data-autofocus={item ? undefined : ""}
            value={name}
            onChange={(e) => setName(e.target.value)}
            list="purchase-names"
            autoComplete="off"
            required
            maxLength={120}
          />
        </label>
        <NameOptions id="purchase-names" names={suggestions} />
        <div className="form-grid">
          <label>
            Quantity
            <input
              type="number"
              inputMode="decimal"
              min="0.001"
              max="999999"
              step="0.001"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
            />
          </label>
          <UnitInput value={unit} onChange={setUnit} />
        </div>
        {item && ready && amount > 0 && unit.trim() && (
          <p className="hint" role="status">
            {bought === null
              ? `"${unit.trim()}" can't be compared with "${item.unit}", so saving marks the whole item as bought.`
              : left > 0
                ? `${formatQuantity(left)} ${item.unit} will stay on your list.`
                : "This completes the item on your list."}
          </p>
        )}
        <fieldset className="price-mode">
          <legend>Enter the price as</legend>
          {(
            [
              ["unit", "Price per unit"],
              ["total", "Total paid"],
            ] as const
          ).map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="price-mode"
                checked={mode === value}
                onChange={() => {
                  setMode(value);
                  setPrice(original(value));
                }}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <div className="form-grid">
          <label>
            {mode === "unit" ? "Unit price (RM)" : "Total paid (RM)"}
            <input
              data-autofocus={item ? "" : undefined}
              type="text"
              inputMode="decimal"
              pattern="[0-9]+(\.[0-9]{1,2})?"
              placeholder="0.00"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              required
            />
          </label>
          <label>
            Purchase date
            <input
              type="date"
              value={date}
              max={today()}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </label>
        </div>
        <div className="form-total">
          <span>Total price</span>
          <output aria-label="Total price" aria-live="polite">
            {priceSen === undefined ? (
              <span className="hint">Enter a price</span>
            ) : (
              money(groceryTotal(amount, priceSen))
            )}
          </output>
        </div>
        <Failure error={error} />
        <div className="form-actions">
          <button
            type="button"
            className="button"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? "Saving..." : "Save purchase"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function BudgetForm({
  month,
  amount,
  onDone,
  onClose,
}: {
  month: string;
  amount?: number;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(
    amount === undefined ? "" : (amount / 100).toFixed(2),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request(`/api/budget/${month}`, "PUT", {
        amount_sen: parseMoney(value),
      });
      await onDone();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not set budget.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Monthly budget" onClose={onClose} busy={busy}>
      <form className="form" onSubmit={submit}>
        <p className="hint">
          Set the grocery budget for {month}. Everyone in your household shares
          this budget.
        </p>
        <label>
          Budget (RM)
          <input
            data-autofocus=""
            value={value}
            inputMode="decimal"
            onChange={(e) => setValue(e.target.value)}
            placeholder="e.g. 1000.00"
            required
          />
        </label>
        <Failure error={error} />
        <div className="form-actions">
          <button
            type="button"
            className="button"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? "Saving..." : "Save budget"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

"use client";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { request } from "@/lib/api-client";
import { money, parseMoney } from "@/lib/money";
import { today } from "@/lib/dates";
import {
  groceryTotal,
  type ListItem,
  type GroceryPurchase,
  type HouseholdMember,
} from "@/lib/grocery";

export function Modal({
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
function Failure({ error }: { error: string }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}
export function UnitInput({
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
export function ItemForm({
  item,
  onDone,
  onClose,
}: {
  item?: ListItem;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [quantity, setQuantity] = useState(String(item?.quantity || 1));
  const [unit, setUnit] = useState(item?.unit ?? "piece");
  const [note, setNote] = useState(item?.note ?? "");
  const [requestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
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
          request_id: requestId,
          version: item?.version,
        },
      );
      await onDone();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save item.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={item ? "Edit shopping item" : "Add shopping item"}
      onClose={onClose}
      busy={busy}
    >
      <form className="form" onSubmit={submit}>
        <label>
          Item name
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Rice"
            required
            maxLength={120}
          />
        </label>
        <div className="form-grid">
          <label>
            Quantity
            <input
              type="number"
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
        <label>
          Note (optional)
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Unsweetened, preferred brand, or a substitute"
            maxLength={500}
            rows={3}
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
            Cancel
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? "Saving..." : "Save item"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function PurchaseForm({
  purchase,
  item,
  onDone,
  onClose,
}: {
  purchase?: GroceryPurchase;
  item?: ListItem;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(purchase?.name ?? item?.name ?? "");
  const [quantity, setQuantity] = useState(
    String(purchase?.quantity ?? item?.quantity ?? 1),
  );
  const [unit, setUnit] = useState(purchase?.unit ?? item?.unit ?? "piece");
  const originalPrice = purchase
    ? (purchase.unit_price_sen / 100).toFixed(2)
    : "";
  const [price, setPrice] = useState(originalPrice);
  const [date, setDate] = useState(purchase?.purchase_date ?? today());
  const [requestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  let priceSen = 0;
  let validPrice = false;
  try {
    priceSen =
      purchase && price === originalPrice
        ? purchase.unit_price_sen
        : parseMoney(price);
    validPrice = true;
  } catch {}
  const total =
    validPrice && Number(quantity) > 0
      ? groceryTotal(Number(quantity), priceSen)
      : undefined;
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const unit_price_sen =
        purchase && price === originalPrice
          ? purchase.unit_price_sen
          : parseMoney(price);
      await request(
        `/api/purchases${purchase ? "/" + purchase.id : ""}`,
        purchase ? "PATCH" : "POST",
        {
          name,
          quantity: Number(quantity),
          unit,
          unit_price_sen,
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
      title={purchase ? "Edit purchase" : "Record purchase"}
      onClose={onClose}
      busy={busy}
    >
      <form className="form" onSubmit={submit}>
        {item && (
          <p className="hint">
            From your shopping list. Saving this purchase updates the remaining
            quantity.
          </p>
        )}
        <label>
          Item name
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={120}
          />
        </label>
        <div className="form-grid">
          <label>
            Quantity
            <input
              type="number"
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
        <div className="form-grid">
          <label>
            Unit price (RM)
            <input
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
            {total === undefined ? "Enter a price" : money(total)}
          </output>
        </div>
        {purchase && (
          <p className="hint">
            Existing recorded prices are preserved unless you change the price.
          </p>
        )}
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
            autoFocus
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
export function SettingsForm({
  email,
  username: initialUsername,
  userId,
  onDone,
  onClose,
}: {
  email: string;
  username?: string | null;
  userId?: string;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  type Settings = {
    household: { name: string };
    role: string;
    invite: { code: string; expires_at: string } | null;
    members: number;
    member_names?: HouseholdMember[];
    profiles_ready?: boolean;
  };
  const [settings, setSettings] = useState<Settings | null>(null);
  const [name, setName] = useState("");
  const [username, setUsername] = useState(initialUsername ?? "");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const data: Settings = await request("/api/household");
    setSettings(data);
    setName(data.household.name);
  };
  useEffect(() => {
    let active = true;
    request("/api/household")
      .then((data: Settings) => {
        if (active) {
          setSettings(data);
          setName(data.household.name);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save settings.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Account settings" onClose={onClose} busy={busy}>
      <div className="form settings-form">
        <Failure error={error} />
        {message && (
          <p className="success" role="status">
            {message}
          </p>
        )}
        {!settings && !error && <p>Loading settings...</p>}
        {settings && (
          <>
            <section>
              <h3>Household</h3>
              <p className="hint">
                {settings.members}{" "}
                {settings.members === 1 ? "member" : "members"} share this
                space.
              </p>
              <ul className="member-list" aria-label="Household members">
                {(settings.member_names ?? []).map((member) => (
                  <li key={member.user_id}>
                    <span>
                      {member.username
                        ? `@${member.username}`
                        : "Username not set"}
                      {member.user_id === userId ? " (you)" : ""}
                    </span>
                    <small>
                      {member.role === "owner" ? "Owner" : "Member"}
                    </small>
                  </li>
                ))}
              </ul>
              {settings.role === "owner" ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      await request("/api/household", "PATCH", { name });
                      await onDone();
                      setMessage("Household name updated.");
                    });
                  }}
                >
                  <label>
                    Household name
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={120}
                      required
                    />
                  </label>
                  <button className="button" disabled={busy}>
                    Save name
                  </button>
                </form>
              ) : (
                <p>{name}</p>
              )}
            </section>
            {settings.role === "owner" && (
              <section>
                <h3>Invite family</h3>
                <p className="hint">
                  Share this code privately. It expires after seven days.
                </p>
                {settings.invite && (
                  <>
                    <code className="invite-code">{settings.invite.code}</code>
                    <p className="hint">
                      Expires{" "}
                      {new Date(settings.invite.expires_at).toLocaleDateString(
                        "en-MY",
                        { timeZone: "Asia/Kuala_Lumpur" },
                      )}
                    </p>
                    <button
                      className="button"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await navigator.clipboard.writeText(
                            settings.invite!.code,
                          );
                          setMessage("Invitation code copied.");
                        })
                      }
                    >
                      Copy code
                    </button>
                  </>
                )}
                <button
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await request("/api/household", "PATCH", {
                        rotate_invite: true,
                      });
                      await load();
                      setMessage(
                        "New invitation code generated. Previous codes no longer work.",
                      );
                    })
                  }
                >
                  {settings.invite
                    ? "Replace invitation code"
                    : "Generate invitation code"}
                </button>
              </section>
            )}
          </>
        )}
        <section>
          <h3>Account</h3>
          <p className="account-email">{email}</p>
          {settings?.profiles_ready && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  const profile: { username: string } = await request(
                    "/api/profile",
                    "PATCH",
                    { username },
                  );
                  setUsername(profile.username);
                  setSettings((current) =>
                    current
                      ? {
                          ...current,
                          member_names: current.member_names?.map((member) =>
                            member.user_id === userId
                              ? { ...member, username: profile.username }
                              : member,
                          ),
                        }
                      : current,
                  );
                  await onDone();
                  setMessage(
                    "Username saved. Your family can now identify your items and purchases.",
                  );
                });
              }}
            >
              <label>
                Username
                <input
                  name="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="nickname"
                  minLength={3}
                  maxLength={24}
                  pattern="[A-Za-z0-9_]{3,24}"
                  placeholder="e.g. wan_afiq"
                  required
                />
              </label>
              <p className="hint">
                The name your family sees. Use 3-24 letters, numbers or
                underscores.
              </p>
              <button className="button" disabled={busy}>
                Save username
              </button>
            </form>
          )}
          {settings && !settings.profiles_ready && (
            <p className="hint">
              Usernames need a database update. Ask the website owner to finish
              setup.
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const fd = new FormData(form);
              void run(async () => {
                if (fd.get("password") !== fd.get("confirm"))
                  throw new Error("Passwords do not match.");
                await request("/auth/session", "POST", {
                  action: "password",
                  password: fd.get("password"),
                });
                form.reset();
                setMessage("Password updated.");
              });
            }}
          >
            <label>
              New password
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={6}
                maxLength={128}
                required
              />
            </label>
            <label>
              Confirm password
              <input
                name="confirm"
                type="password"
                autoComplete="new-password"
                minLength={6}
                maxLength={128}
                required
              />
            </label>
            <p className="hint">Use at least 6 characters.</p>
            <button className="button" disabled={busy}>
              Change password
            </button>
          </form>
        </section>
      </div>
    </Modal>
  );
}

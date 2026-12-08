"use client";
import { useState } from "react";
import { budgetAlertLevel, type grocerySummary } from "@/lib/grocery";
import { monthLabel } from "@/lib/dates";
import { money } from "@/lib/money";
export function BudgetCard({
  month,
  summary,
  onMonth,
  onEdit,
}: {
  month: string;
  summary: ReturnType<typeof grocerySummary>;
  onMonth: (month: string) => void;
  onEdit: () => void;
}) {
  // Details are always visible on wide screens; this only affects phones.
  const [open, setOpen] = useState(false);
  const { budget, spent, remaining } = summary;
  const alert = budgetAlertLevel(spent, budget);
  const used = Math.floor(summary.usage);
  const tone = alert === "warning" ? "warning" : alert ? "danger" : "";
  return (
    <section className={`panel budget-card ${tone}`} aria-label="Budget">
      <div className="budget-head">
        <div role="status" aria-atomic="true">
          <p className="budget-month">{monthLabel(month)}</p>
          <p className="budget-left">
            {remaining === undefined ? (
              <strong>No budget set</strong>
            ) : (
              <>
                <strong>{money(Math.abs(remaining))}</strong>{" "}
                {remaining < 0 ? "over budget" : "left"} · {used}% used
              </>
            )}
          </p>
          {alert && (
            <p className="budget-state">
              {alert === "exceeded"
                ? "Monthly budget exceeded"
                : alert === "reached"
                  ? "Monthly budget reached"
                  : "Budget almost used"}
            </p>
          )}
        </div>
        {budget === undefined && (
          <button className="button small" onClick={onEdit}>
            Set budget
          </button>
        )}
        <button
          className="text-button narrow-only"
          aria-expanded={open}
          aria-controls="budget-details"
          aria-label={open ? "Hide budget details" : "Show budget details"}
          onClick={() => setOpen(!open)}
        >
          {open ? "Hide" : "Details"}
        </button>
      </div>
      <div
        className="budget-track"
        role="progressbar"
        aria-label="Monthly budget usage"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, used)}
        aria-valuetext={
          budget === undefined ? "No budget set" : `${used} percent used`
        }
      >
        <div
          className={tone && `budget-${tone}`}
          style={{
            width:
              budget === undefined ? 0 : `${Math.min(100, summary.usage)}%`,
          }}
        />
      </div>
      <div
        id="budget-details"
        className={`budget-details ${open ? "is-open" : ""}`}
      >
        <dl>
          <div>
            <dt>Monthly budget</dt>
            <dd>{budget === undefined ? "Not set" : money(budget)}</dd>
          </div>
          <div>
            <dt>Total spending</dt>
            <dd>{money(spent)}</dd>
          </div>
        </dl>
        <label className="month-picker">
          Month
          <input
            aria-label="Budget month"
            type="month"
            value={month}
            onChange={(e) => {
              if (e.target.value) onMonth(e.target.value);
            }}
          />
        </label>
        {budget !== undefined && (
          <button className="button" onClick={onEdit}>
            Edit budget
          </button>
        )}
      </div>
    </section>
  );
}

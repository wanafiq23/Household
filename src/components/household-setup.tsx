"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { request } from "@/lib/api-client";
export function HouseholdSetup({ email }: { email: string }) {
  const router = useRouter();
  const [mode, setMode] = useState("create");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const fd = new FormData(e.currentTarget);
    try {
      await request(
        "/api/household",
        "POST",
        mode === "create"
          ? { action: "create", name: fd.get("name") }
          : { action: "join", code: String(fd.get("code")).trim() },
      );
      router.replace("/shopping-list");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not set up household.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <div className="brand">
        <span className="brand-symbol" aria-hidden="true">
          H
        </span>
        <span>Household</span>
      </div>
      <section className="auth-card">
        <p className="eyebrow">WELCOME IN</p>
        <h1>A space for your household.</h1>
        <p className="subtitle">
          Create a shared grocery space or join one with an invitation code.
        </p>
        <div className="tabs onboarding-tabs">
          <button
            aria-pressed={mode === "create"}
            onClick={() => {
              setMode("create");
              setError("");
            }}
          >
            Create household
          </button>
          <button
            aria-pressed={mode === "join"}
            onClick={() => {
              setMode("join");
              setError("");
            }}
          >
            Join household
          </button>
        </div>
        <form className="form" key={mode} onSubmit={submit}>
          {mode === "create" ? (
            <label>
              Household name
              <input
                name="name"
                placeholder="e.g. Our home"
                defaultValue="My household"
                required
                maxLength={120}
              />
            </label>
          ) : (
            <label>
              Invitation code
              <input
                name="code"
                placeholder="Paste the code from your household owner"
                autoComplete="off"
                required
                minLength={32}
                maxLength={32}
              />
            </label>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="button primary full" disabled={busy}>
            {busy
              ? "Please wait..."
              : mode === "create"
                ? "Create household"
                : "Join household"}
          </button>
        </form>
        <div className="setup-account">
          <p className="hint">Signed in as {email}</p>
          <button
            className="text-button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await request("/auth/session", "POST", { action: "logout" });
                router.replace("/login");
                router.refresh();
              } catch (e) {
                setError(
                  e instanceof Error ? e.message : "Could not sign out.",
                );
                setBusy(false);
              }
            }}
          >
            Sign out
          </button>
        </div>
      </section>
    </main>
  );
}

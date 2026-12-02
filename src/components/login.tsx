"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
type Mode = "login" | "register" | "password";
export function Login({
  configured,
  mode = "login",
  confirmationError = false,
}: {
  configured: boolean;
  mode?: Mode;
  confirmationError?: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState(
    confirmationError
      ? "That sign-in link is invalid or expired. Sign in with your password or contact the website owner."
      : "",
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [accountCreated, setAccountCreated] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    try {
      if (
        !accountCreated &&
        (mode === "register" || mode === "password") &&
        fd.get("password") !== fd.get("confirm")
      )
        throw new Error("Passwords do not match.");
      const response = await fetch("/auth/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: accountCreated ? "username" : mode,
          username: fd.get("username"),
          email: fd.get("email"),
          password: fd.get("password"),
        }),
      });
      const data = await response.json();
      if (data.account_created) setAccountCreated(true);
      if (!response.ok) throw new Error(data.error ?? "Could not continue.");
      if (data.message) setMessage(data.message);
      else {
        router.replace("/shopping-list");
        router.refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not continue.");
    } finally {
      setBusy(false);
    }
  }
  const title =
    mode === "login"
      ? "Welcome home."
      : mode === "register"
        ? "Make room for better planning."
        : "Choose a new password";
  return (
    <main className="auth-page">
      <Link href="/" className="brand">
        <span className="brand-symbol" aria-hidden="true">
          H
        </span>
        <span>Household</span>
      </Link>
      <section className="auth-card">
        <p className="eyebrow">GROCERIES, TOGETHER</p>
        <h1>{title}</h1>
        <p className="subtitle">
          {mode === "login"
            ? "Sign in to your household grocery space."
            : mode === "register"
              ? "Create an account, then start a household or join your family."
              : "Use a password with at least 6 characters."}
        </p>
        {!configured && (
          <p className="notice">
            Household setup is incomplete. Ask the website owner to connect
            Supabase before signing in.
          </p>
        )}
        <form className="form" onSubmit={submit}>
          {mode === "register" && (
            <>
              {accountCreated && (
                <p className="hint">
                  Your account is created. Choose a username to continue.
                </p>
              )}
              <label>
                Username
                <input
                  name="username"
                  autoComplete="nickname"
                  autoCapitalize="none"
                  spellCheck={false}
                  pattern="[a-zA-Z0-9_]{3,24}"
                  minLength={3}
                  maxLength={24}
                  required
                  aria-describedby="username-hint"
                />
              </label>
              <p className="hint" id="username-hint">
                Use 3–24 letters, numbers or underscores. Saved in lowercase.
              </p>
            </>
          )}
          {mode !== "password" && !accountCreated && (
            <label>
              Email address
              <input
                autoFocus
                type="email"
                name="email"
                autoComplete="username"
                placeholder="you@example.com"
                required
                maxLength={254}
              />
            </label>
          )}
          {!accountCreated && (
            <label>
              {mode === "password" ? "New password" : "Password"}
              <input
                autoFocus={mode === "password"}
                type="password"
                name="password"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                minLength={mode === "login" ? 1 : 6}
                maxLength={128}
                required
              />
            </label>
          )}
          {!accountCreated && (mode === "register" || mode === "password") && (
            <>
              <label>
                Confirm password
                <input
                  type="password"
                  name="confirm"
                  autoComplete="new-password"
                  minLength={6}
                  maxLength={128}
                  required
                />
              </label>
              <p className="hint">Use at least 6 characters.</p>
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="success" role="status">
              {message}
            </p>
          )}
          <button
            className="button primary full"
            disabled={busy || !configured}
          >
            {busy
              ? "Please wait..."
              : accountCreated
                ? "Save username"
                : mode === "login"
                  ? "Sign in"
                  : mode === "register"
                    ? "Create account"
                    : "Save password"}
          </button>
        </form>
        <div className="auth-links">
          {mode === "login" ? (
            <>
              <Link href="/register">Create an account</Link>
              <Link href="/forgot-password">Password help</Link>
            </>
          ) : (
            <Link href="/login">Back to sign in</Link>
          )}
        </div>
      </section>
      <p className="auth-footnote">
        A shared list. A clear budget. One less thing to worry about.
      </p>
    </main>
  );
}

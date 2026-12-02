import Link from "next/link";
export default function Page() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <h1>Password help</h1>
        <p className="subtitle">
          Email password resets are unavailable. If you cannot sign in, contact
          the website owner for help recovering your account.
        </p>
        <p>
          If you are already signed in, open the profile menu, select Account
          settings and use Change password.
        </p>
        <div className="auth-links">
          <Link href="/login">Back to sign in</Link>
        </div>
      </section>
    </main>
  );
}

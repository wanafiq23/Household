"use client";
import Link from "next/link";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="center-page">
      <h1>We could not load your household.</h1>
      <p>
        Check your connection and try again. If this is a new installation, the
        website owner needs to finish the database setup.
      </p>
      <button className="button primary" onClick={reset}>
        Try again
      </button>
      <Link className="text-button" href="/login">
        Go to sign in
      </Link>
    </main>
  );
}

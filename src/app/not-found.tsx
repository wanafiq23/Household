import Link from "next/link";
export default function NotFound() {
  return (
    <main className="center-page">
      <h1>This page isn’t here.</h1>
      <Link className="button primary" href="/shopping-list">
        Back to shopping list
      </Link>
    </main>
  );
}

import Link from "next/link";
export default function NotFound() {
  return (
    <main className="empty-state large-empty">
      <h1>This bite wandered off.</h1>
      <p>Let’s find you something delicious.</p>
      <Link className="orange" href="/restaurants">
        Explore restaurants →
      </Link>
    </main>
  );
}

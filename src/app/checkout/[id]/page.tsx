import Link from "next/link";
import { getBaseUrl } from "@/lib/apiBaseUrl";
import { CheckoutClient } from "./CheckoutClient";

export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const baseUrl = await getBaseUrl();
  const res = await fetch(`${baseUrl}/api/session/${id}`, { cache: "no-store" });

  if (res.status === 404) {
    return (
      <main className="container">
        <div className="card">
          <h1>Session not found</h1>
          <p>This checkout link is invalid or the session was cleared.</p>
          <Link href="/" className="btn btn-primary">
            Start a new checkout
          </Link>
        </div>
      </main>
    );
  }

  if (!res.ok) {
    throw new Error(`Failed to load session ${id}`);
  }

  const { session, valid, listing } = await res.json();
  const renderedAt = new Date().toISOString();

  return (
    <main className="container">
      <p className="ssr-badge mono">Server-rendered snapshot — {renderedAt}</p>
      <CheckoutClient
        sessionId={id}
        initialSession={session}
        initialValid={valid}
        listing={listing}
      />
    </main>
  );
}

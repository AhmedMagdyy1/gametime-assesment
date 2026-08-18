import Link from "next/link";
import { getBaseUrl } from "@/lib/apiBaseUrl";
import { MobileCheckoutClient } from "./MobileCheckoutClient";

export default async function MobileCheckoutPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const baseUrl = await getBaseUrl();
  const res = await fetch(`${baseUrl}/api/session/${id}`, { cache: "no-store" });

  if (res.status === 404) {
    return (
      <main className="mobile-shell">
        <div className="mobile-screen">
          <h1 className="mobile-title">Session not found</h1>
          <p>This link is invalid or the session was cleared.</p>
          <Link href="/" className="btn btn-primary">
            Browse events
          </Link>
        </div>
      </main>
    );
  }

  if (!res.ok) {
    throw new Error(`Failed to load session ${id}`);
  }

  const { session, valid, listing } = await res.json();

  return (
    <main className="mobile-shell">
      <MobileCheckoutClient
        sessionId={id}
        initialSession={session}
        initialValid={valid}
        listing={listing}
      />
    </main>
  );
}

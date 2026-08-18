import { getBaseUrl } from "@/lib/apiBaseUrl";
import { formatPriceCents } from "@/lib/format";
import { startCheckoutAction } from "./actions";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const baseUrl = await getBaseUrl();
  const res = await fetch(`${baseUrl}/api/listings`, { cache: "no-store" });
  const { listings } = await res.json();

  return (
    <main className="container">
      <h1>Gametime — checkout continuity prototype</h1>
      <p className="subtitle">
        Pick a listing to start a checkout session. You&apos;ll get a link you
        can resume on a second &quot;device&quot; (a second browser tab, or the
        mobile deep link shown on the checkout page).
      </p>

      {error && (
        <div className="banner banner-error">
          <p>{error}</p>
        </div>
      )}

      <div className="listing-grid">
        {listings.map((listing: {
          id: string;
          eventName: string;
          venue: string;
          priceCents: number;
          currency: string;
          quantityAvailable: number;
        }) => (
          <div className="card" key={listing.id}>
            <h2>{listing.eventName}</h2>
            <p className="venue">{listing.venue}</p>
            <p className="price">{formatPriceCents(listing.priceCents, listing.currency)}</p>
            <p className="availability">
              {listing.quantityAvailable > 0
                ? `${listing.quantityAvailable} available`
                : "Sold out"}
            </p>
            <form action={startCheckoutAction}>
              <input type="hidden" name="listingId" value={listing.id} />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={listing.quantityAvailable === 0}
              >
                Start checkout
              </button>
            </form>
          </div>
        ))}
      </div>
    </main>
  );
}

import type { Metadata } from "next";
import VenueExplorer from "@/components/VenueExplorer";
import { listVenuesServer } from "@/services/venues.server";
import type { Sport } from "@/types";

// Data comes straight from the database and changes (availability, admin edits): never cache the page.
export const dynamic = "force-dynamic";

const VENUES_TITLE = "Find & Book Sports Venues – PlayNora";
const VENUES_DESC = "Browse and book football, box cricket, pickleball and padel venues on PlayNora. Compare prices, ratings and amenities, then reserve your slot online.";
// ?sport= filtered views canonicalise to /venues so they don't compete with the main listing.
export const metadata: Metadata = {
  title: VENUES_TITLE, description: VENUES_DESC, alternates: { canonical: "/venues" },
  openGraph: { title: VENUES_TITLE, description: VENUES_DESC, url: "/venues" },
};

export default async function Venues({ searchParams }: { searchParams: { sport?: string } }) {
  const sport = (["Football", "Box Cricket", "Pickleball", "Padel"] as Sport[]).find((s) => s === searchParams.sport);
  const { data, error } = await listVenuesServer(sport ? [sport] : []);
  if (!data) throw new Error(error ?? "Could not load venues");
  return (
    <div className="bg-page min-h-screen px-[6vw] pb-16 pt-28">
      <h1 className="pb-8 text-[clamp(40px,6vw,68px)] font-extrabold leading-none tracking-tight">Find &amp; Book <span className="block font-serif italic text-brand">Venues</span></h1>
      <VenueExplorer initial={data} initialSport={sport} />
    </div>
  );
}

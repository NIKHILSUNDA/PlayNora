import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import VenueGallery from "@/components/VenueGallery";
import VenueAmenities from "@/components/VenueAmenities";
import VenueMap from "@/components/VenueMap";
import VenueSessions from "@/components/VenueSessions";
import { slugOf } from "@/data/sports";
import { getVenueServer } from "@/services/venues.server";

// Data comes straight from the database and changes (availability, admin edits): never cache the page.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const { data: v } = await getVenueServer(params.id); // request-cached: shared with the page render below
  if (!v) return { title: "Venue not found – PlayNora", robots: { index: false, follow: false } };
  const sports = v.sports.join(", ");
  const title = `${v.name} – Book ${sports || "Sports"} Venue | PlayNora`;
  const text = v.description?.trim().replace(/\s+/g, " ");
  const description = (text && text.length > 0 ? text : `Book ${sports || "sports"} slots at ${v.name}, ${v.location}. From ₹${v.pricePerHour}/hour. Check availability and reserve online on PlayNora.`).slice(0, 160);
  const url = `/venues/${v.id}`;
  const image = v.images?.[0] || v.image;
  return {
    title, description, alternates: { canonical: url },
    openGraph: { type: "website", title, description, url, ...(image ? { images: [{ url: image, alt: v.name }] } : {}) },
    twitter: { card: "summary_large_image", title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default async function VenueDetail({ params }: { params: { id: string } }) {
  const { data: v, error, code } = await getVenueServer(params.id);
  if (!v) { if (code === "NOT_FOUND") notFound(); throw new Error(error ?? "Could not load venue"); }
  const parts = v.location.split(",").map((p) => p.trim());
  const area = parts.slice(1, 3).join(", ") || v.location;
  return (
    <div className="relative min-h-screen px-[6vw] pb-16 pt-28">
      <Image src={`/images/bg/${slugOf(v.sports[0])}.jpg`} alt="" fill sizes="100vw" className="-z-10 object-cover" />
      <div className="absolute inset-0 -z-10 bg-ink/80" />
      <div className="grid gap-6 md:grid-cols-[1.4fr_1fr] md:items-start">
        <div>
          <VenueGallery images={v.images?.length ? v.images : [v.image]} name={v.name} />
          <h1 className="mb-2 mt-5 text-[46px] font-extrabold leading-none max-sm:text-[32px]">{v.name}</h1>
          <p className="text-white/70">📍 {v.location} · <span className="text-brand">★</span> {v.rating} ({v.reviews} reviews)</p>
          <div className="mt-5 flex flex-wrap gap-2">{v.sports.map((s) => <span key={s} className="rounded border border-white/40 px-3 py-1 text-xs">{s}</span>)}</div>
        </div>
        <div>
          <VenueMap name={v.name} location={v.location} geo={v.geo} />
          <p className="mt-4 max-w-md whitespace-pre-line leading-relaxed text-white/75">
            {v.description?.trim() || `Easy to find, easier to play. Tap Directions and your next game in ${area} is just a drive away, so bring your squad and make it count.`}
          </p>
        </div>
      </div>
      <VenueAmenities amenities={v.amenities} />
      <VenueSessions venue={v} />
    </div>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Checkout from "@/components/Checkout";
import { getVenueServer } from "@/services/venues.server";

// Data comes straight from the database and changes (availability, admin edits): never cache the page.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Complete Payment – PlayNora", robots: { index: false, follow: false } };

export default async function Book({ params, searchParams }: { params: { id: string }; searchParams: { booking?: string } }) {
  const { data: v, error, code } = await getVenueServer(params.id);
  if (!v) { if (code === "NOT_FOUND") notFound(); throw new Error(error ?? "Could not load venue"); }
  return (
    <div className="bg-page min-h-screen px-[6vw] pb-16 pt-28">
      <h1 className="pb-8 text-[clamp(40px,6vw,68px)] font-extrabold leading-none tracking-tight">Complete <span className="block font-serif italic text-brand">Payment</span></h1>
      <Checkout venue={v} bookingId={searchParams.booking} />
    </div>
  );
}

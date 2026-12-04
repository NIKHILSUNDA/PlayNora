import type { Metadata } from "next";
import ConfirmedView from "@/components/ConfirmedView";

export const metadata: Metadata = { title: "Booking confirmed – PlayNora", robots: { index: false, follow: false } };

export default function Confirmed({ searchParams }: { searchParams: { booking?: string } }) {
  return <ConfirmedView bookingId={searchParams.booking} />;
}

import ConfirmedView from "@/components/ConfirmedView";

export default function Confirmed({ searchParams }: { searchParams: { booking?: string } }) {
  return <ConfirmedView bookingId={searchParams.booking} />;
}

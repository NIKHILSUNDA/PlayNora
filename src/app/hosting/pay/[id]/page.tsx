import type { Metadata } from "next";
import HostedPay from "@/components/hosting/HostedPay";

// Private, per-user payment page (linked from the approval e-mail): never indexed.
export const metadata: Metadata = { title: "Pay & confirm your game – PlayNora", robots: { index: false, follow: false } };

export default function Page({ params }: { params: { id: string } }) {
  return (
    <div className="bg-page min-h-screen px-[6vw] pb-16 pt-28">
      <h1 className="mb-6 text-3xl font-extrabold">Confirm your game</h1>
      <HostedPay id={params.id} />
    </div>
  );
}

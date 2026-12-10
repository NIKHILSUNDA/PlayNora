import type { Metadata } from "next";
import HostingExplorer from "@/components/hosting/HostingExplorer";
import { pageMetadata } from "@/lib/seo";
import { listLiveHosted } from "@/server/hosting";
import type { HostedGame } from "@/types/hosting";

// Hosted games change constantly: render per request so the HTML lists the real live games.
export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata({
  title: "Hosting – Create & Join Live Games – PlayNora",
  description: "Host your own game at a PlayNora venue, or join live games created by other players. Football, box cricket, pickleball and padel.",
  path: "/hosting",
});

export default async function Hosting() {
  // Server-render the live games (anonymous view). A failure must not break the page: the explorer then loads them in the browser.
  let initial: HostedGame[] | null = null;
  try { initial = await listLiveHosted(null); } catch (e) { console.error("hosting: could not load live games", e); }
  return (
    <div className="bg-page min-h-screen px-[6vw] pb-16 pt-28">
      <p className="text-[11px] font-semibold tracking-[.3em] text-brand">— HOSTING</p>
      <h1 className="mt-1 text-[clamp(40px,6vw,68px)] font-extrabold leading-none tracking-tight">Host a <span className="block font-serif italic text-brand">Game</span></h1>
      <p className="mt-4 max-w-xl text-sm text-white/65">Pick a venue, set the time and invite players. We confirm your booking, you pay once it’s approved, and your game goes live for others to join.</p>
      <HostingExplorer initial={initial} />
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import GamesExplorer from "@/components/GamesExplorer";
import { pageMetadata } from "@/lib/seo";
import { listGamesServer, listVenuesServer } from "@/services/venues.server";
import { venueName } from "@/lib/venueName";

// Games and venues are admin-managed and change constantly: render per request so the HTML always lists the real games.
export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata({ title: "Games – PlayNora", description: "Live and upcoming games at every PlayNora venue.", path: "/games" });

export default async function Games() {
  // Server-render the games so the HTML Googlebot receives already contains them (previously only "Loading games…").
  // If either lookup fails the page still renders: the explorer falls back to loading the games in the browser.
  const [games, venues] = await Promise.all([listGamesServer(), listVenuesServer()]);
  return (
    <div className="bg-page min-h-screen px-[6vw] pb-16 pt-28">
      <p className="text-[11px] font-semibold tracking-[.3em] text-brand">— GAMES</p>
      <h1 className="mt-1 text-[clamp(40px,6vw,68px)] font-extrabold leading-none tracking-tight">Find Your <span className="block font-serif italic text-brand">Game</span></h1>
      <p className="mt-4 max-w-xl text-sm text-white/65">Every live and upcoming game across all venues, in one place. Join a game or open the venue to see all the details.</p>
      <GamesExplorer initial={games.data} />
      {venues.data && venues.data.items.length > 0 && (
        <nav className="mt-14 border-t border-white/10 pt-6" aria-label="Venues hosting games">
          <h2 className="text-sm font-bold uppercase tracking-widest text-white/70">Browse venues</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {venues.data.items.map((v) => (
              <li key={v.id}><Link href={`/venues/${v.id}`} className="inline-block rounded-full border border-white/20 bg-white/5 px-4 py-2 text-xs font-semibold text-white/80 transition hover:border-white/50 hover:text-white">{venueName(v.name)}</Link></li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

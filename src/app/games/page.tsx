import type { Metadata } from "next";
import GamesExplorer from "@/components/GamesExplorer";

export const metadata: Metadata = { title: "Games – PlayNora", description: "Live and upcoming games at every PlayNora venue.", alternates: { canonical: "/games" }, openGraph: { title: "Games – PlayNora", description: "Live and upcoming games at every PlayNora venue.", url: "/games" } };

export default function Games() {
  return (
    <div className="bg-page min-h-screen px-[6vw] pb-16 pt-28">
      <p className="text-[11px] font-semibold tracking-[.3em] text-brand">— GAMES</p>
      <h1 className="mt-1 text-[clamp(40px,6vw,68px)] font-extrabold leading-none tracking-tight">Find Your <span className="block font-serif italic text-brand">Game</span></h1>
      <p className="mt-4 max-w-xl text-sm text-white/65">Every live and upcoming game across all venues, in one place. Join a game or open the venue to see all the details.</p>
      <GamesExplorer />
    </div>
  );
}

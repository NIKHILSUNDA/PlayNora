"use client";
import { useEffect, useRef, useState } from "react";
import VenueCard from "./VenueCard";
import ComingSoonVenueCard from "./ComingSoonVenueCard";
import { venueService } from "@/services/api";
import type { PageData, Sport, Venue } from "@/types";

const ALL: Sport[] = ["Football", "Box Cricket", "Pickleball", "Padel"];
export default function VenueExplorer({ initial, initialSport }: { initial: PageData<Venue>; initialSport?: Sport }) {
  const [sports, setSports] = useState<Sport[]>(initialSport ? [initialSport] : []);
  const [q, setQ] = useState("");
  const [data, setData] = useState<PageData<Venue>>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const first = useRef(true);
  const list = data.items;

  // Filtering and search happen on the server; the first render uses the server-fetched page.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    let alive = true;
    const t = setTimeout(async () => {
      setLoading(true); setError("");
      const r = await venueService.list({ sports, q });
      if (!alive) return;
      setLoading(false);
      if (r.data) setData(r.data); else setError(r.error ?? "Could not load venues");
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [sports, q]);

  const more = async () => {
    setLoading(true); setError("");
    const r = await venueService.list({ sports, q, page: data.page + 1 });
    setLoading(false);
    if (r.data) setData({ ...r.data, items: [...data.items, ...r.data.items] }); else setError(r.error ?? "Could not load more venues");
  };
  const toggle = (s: Sport) => setSports((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]));
  return (
    <div className="grid gap-6 md:grid-cols-[260px_1fr]">
      <aside className="glass h-fit text-sm max-md:!p-4">
        <h4 className="mb-2 text-xs font-bold">Sport</h4>
        <div className="max-md:flex max-md:flex-wrap max-md:gap-2">
          {ALL.map((s) => <label key={s} className="my-2 flex gap-2 max-md:m-0 max-md:gap-0"><input type="checkbox" className="peer max-md:sr-only" checked={sports.includes(s)} onChange={() => toggle(s)} /><span className="max-md:rounded-full max-md:border max-md:border-white/25 max-md:px-4 max-md:py-2 max-md:text-[13px] max-md:font-semibold max-md:transition max-md:peer-checked:border-violet max-md:peer-checked:bg-violet max-md:peer-focus-visible:ring-2 max-md:peer-focus-visible:ring-brand">{s}</span></label>)}
        </div>
        <h4 className="mb-2 mt-4 text-xs font-bold">Location</h4>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search location" aria-label="Search venues" className="w-full rounded border border-white/20 bg-white/5 p-2.5 max-md:text-base" />
      </aside>
      <div aria-busy={loading}>
        {error && <p role="alert" className="glass mb-4 text-sm text-red-300">{error}</p>}
        {list.length ? list.map((v) => <VenueCard key={v.id} venue={v} />) : !loading && <div className="glass py-8 text-center text-white/70">No venues match your filters.</div>}
        {loading && <p className="py-3 text-center text-sm text-white/70">Loading…</p>}
        {!loading && data.page + 1 < data.totalPages && <button className="btn mx-auto mt-2" onClick={more}>Load more</button>}
        {!q && !sports.length && !loading && data.page + 1 >= data.totalPages && <><ComingSoonVenueCard /><ComingSoonVenueCard /></>}
      </div>
    </div>
  );
}

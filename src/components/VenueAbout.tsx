import type { Venue } from "@/types";

/** Short pitch that sits right above the map. No card, no extras. */
export default function VenueAbout({ area, sportList }: { venue?: Venue; area: string; sportList: string }) {
  return (
    <section aria-labelledby="about-title">
      <h2 id="about-title" className="text-[30px] font-extrabold leading-[1.1] tracking-tight max-sm:text-[26px]">Your next game starts here.</h2>
      <p className="mt-3 leading-relaxed text-white/75">
        A premium multi-sport destination in {area}. Play {sportList} on well-kept courts, jump into a live game in seconds and bring your squad for a night you won&apos;t forget.
      </p>
    </section>
  );
}

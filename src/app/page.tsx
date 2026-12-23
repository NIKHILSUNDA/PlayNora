import ChristmasHero from "@/components/ChristmasHero";
import type { Metadata } from "next";
import Link from "next/link";
import HeroSlider from "@/components/HeroSlider";
import SportCard from "@/components/SportCard";
import { SPORTS } from "@/data/sports";
import HomeExperience from "@/components/HomeExperience";
import JsonLd from "@/components/JsonLd";
import { SITE_NAME, SITE_URL, absoluteUrl } from "@/lib/site";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const SITE_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: SITE_NAME, url: SITE_URL, logo: absoluteUrl("/images/logo.png") },
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: SITE_NAME, url: SITE_URL, publisher: { "@id": `${SITE_URL}/#organization` }, inLanguage: "en-IN" },
  ],
};

export default function Home() {
  return (
    <>
      <JsonLd data={SITE_JSON_LD} />
      {/* cream backdrop so the slanted cut-out never reveals the dark body colour */}
      <div className="bg-cream">
      <ChristmasHero />
      </div>
      <section className="-mt-20 grid items-center gap-12 bg-cream px-[6vw] pb-20 pt-36 text-ink max-md:gap-8 max-md:pb-16 max-md:pt-32 md:grid-cols-[1fr_2fr]">
        <div><p className="text-[11px] font-semibold tracking-[.3em]">— EXPLORE SPORTS</p><h2 className="my-3 text-[44px] font-extrabold leading-none tracking-tight max-sm:text-[34px]">Play Your<br />Favourite Sport</h2><p className="leading-relaxed text-[#555]">From football to pickleball, we bring your favourite sports closer — with great venues, exciting games and an active community.</p><Link href="/play" className="mt-6 inline-block border-b border-current text-[11px] font-semibold tracking-[.3em] text-[#e0502a]">VIEW ALL SPORTS →</Link></div>
        <div className="grid gap-5 md:grid-cols-3">{SPORTS.filter((s) => s.name !== "Padel").map((s) => <SportCard key={s.slug} name={s.name} image={s.image} variant="slant" />)}</div>
      </section>
      <HomeExperience />
    </>
  );
}

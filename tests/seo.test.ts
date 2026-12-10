import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { absoluteImage, DEFAULT_OG_IMAGE, pageMetadata, summarise } from "../src/lib/seo";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("pageMetadata gives every page its OWN canonical (never the homepage)", () => {
  type Shape = { alternates?: { canonical?: string }; openGraph?: { url?: string; images?: { url: string }[] }; twitter?: { images?: string[] } };
  for (const path of ["/venues", "/games", "/play", "/community", "/faq"]) {
    const m = pageMetadata({ title: "T – PlayNora", description: "D", path }) as unknown as Shape;
    assert.equal(m.alternates?.canonical, path);
    assert.equal(m.openGraph?.url, path);
    assert.notEqual(m.alternates?.canonical, "/");
    assert.equal(m.openGraph?.images?.[0]?.url, DEFAULT_OG_IMAGE, "og:image must survive the per-page openGraph override");
    assert.deepEqual(m.twitter?.images, [DEFAULT_OG_IMAGE]);
  }
});

test("pageMetadata paths carry no query string or trailing slash", () => {
  for (const f of ["src/app/venues/page.tsx", "src/app/games/page.tsx", "src/app/hosting/page.tsx", "src/app/play/page.tsx", "src/app/community/page.tsx", "src/app/faq/page.tsx"]) {
    const m = src(f).match(/path:\s*"([^"]+)"/);
    assert.ok(m, `${f} must call pageMetadata with a path`);
    assert.ok(!/[?#]/.test(m![1]) && (m![1] === "/" || !m![1].endsWith("/")), `${f}: bad canonical path ${m![1]}`);
  }
});

test("every indexable page declares a canonical; every private page is noindex", () => {
  for (const f of ["src/app/page.tsx", "src/app/venues/page.tsx", "src/app/games/page.tsx", "src/app/hosting/page.tsx", "src/app/play/page.tsx", "src/app/community/page.tsx", "src/app/faq/page.tsx", "src/app/venues/[id]/page.tsx"]) {
    assert.match(src(f), /pageMetadata\(|canonical/, `${f} has no canonical`);
    // The venue page may be noindex ONLY on its "Venue not found" branch; a live venue must stay indexable.
    const noindexLines = src(f).split("\n").filter((l) => /index:\s*false/.test(l));
    assert.ok(noindexLines.every((l) => /Venue not found/.test(l)), `${f} must stay indexable`);
  }
  for (const f of ["src/app/login/page.tsx", "src/app/dashboard/layout.tsx", "src/app/book/[id]/page.tsx", "src/app/confirmed/page.tsx", "src/app/admin/layout.tsx", "src/app/hosting/pay/[id]/page.tsx"]) {
    assert.match(src(f), /index:\s*false/, `${f} must be noindex`);
  }
});

test("root layout must not set a canonical (it would be inherited by pages without their own)", () => {
  assert.doesNotMatch(src("src/app/layout.tsx"), /canonical/);
});

test("robots.ts lets crawlers reach /login and /signup but blocks private areas", () => {
  const r = src("src/app/robots.ts");
  const disallow = r.match(/disallow:\s*\[([^\]]*)\]/)![1];
  for (const p of ["/admin", "/api/", "/dashboard", "/book/", "/confirmed", "/hosting/pay/"]) assert.ok(disallow.includes(`"${p}"`), `${p} should be disallowed`);
  for (const p of ["/login", "/signup", "/venues", "/games", "/hosting", "/faq", "/community", "/play"]) assert.ok(!disallow.includes(`"${p}"`), `${p} must not be disallowed`);
});

test("next.config.mjs declares a permanent /signup redirect and the www -> apex redirect", () => {
  const cfg = src("next.config.mjs");
  assert.match(cfg, /source:\s*"\/signup",\s*destination:\s*"\/login\?mode=signup",\s*permanent:\s*true/);
  assert.match(cfg, /value:\s*"www\.playnora\.co\.in"[\s\S]*?destination:\s*"https:\/\/playnora\.co\.in\/:path\*",\s*permanent:\s*true/);
  assert.doesNotMatch(cfg, /permanent:\s*false/, "temporary (307) redirects must not be used for permanent URL changes");
});

test("absoluteImage", () => {
  assert.equal(absoluteImage(undefined), undefined);
  assert.equal(absoluteImage("https://x.public.blob.vercel-storage.com/a.jpg"), "https://x.public.blob.vercel-storage.com/a.jpg");
  assert.match(absoluteImage("/images/venues/dace-1.webp")!, /^https?:\/\/[^/]+\/images\/venues\/dace-1\.webp$/);
});

test("summarise never exceeds the limit and cuts on a word boundary", () => {
  assert.equal(summarise("  short   text \n here "), "short text here");
  const long = "Dace Athletic Club in RK Puram offers football box cricket pickleball and padel with floodlit courts ".repeat(5);
  const s = summarise(long, 160);
  assert.ok(s.length <= 160, String(s.length));
  assert.ok(s.endsWith("…"));
  assert.ok(!/\s…$/.test(s));
  assert.ok(long.replace(/\s+/g, " ").startsWith(s.slice(0, -1)), "must be a prefix of the original");
});

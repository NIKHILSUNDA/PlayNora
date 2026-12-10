// Post-deploy SEO verification. No dependencies (Node 20+ fetch).
//   node scripts/seo-check.mjs                       -> checks https://playnora.co.in
//   node scripts/seo-check.mjs http://localhost:3000 -> checks a local `npm start`
//   node scripts/seo-check.mjs https://playnora.co.in /some/extra/path ...   (extra paths are checked like sitemap URLs)
// Exit code 1 when any check FAILs. WARN means "look at it", not a failure.
const base = (process.argv[2] || "https://playnora.co.in").replace(/\/+$/, "");
const extra = process.argv.slice(3);
const PRIVATE = [/\/admin/, /\/api\//, /\/login/, /\/signup/, /\/dashboard/, /\/book\//, /\/confirmed/, /\?/];
let fails = 0, warns = 0;
const out = (lvl, msg) => { if (lvl === "FAIL") fails++; if (lvl === "WARN") warns++; console.log(`${lvl.padEnd(4)}  ${msg}`); };
const get = (url, opts = {}) => fetch(url, { redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }, ...opts });
const attr = (tag, name) => (tag.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`, "i")) || [])[1];
const metas = (html) => html.match(/<meta\b[^>]*>/gi) || [];
const links = (html) => html.match(/<link\b[^>]*>/gi) || [];
const meta = (html, key) => { const m = metas(html).find((t) => new RegExp(`(name|property)\\s*=\\s*"${key}"`, "i").test(t)); return m ? attr(m, "content") : undefined; };
const canonicalOf = (html) => { const l = links(html).find((t) => /rel\s*=\s*"canonical"/i.test(t)); return l ? attr(l, "href") : undefined; };

async function page(path, { expectIndexable = true } = {}) {
  const url = path.startsWith("http") ? path : base + path;
  const r = await get(url);
  if (r.status !== 200) return out("FAIL", `${path} -> HTTP ${r.status} (expected 200, no redirect)`);
  const html = await r.text();
  const robots = (meta(html, "robots") || "") + " " + (r.headers.get("x-robots-tag") || "");
  const noindex = /noindex/i.test(robots);
  const canon = canonicalOf(html);
  if (expectIndexable) {
    const problems = [];
    if (noindex) problems.push("has noindex");
    if (!canon) problems.push("no canonical");
    else if (canon.replace(/\/$/, "") !== url.replace(/\/$/, "")) problems.push(`canonical is ${canon}`);
    if (!/<title>[^<]{5,}<\/title>/i.test(html)) problems.push("missing/short <title>");
    if (!meta(html, "description")) problems.push("no meta description");
    if (!meta(html, "og:title")) problems.push("no og:title");
    const h1 = (html.match(/<h1\b/gi) || []).length;
    if (h1 !== 1) problems.push(`${h1} <h1> tags`);
    out(problems.length ? "FAIL" : "PASS", `${path} 200 indexable, self-canonical${problems.length ? " :: " + problems.join("; ") : ""}`);
    return { html, canon };
  }
  out(noindex ? "PASS" : "FAIL", `${path} 200 ${noindex ? "noindex (as intended)" : "is NOT noindex"}`);
}

async function redirect(from, expectStatus, expectLocation) {
  const r = await get(base + from);
  const loc = r.headers.get("location");
  const abs = loc && new URL(loc, base).toString();
  const okStatus = r.status === expectStatus || (expectStatus === 308 && r.status === 301);
  const okLoc = !expectLocation || abs === new URL(expectLocation, base).toString();
  out(okStatus && okLoc ? "PASS" : "FAIL", `${from} -> ${r.status} ${abs ?? "(no Location)"}${okLoc ? "" : ` (expected ${expectLocation})`}`);
  if (abs) { const t = await get(abs); out(t.status === 200 ? "PASS" : "FAIL", `  destination ${new URL(abs).pathname + new URL(abs).search} -> ${t.status} (no further redirect)`); }
}

console.log(`SEO check for ${base}\n`);

// robots.txt
{
  const r = await get(base + "/robots.txt"); const t = await r.text();
  out(r.status === 200 ? "PASS" : "FAIL", `/robots.txt -> ${r.status}`);
  out(new RegExp(`^sitemap:\\s*${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/sitemap\\.xml\\s*$`, "im").test(t) ? "PASS" : "FAIL", "robots.txt references the sitemap");
  out(/^disallow:\s*\/\s*$/im.test(t) ? "FAIL" : "PASS", "robots.txt does not block the whole site");
  for (const p of ["/login", "/signup", "/venues", "/games", "/faq"]) if (new RegExp(`^disallow:\\s*${p}\\b`, "im").test(t)) out("FAIL", `robots.txt blocks ${p}`);
}

// sitemap.xml
let urls = [];
{
  const r = await get(base + "/sitemap.xml"); const t = await r.text();
  out(r.status === 200 ? "PASS" : "FAIL", `/sitemap.xml -> ${r.status} ${r.headers.get("content-type") || ""}`);
  urls = [...t.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  out(urls.length ? "PASS" : "FAIL", `sitemap lists ${urls.length} URLs`);
  out(new Set(urls).size === urls.length ? "PASS" : "FAIL", "no duplicate sitemap URLs");
  const bad = urls.filter((u) => !u.startsWith(base + "/") && u !== base || PRIVATE.some((re) => re.test(u)));
  out(bad.length ? "FAIL" : "PASS", bad.length ? `sitemap has non-canonical/private URLs: ${bad.join(", ")}` : "sitemap holds only canonical-host, non-private URLs");
  const mods = [...t.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
  const future = mods.filter((d) => new Date(d).getTime() > Date.now() + 864e5);
  out(future.length ? "FAIL" : "PASS", `sitemap lastmod values: ${mods.length} present, ${future.length} in the future`);
}

console.log("\n-- every sitemap URL must be 200, indexable and self-canonical --");
for (const u of [...new Set([...urls, ...extra.map((e) => base + e)])]) await page(u.startsWith(base) ? u.slice(base.length) || "/" : u);

console.log("\n-- URL variants --");
{ const r = await get(base + "/venues?sport=Football"); const c = r.status === 200 ? canonicalOf(await r.text()) : null;
  out(r.status === 200 && c === `${base}/venues` ? "PASS" : "FAIL", `/venues?sport=Football -> ${r.status}, canonical ${c ?? "(none)"} (must be ${base}/venues)`); }
await redirect("/faq/", 308, "/faq");                                   // trailing slash -> one 308 hop
await redirect("/signup", 308, "/login?mode=signup");                   // permanent move of the sign-up form
await redirect("/signup?next=%2Fvenues%2F1", 308, "/login?mode=signup&next=%2Fvenues%2F1");
if (/^https:\/\/[^/]+$/.test(base) && !/localhost|127\./.test(base)) {
  // Host/protocol variants must reach the canonical home page in ONE permanent hop (no chains).
  const bare = new URL(base).host.replace(/^www\./, "");
  for (const from of [`http://${bare}/`, `http://www.${bare}/`, `https://www.${bare}/`]) {
    try {
      const r = await get(from); const loc = r.headers.get("location");
      const dest = loc && new URL(loc, from).toString();
      const hopOk = [301, 308].includes(r.status) && dest === `${base}/`;
      out(hopOk ? "PASS" : "FAIL", `${from} -> ${r.status} ${dest ?? "(no Location)"} ${hopOk ? "(single permanent hop)" : `(expected 301/308 straight to ${base}/)`}`);
    } catch (e) { out("WARN", `${from} could not be fetched (${e.cause?.code || e.message}); is this host attached to the project?`); }
  }
}
console.log("\n-- pages that must NOT be indexed --");
await page("/login", { expectIndexable: false });
for (const p of ["/venues/abc", "/venues/01", "/venues/0"]) {
  const r = await get(base + p); const html = r.status === 200 ? await r.text() : "";
  if (r.status === 404) out("PASS", `${p} -> 404`);
  else if (r.status === 200 && /noindex/i.test(meta(html, "robots") || "")) out("WARN", `${p} -> 200 + noindex (soft 404: Google treats it as excluded, but a real 404 is cleaner)`);
  else out("FAIL", `${p} -> ${r.status}`);
}

console.log(`\n${fails} failed, ${warns} warnings`);
process.exit(fails ? 1 : 0);

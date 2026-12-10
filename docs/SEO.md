# SEO & Google Search Console notes

Canonical origin: `https://playnora.co.in` (one host, https, no trailing slash, no query strings in canonicals).

## How indexing is controlled

| URL | Indexable | Canonical | Notes |
|---|---|---|---|
| `/`, `/venues`, `/games`, `/play`, `/community`, `/faq` | yes | itself | metadata built with `pageMetadata()` in `src/lib/seo.ts` |
| `/venues/[id]` (ACTIVE venues only) | yes | `/venues/<id>` | inactive/pending/unknown ids -> 404 + noindex; `/venues/01` -> 404 |
| `/venues?sport=…` | no (duplicate) | `/venues` | filtered view of the listing |
| `/login` | no (`noindex, follow`) | none needed | crawlable on purpose so the noindex is seen |
| `/signup` | no | n/a | HTTP 308 -> `/login?mode=signup` (`next.config.mjs`) |
| `/dashboard`, `/book/*`, `/confirmed`, `/admin/*` | no | n/a | `noindex` + disallowed in robots.txt |
| `/api/*` | no | n/a | disallowed |

Rules to keep:
* **Never set a canonical in `src/app/layout.tsx`.** Pages that do not override it would inherit it and all point at one URL.
* New public page? Use `pageMetadata({ title, description, path })`, add it to `STATIC_ROUTES` in `src/app/sitemap.ts`.
* A page that sets its own `openGraph` replaces the layout's whole object (og:image disappears) — another reason to use `pageMetadata()`.
* Do not both `Disallow` a URL in robots.txt **and** rely on `noindex` for it: Google cannot read a noindex it is not allowed to fetch.

## Sitemap
`/sitemap.xml` is generated per request (`src/app/sitemap.ts`): the static pages above plus every `ACTIVE` venue
(`select id, updated_at from venues where status = 'ACTIVE'`). `lastmod` is the venue's `updated_at` (bumped by every admin edit
of the venue row); `/venues` gets the newest venue `lastmod`; static pages carry no `lastmod` because none is tracked.
Changes to a venue's *games* do not change `venues.updated_at`, so they do not move that venue's `lastmod`.

## Verifying a deployment
```
npm run typecheck && npm test && npm run build
npm run seo:check                              # live site
node scripts/seo-check.mjs http://localhost:3000   # after `npm start` (needs DATABASE_URL for venue pages)
```
Manual spot checks:
```
curl -sI https://playnora.co.in/signup            # 308, location: /login?mode=signup
curl -sI "https://playnora.co.in/signup?next=%2Fvenues%2F1"   # location must still contain next=
curl -sI https://playnora.co.in/faq/              # 308 -> /faq
curl -sI https://www.playnora.co.in/              # 301/308 -> https://playnora.co.in/ (single hop)
curl -sI http://playnora.co.in/                   # 301/308 -> https://playnora.co.in/ (single hop)
curl -sI https://playnora.co.in/venues/abc        # expect 404 (see "Known limitation")
curl -s https://playnora.co.in/games | grep -c "Loading games"   # expect 0 once games exist
```

## Known limitation: soft 404 for missing venues
`src/app/loading.tsx` makes Next.js stream a loading shell before dynamic pages finish. For pages that stream, Next can send
status 200 even when the page then calls `notFound()` (the page body is a "not found" view with `noindex`). Google treats that as
"Excluded by noindex", which is harmless, but a true 404 is cleaner. Check with the `/venues/abc` curl above (the script reports
a WARN instead of PASS if it sees 200). If you see 200, the fix is to move `loading.tsx` out of the root segment (for example into a
route group that excludes `venues/[id]`) — a UI-affecting change, so it was not made automatically.

# Deploying PlayNora to Vercel (GitHub -> Vercel)

## 1. Push to GitHub
`.gitignore` already excludes `.env.local` and `VERCEL_ENV_IMPORT.env` (they contain real secrets). Check with `git status`
that neither is listed before you commit.
```
git init && git add . && git commit -m "PlayNora on Vercel"
git branch -M main && git remote add origin <your repo url> && git push -u origin main
```

## 2. Import the repo in Vercel
New Project -> import the repo. Framework: Next.js (auto). Root Directory: the repo root. Do not deploy yet.

## 3. Environment variables
Project -> Settings -> Environment Variables -> click into the *Key* field and paste the whole `VERCEL_ENV_IMPORT.env`
file; Vercel splits it into variables. Apply to **Production** (and Preview if you want previews to work; previews never
migrate the database). `NEXT_PUBLIC_*` values are baked in at build time, so set them BEFORE the first deploy.

## 4. Deploy
The build runs `scripts/predeploy.mjs` first: it applies `db/migrations/*.sql` to Neon and creates the admin account
(only when `VERCEL_ENV=production`). If a migration fails, the deploy fails instead of going live half-configured.

## 5. Domain
Settings -> Domains -> add `playnora.co.in`, and set the DNS records Vercel shows. Keep `NEXT_PUBLIC_SITE_URL` equal to it.

## 6. Razorpay webhook (needed for reliable payment confirmation)
Razorpay Dashboard -> Settings -> Webhooks -> Add:
- URL: `https://playnora.co.in/api/v1/webhooks/razorpay`
- Secret: the value of `RAZORPAY_WEBHOOK_SECRET` from your env file
- Events: `payment.captured`, `payment.failed`, `order.paid`

## 7. Google sign-in
Google Cloud Console -> Credentials -> your OAuth client -> Authorised JavaScript origins: add `https://playnora.co.in`
(and your `*.vercel.app` URL while testing).

## 8. Email (password reset)
`onboarding@resend.dev` can only deliver to the e-mail address that owns the Resend account. To email every customer,
verify `playnora.co.in` in Resend, then change `FROM_EMAIL` to e.g. `PlayNora <noreply@playnora.co.in>`.

## 9. Smoke test after the first deploy
1. `https://playnora.co.in/api/v1/health` returns `{"status":"UP"}`
2. `/admin/login` with ADMIN_EMAIL / ADMIN_PASSWORD works
3. Admin -> Venues -> add a venue with an uploaded image (JPG/PNG/WebP, max 4 MB), a Google Maps link and amenities, and set it ACTIVE
3b. Admin -> Venues -> game icon -> add a game (Live now and one Upcoming); check both tabs on the venue page and that the map shows
4. Sign up as a customer, book a slot, pay a small real amount (or use Razorpay test keys first), confirm the booking shows CONFIRMED
5. Admin -> Bookings -> cancel it -> Payments shows the refund
6. Forgot password e-mail arrives (to the Resend owner's address until your domain is verified)

## Rotate keys
Every key was pasted into a chat while building this. Rotate them (Neon password, Blob token, Razorpay key secret,
Resend key, admin password) and update the Vercel variables, then redeploy.

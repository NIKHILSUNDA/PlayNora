# Hosting (user-created games), target-price model

> **Current pricing (migration `012_hosting_target_price.sql`).** Admin → Hosting → "Players, slots & prices": for each venue + sport the admin sets
> **Min players, Max players, Courts and a Target price** (the total to collect for a ONE-hour game). The table "Price according to number of players"
> lists every count from min to max with its price per person = target ÷ players, rounded **up** to a whole rupee (e.g. 2000 over 4 players = ₹500 each).
> Counts can be switched off individually. A longer game (several back-to-back slots) scales with its length (2 hours = 2 × target). Time slots only carry a
> start time and length. The server recomputes the price; the browser only sends the slot ids and the player count. Existing games keep the price they were
> created with. A venue + sport only shows to users when hosting is switched on, a target price is set and at least one slot is active.
> The sections below describe the earlier per-person-price flow; the flow (approval, payment, joining, cancelling) is unchanged.


Separate from `game_sessions` (admin-created venue games). Migrations: `009_hosting.sql` (base) and `010_hosting_per_person.sql` (per-person prices, slots, paid joins). Both run with the normal migrate step.

## What the admin controls (`/admin/hosting`)
* **Players, slots & prices** – per venue + sport: **min and max players** per game (shown to users), **courts** (games that may run at the same time), on/off, and the **slots** users can pick. Each slot has a start time, a length and a fixed **price per person**. Users only ever see slots that are switched on.
* **Requests** – approve / reject / cancel a request or live game; see the host's group, payment, and every player booking (cancel & refund one booking, or refund everything pending on a game).
* **Settings** – on/off switch, minimum notice (hours, default **4**), payment window, max days ahead, notification e-mail (falls back to the support e-mail, then team@playnora.co.in).

## Flow
1. **Create game** (button at the top right of `/hosting`, signed-in users): venue -> sport -> date -> the admin's slots in a dropdown (pick one, or several **back-to-back** slots = one game: first start, total length, summed price per person; slots < 4 h away or already booked can't be picked) -> **players in the game** (dropdown, inside the admin's min..max) -> **players you bring** (dropdown) with a name each -> name, level, mobile. Price shown = per-person price × your group. Nothing is charged yet. -> `PENDING_APPROVAL`; admin and host are e-mailed.
2. **Approval** – admin approves (re-checks the court under a lock) -> `AWAITING_PAYMENT`; the host is e-mailed a **Pay** button to `/hosting/pay/<id>`. Deadline = payment window, never later than 30 min before the game.
3. **Host pays** `price per person × group size` through Razorpay (signature check in the browser **and** the Razorpay webhook, same idempotent function) -> `LIVE`.
4. **Join** – on a live game a user picks **how many players**, names each, gives a mobile number and **pays `price per person × players`**. Seats are held for 10 minutes while paying (they cannot be oversold); the booking is confirmed by the payment. If the seats vanished meanwhile, the payment is refunded automatically. Joiners can add more players later with another booking.
5. **Cancelling a booking** – a player can cancel until `min_advance_hours` before the game and is refunded automatically; after that, only the admin can (also refunded).
6. **Unpaid / unanswered** requests expire (`EXPIRED`) at the pay deadline or when the game is < 30 min away. Sweeps run on every read and payment start (Vercel Cron is daily only).
7. **Admin cancels a game** – host and all player bookings are marked for refund and refunded automatically; anything Razorpay rejects stays `REFUND_REQUIRED` and can be retried with *Refund pending payments*.

## Rules enforced on the server (never trusted from the browser)
Time, length, price and the allowed player range come from the slot/sport the admin configured; the client only sends the slot id. The 4-hour rule, max days ahead, player range, one name per seat, seat availability and court availability are all re-checked. Max 3 open requests per user. A user can hold only one unpaid seat reservation per game.

## Product decisions made (easy to change)
* The host pays only for their own group; every joiner pays for their own seats.
* A paid game can only be cancelled by PlayNora; the host can withdraw unpaid requests.
* Hosted games do not check conflicts with normal slot bookings / admin game sessions; the admin reviews that at approval. They check other hosted games only.
* Slots repeat every day (no weekday-specific slots yet).
* Migration 010 drops the old hourly price table and the old free-join table: if you tried 009 with test data, it is reset.

## Tables
`hosting_settings`, `hosting_sports`, `hosting_slots`, `hosted_games`, `hosted_game_joins`, `hosted_game_payments`.
Webhook: `src/server/payments/service.ts` hands unknown-order captures to `applyHostedCaptured` (booking payments are untouched).

# Hosting (user-created games), per-person model

Separate from `game_sessions` (admin-created venue games). Migrations: `009_hosting.sql` (base) and `010_hosting_per_person.sql` (per-person prices, paid joins) and `012_hosting_player_prices.sql` (price by number of players, no time slots, seeds all venues) and `013_hosting_sport_hours.sql` (start/end window per sport). All run with the normal migrate step.

## What the admin controls (`/admin/hosting`)
* **Players & prices** – per venue + sport: **min and max players**, **courts**, on/off, a **start time / end time window** (users only see times inside it; defaults to the venue's opening hours), and one row per **number of players** with the **price per person for one hour** (screen like: Number of Players / Price Per Person / toggle / Save / delete). *Fill all* splits the venue's hourly price between every player count (price ÷ players, rounded up). Rows outside min–max are hidden from users.
* **Requests** – approve / reject / cancel a request or live game; see the host's group, payment, and every player booking (cancel & refund one booking, or refund everything pending on a game).
* **Settings** – on/off switch, minimum notice (hours, default **4**), payment window, max days ahead, notification e-mail (falls back to the support e-mail, then team@playnora.co.in).

## Flow
1. **Create game** (button at the top right of `/hosting`, signed-in users): venue -> sport -> date -> **start time** and **end time** (every 30 min, inside the start/end window the admin set for that sport; the end list only shows times after the start, 1-6 hours later; < 4 h away or already booked can't be picked) -> **players in the game** (only the player counts the admin priced; each shows its price per person per hour) -> **players you bring** (dropdown) with a name each -> name, level, mobile. Price per person = hourly price for that player count × hours; total = × your group. Nothing is charged yet. -> `PENDING_APPROVAL`; admin and host are e-mailed.
2. **Approval** – admin approves (re-checks the court under a lock) -> `AWAITING_PAYMENT`; the host is e-mailed a **Pay** button to `/hosting/pay/<id>`. Deadline = payment window, never later than 30 min before the game.
3. **Host pays** `price per person × group size` through Razorpay (signature check in the browser **and** the Razorpay webhook, same idempotent function) -> `LIVE`.
4. **Join** – on a live game a user picks **how many players**, names each, gives a mobile number and **pays `price per person × players`**. Seats are held for 10 minutes while paying (they cannot be oversold); the booking is confirmed by the payment. If the seats vanished meanwhile, the payment is refunded automatically. Joiners can add more players later with another booking.
5. **Cancelling a booking** – a player can cancel until `min_advance_hours` before the game and is refunded automatically; after that, only the admin can (also refunded).
6. **Unpaid / unanswered** requests expire (`EXPIRED`) at the pay deadline or when the game is < 30 min away. Sweeps run on every read and payment start (Vercel Cron is daily only).
7. **Admin cancels a game** – host and all player bookings are marked for refund and refunded automatically; anything Razorpay rejects stays `REFUND_REQUIRED` and can be retried with *Refund pending payments*.

## Rules enforced on the server (never trusted from the browser)
The price and allowed player counts come from the admin's table and the opening hours from the venue; the client only sends date, start time, hours and player count. The 4-hour rule, max days ahead, player range, one name per seat, seat availability and court availability are all re-checked. Max 3 open requests per user. A user can hold only one unpaid seat reservation per game.

## Product decisions made (easy to change)
* The host pays only for their own group; every joiner pays for their own seats.
* A paid game can only be cancelled by PlayNora; the host can withdraw unpaid requests.
* Hosted games do not check conflicts with normal slot bookings / admin game sessions; the admin reviews that at approval. They check other hosted games only.
* Prices are per hour of play; a game of 2.5 hours costs 2.5 x the per-person price.
* Migration 012 drops `hosting_slots`; existing games keep their own time, length and price.

## Tables
`hosting_settings`, `hosting_sports`, `hosting_player_prices`, `hosted_games`, `hosted_game_joins`, `hosted_game_payments`.
Webhook: `src/server/payments/service.ts` hands unknown-order captures to `applyHostedCaptured` (booking payments are untouched).

-- Hosting v3: the price per person is derived from ONE admin-set "target price" (the total to collect for a game of one hour)
-- divided by the number of players the host picks (min..max). Time slots no longer carry a price.

ALTER TABLE hosting_sports ADD COLUMN IF NOT EXISTS target_price    NUMERIC(10, 2);                    -- total for ONE hour; NULL = not set yet (not offered to users)
ALTER TABLE hosting_sports ADD COLUMN IF NOT EXISTS disabled_counts INTEGER[] NOT NULL DEFAULT '{}';   -- player counts the admin switched off
ALTER TABLE hosting_sports DROP CONSTRAINT IF EXISTS ck_hs_target;
ALTER TABLE hosting_sports ADD CONSTRAINT ck_hs_target CHECK (target_price IS NULL OR (target_price >= 1 AND target_price <= 1000000));

-- Slots keep their start time and length only. Old rows keep their legacy price, new rows leave it empty.
ALTER TABLE hosting_slots ALTER COLUMN price_per_person DROP NOT NULL;

-- Target prices supplied by the owner. Rows are created SWITCHED OFF when missing (active = false): the admin then sets
-- min/max players and slots in Admin -> Hosting and switches hosting on. Already configured rows only get the target price.
-- Matches by venue + sport name; venue/sport pairs that do not exist are skipped.
WITH t(venue_pat, sport_pat, price) AS (VALUES
  ('Dace%',               'Football',     3600),
  ('Dace%',               '%Cricket%',    3600),
  ('Dace%',               'Pickleball',   2400),
  ('Dace%',               'Padel',        3000),
  ('REPPP%Vasant Kunj%',  'Pickleball',   1600),
  ('REPPP%Vasant Kunj%',  'Padel',        2600),
  ('REPPP%Vasant Kunj%',  '%Cricket%',    3600),
  ('REPPP%Mehrauli%',     'Pickleball',   1400),
  ('REPPP%Mehrauli%',     'Padel',        2700),
  ('REPPP%Mehrauli%',     '%Cricket%',    2300),
  ('REPPP%Mehrauli%',     'Football',     2300)
)
INSERT INTO hosting_sports (venue_id, sport_id, min_players, max_players, courts, active, target_price)
SELECT DISTINCT vs.venue_id, vs.sport_id, 2, 10, 1, FALSE, t.price
  FROM t
  JOIN venues v ON v.name ILIKE t.venue_pat
  JOIN sports s ON s.name ILIKE t.sport_pat
  JOIN venue_sports vs ON vs.venue_id = v.id AND vs.sport_id = s.id
ON CONFLICT (venue_id, sport_id) DO UPDATE SET target_price = EXCLUDED.target_price, updated_at = now();

-- Sports that were already live keep working: if a configured sport still has no target price, derive one from its
-- cheapest old slot so it does not disappear (admin can change it any time).
UPDATE hosting_sports hs
   SET target_price = LEAST(1000000, GREATEST(1, (SELECT MIN(sl.price_per_person) FROM hosting_slots sl WHERE sl.venue_id = hs.venue_id AND sl.sport_id = hs.sport_id) * hs.max_players))
 WHERE hs.target_price IS NULL
   AND EXISTS (SELECT 1 FROM hosting_slots sl WHERE sl.venue_id = hs.venue_id AND sl.sport_id = hs.sport_id AND sl.price_per_person IS NOT NULL);

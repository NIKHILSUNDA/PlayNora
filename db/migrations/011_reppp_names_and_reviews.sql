-- REPPP venues: distinct full names + review figures shown on the site.
--   REPPP Vasant Kunj : 5.0 / 5 from 36 reviews
--   REPPP Mehrauli    : 4.6 / 5 from 365 reviews
-- Idempotent and safe to run on a database where the venues do not exist yet (it then updates nothing).

-- Mehrauli: the long official name becomes "REPPP | Mehrauli" (shown as "REPPP Mehrauli"); the official name stays as the map label.
UPDATE venues
   SET name = 'REPPP | Mehrauli',
       place_name = COALESCE(NULLIF(place_name, ''), 'Rackonnect Exclusive Padel Pickle Park (REPPP)'),
       rating = 4.6, review_count = 365, updated_at = now()
 WHERE name IN ('Rackonnect Exclusive Padel Pickle Park (REPPP)', 'REPPP | Mehrauli')
    OR (name ILIKE '%REPPP%' AND (location ILIKE '%Mehrauli%' OR name ILIKE '%Mehrauli%'));

-- Vasant Kunj
UPDATE venues
   SET name = 'REPPP | Vasant Kunj', rating = 5.0, review_count = 36, updated_at = now()
 WHERE name = 'REPPP | Vasant Kunj'
    OR (name ILIKE '%REPPP%' AND (location ILIKE '%Vasant Kunj%' OR name ILIKE '%Vasant Kunj%'));

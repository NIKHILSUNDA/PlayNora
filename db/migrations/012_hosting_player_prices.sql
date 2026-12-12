-- Hosting v3: the price of a hosted game depends on the NUMBER OF PLAYERS, not on a time slot.
--   price per person = (what the venue charges per hour) / (players in the game), rounded up to a whole rupee.
-- The admin keeps one row per player count (min..max) for every venue + sport and can change any of them.
-- Time slots (hosting_slots) are removed: the host now picks the start time and the hours, inside the venue's opening hours.

-- 1) The old slot model goes away. hosted_games keeps its own copy of time, length and price, so existing games are untouched.
ALTER TABLE hosted_games DROP COLUMN IF EXISTS slot_id;
DROP TABLE IF EXISTS hosting_slots;

-- 2) One price per person for every player count of a venue + sport.
CREATE TABLE hosting_player_prices (
    venue_id         BIGINT         NOT NULL,
    sport_id         BIGINT         NOT NULL,
    players          INTEGER        NOT NULL,
    price_per_person NUMERIC(10, 2) NOT NULL,   -- for ONE hour of play
    active           BOOLEAN        NOT NULL DEFAULT TRUE,
    updated_at       TIMESTAMPTZ    NOT NULL DEFAULT now(),
    PRIMARY KEY (venue_id, sport_id, players),
    CONSTRAINT ck_hpp_players CHECK (players BETWEEN 2 AND 100),
    CONSTRAINT ck_hpp_price CHECK (price_per_person > 0),
    CONSTRAINT fk_hpp_sport FOREIGN KEY (venue_id, sport_id) REFERENCES hosting_sports (venue_id, sport_id) ON DELETE CASCADE
);

-- 3) Starting prices (what the venue charges for one hour). The admin can change every row afterwards under Admin -> Hosting.
--    min/max players are only used when the venue + sport has no hosting setup yet; an existing setup keeps its own min/max/courts.
CREATE TEMP TABLE _hp (venue_name TEXT, sport_name TEXT, total NUMERIC, min_p INTEGER, max_p INTEGER) ON COMMIT DROP;
INSERT INTO _hp (venue_name, sport_name, total, min_p, max_p) VALUES
    ('Dace Athletic Club | RK Puram', 'Football',    3600, 10, 16),
    ('Dace Athletic Club | RK Puram', 'Box Cricket', 3600, 10, 16),
    ('Dace Athletic Club | RK Puram', 'Pickleball',  2400,  4,  8),
    ('Dace Athletic Club | RK Puram', 'Padel',       3000,  4,  8),
    ('REPPP | Vasant Kunj',           'Pickleball',  1600,  4,  8),
    ('REPPP | Vasant Kunj',           'Padel',       2600,  4,  8),
    ('REPPP | Vasant Kunj',           'Box Cricket', 3600, 10, 16),
    ('REPPP | Mehrauli',              'Pickleball',  1400,  4,  8),
    ('REPPP | Mehrauli',              'Padel',       2700,  4,  8),
    ('REPPP | Mehrauli',              'Box Cricket', 2300, 10, 16),
    ('REPPP | Mehrauli',              'Football',    2300, 10, 16);

-- Sports a venue did not list yet (REPPP cricket / football) are added, with the same hourly price as normal booking price
-- so the 1-rupee placeholder can never leak into the booking flow. Existing venue + sport pairs are not touched.
WITH added AS (
    INSERT INTO venue_sports (venue_id, sport_id)
    SELECT v.id, s.id FROM _hp h JOIN venues v ON v.name = h.venue_name JOIN sports s ON s.name = h.sport_name
    ON CONFLICT DO NOTHING
    RETURNING venue_id, sport_id
)
INSERT INTO venue_sport_prices (venue_id, sport_id, price_per_hour)
SELECT a.venue_id, a.sport_id, h.total
  FROM added a JOIN venues v ON v.id = a.venue_id JOIN sports s ON s.id = a.sport_id
  JOIN _hp h ON h.venue_name = v.name AND h.sport_name = s.name
ON CONFLICT DO NOTHING;

INSERT INTO hosting_sports (venue_id, sport_id, min_players, max_players, courts, active)
SELECT v.id, s.id, h.min_p, h.max_p, 1, TRUE FROM _hp h JOIN venues v ON v.name = h.venue_name JOIN sports s ON s.name = h.sport_name
ON CONFLICT (venue_id, sport_id) DO NOTHING;

-- One row per player count from min to max: price per person = hourly total / players, rounded up to a whole rupee.
INSERT INTO hosting_player_prices (venue_id, sport_id, players, price_per_person, active)
SELECT hs.venue_id, hs.sport_id, g.n, CEIL(h.total / g.n), TRUE
  FROM _hp h
  JOIN venues v ON v.name = h.venue_name
  JOIN sports s ON s.name = h.sport_name
  JOIN hosting_sports hs ON hs.venue_id = v.id AND hs.sport_id = s.id
 CROSS JOIN LATERAL generate_series(hs.min_players, hs.max_players) AS g(n)
ON CONFLICT DO NOTHING;

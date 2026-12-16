-- Spots the admin books by hand for offline (phone / walk-in) players.
ALTER TABLE game_sessions ADD COLUMN offline_seats INTEGER NOT NULL DEFAULT 0 CHECK (offline_seats >= 0);
ALTER TABLE hosted_games ADD COLUMN offline_seats INTEGER NOT NULL DEFAULT 0 CHECK (offline_seats >= 0);

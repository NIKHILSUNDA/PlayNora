-- Hosting: each venue + sport can have its own start time / end time window for hosted games.
-- Users only see start and end times inside this window. NULL means "use the venue's opening hours".
ALTER TABLE hosting_sports ADD COLUMN start_time TIME;
ALTER TABLE hosting_sports ADD COLUMN end_time   TIME;

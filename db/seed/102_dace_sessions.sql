-- Demo games for the seeded venue, dated relative to the day this seed runs (India time). Real games are created by admins.
UPDATE venues SET latitude = 28.557385, longitude = 77.177843, place_name = 'Dace Athletic Club',
    map_url = 'https://www.google.com/maps/place/Dace+Athletic+Club/@28.5564896,77.1782719,16z/data=!4m6!3m5!1s0x390d1d8776a7d659:0x8c2a0c9ca6aab541!8m2!3d28.5573848!4d77.1778427!16s%2Fg%2F11nr1l7zwf?hl=en_GB'
WHERE name = 'Dace Athletic Club | RK Puram';

INSERT INTO game_sessions (venue_id, sport_name, title, level, total_spots, entry_fee, prize, session_date, start_time, end_time)
SELECT v.id, g.sport, g.title, g.level, g.spots, g.fee, g.prize, ((now() AT TIME ZONE 'Asia/Kolkata')::date + g.day), g.st::time, g.et::time
FROM venues v
CROSS JOIN (VALUES
  ('Football',    '8v8 Turf Showdown',   'Intermediate',      16, 150, 3000, 0, '18:00', '19:00'),
  ('Box Cricket', 'Box Cricket Blast',   'All levels',        16, 200, 4000, 0, '18:00', '19:00'),
  ('Pickleball',  'Doubles Open',        'Beginner friendly',  8, 120, 1500, 0, '19:00', '20:00'),
  ('Padel',       'Padel Pairs Clash',   'Intermediate',       8, 300, 3000, 0, '19:00', '20:00'),
  ('Football',    'Weekend Turf League', 'Competitive',       16, 200, 5000, 1, '19:00', '20:00'),
  ('Box Cricket', 'Night Cricket Cup',   'All levels',        16, 250, 6000, 2, '20:00', '21:00'),
  ('Pickleball',  'Mixed Doubles Meet',  'Beginner friendly',  8, 150, 2000, 2, '18:00', '19:00'),
  ('Padel',       'Padel Open Night',    'Intermediate',       8, 350, 4000, 3, '21:00', '22:00')
) AS g(sport, title, level, spots, fee, prize, day, st, et)
WHERE v.name = 'Dace Athletic Club | RK Puram';

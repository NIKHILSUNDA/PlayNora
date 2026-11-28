-- Demo data mirroring the original frontend mock data. Enabled only via the `dev` profile / FLYWAY_LOCATIONS.
INSERT INTO venues (id, name, location, price_per_hour, rating, review_count, image, open_time, close_time, description) VALUES
 (1,  'PlayZone Sports Arena',  'Koramangala, Bengaluru', 1200, 4.8, 324, '/images/venues/v1.jpg', '18:00', '22:00', 'PlayZone Sports Arena offers floodlit, well-maintained facilities in Koramangala.'),
 (2,  'Greenfield Turf',        'Indiranagar, Bengaluru', 1500, 4.7, 211, '/images/venues/v2.jpg', '18:00', '22:00', 'Greenfield Turf offers floodlit, well-maintained facilities in Indiranagar.'),
 (3,  'Kickoff Arena',          'Whitefield, Bengaluru',  1100, 4.5, 167, '/images/venues/v3.jpg', '18:00', '22:00', 'Kickoff Arena offers floodlit, well-maintained facilities in Whitefield.'),
 (4,  'Stadium One',            'Hebbal, Bengaluru',      2000, 4.9, 402, '/images/venues/v4.jpg', '18:00', '22:00', 'Stadium One offers floodlit, well-maintained facilities in Hebbal.'),
 (5,  'Boundary Box Cricket',   'Bellandur, Bengaluru',    900, 4.6, 189, '/images/venues/v5.jpg', '18:00', '22:00', 'Boundary Box Cricket offers floodlit, well-maintained facilities in Bellandur.'),
 (6,  'Sunset Turf',            'Sarjapur, Bengaluru',    1000, 4.7, 276, '/images/venues/v6.jpg', '18:00', '22:00', 'Sunset Turf offers floodlit, well-maintained facilities in Sarjapur.'),
 (7,  'Ace Pickleball Club',    'JP Nagar, Bengaluru',     700, 4.6, 142, '/images/venues/v7.jpg', '18:00', '22:00', 'Ace Pickleball Club offers floodlit, well-maintained facilities in JP Nagar.'),
 (8,  'Skyline Courts',         'Jayanagar, Bengaluru',    850, 4.5, 118, '/images/venues/v8.jpg', '18:00', '22:00', 'Skyline Courts offers floodlit, well-maintained facilities in Jayanagar.'),
 (9,  'Nightfall Courts',       'HSR Layout, Bengaluru',   950, 4.8, 205, '/images/venues/v9.jpg', '18:00', '22:00', 'Nightfall Courts offers floodlit, well-maintained facilities in HSR Layout.'),
 (10, 'Urban Sports Hub',       'HSR Layout, Bengaluru',   800, 4.6, 198, '/images/venues/v10.jpg', '18:00', '22:00', 'Urban Sports Hub offers floodlit, well-maintained facilities in HSR Layout.');

SELECT setval(pg_get_serial_sequence('venues', 'id'), 10);

INSERT INTO venue_sports (venue_id, sport_id)
SELECT v.venue_id, s.id FROM (VALUES
 (1,'Football'),(1,'Box Cricket'),(1,'Pickleball'),
 (2,'Football'),(3,'Football'),(4,'Football'),
 (5,'Box Cricket'),
 (6,'Football'),(6,'Box Cricket'),
 (7,'Pickleball'),(8,'Pickleball'),(9,'Pickleball'),
 (10,'Box Cricket'),(10,'Pickleball')
) AS v(venue_id, sport_name) JOIN sports s ON s.name = v.sport_name;

INSERT INTO venue_slots (venue_id, start_time)
SELECT v.id, t.start_time FROM venues v
CROSS JOIN (VALUES ('18:00'::time), ('19:00'::time), ('20:00'::time), ('21:00'::time)) AS t(start_time);

INSERT INTO venue_images (venue_id, position, url) SELECT id, 0, image FROM venues WHERE id <= 10;

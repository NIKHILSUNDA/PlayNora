-- The venue shown by the new frontend. No explicit id: safe on databases that already created venues.
INSERT INTO venues (name, location, price_per_hour, rating, review_count, image, open_time, close_time, description)
VALUES ('Dace Athletic Club | RK Puram', 'Sector 4, Rama Krishna Puram, New Delhi, Delhi 110022, India', 500, 4.8, 124,
        '/images/venues/dace-1.webp', '18:00', '22:00',
        'Dace Athletic Club in RK Puram, New Delhi offers football, box cricket, pickleball and padel.');

INSERT INTO venue_sports (venue_id, sport_id)
SELECT v.id, s.id FROM venues v JOIN sports s ON s.name IN ('Football', 'Box Cricket', 'Pickleball', 'Padel')
WHERE v.name = 'Dace Athletic Club | RK Puram';

INSERT INTO venue_sport_prices (venue_id, sport_id, price_per_hour)
SELECT v.id, s.id, p.price FROM venues v
JOIN (VALUES ('Football', 1500), ('Box Cricket', 1500), ('Pickleball', 500), ('Padel', 1000)) AS p(sport_name, price) ON TRUE
JOIN sports s ON s.name = p.sport_name
WHERE v.name = 'Dace Athletic Club | RK Puram';

INSERT INTO venue_slots (venue_id, start_time)
SELECT v.id, t.start_time FROM venues v
CROSS JOIN (VALUES ('18:00'::time), ('19:00'::time), ('20:00'::time), ('21:00'::time)) AS t(start_time)
WHERE v.name = 'Dace Athletic Club | RK Puram';

INSERT INTO venue_images (venue_id, position, url)
SELECT v.id, i.pos, i.url FROM venues v
CROSS JOIN (VALUES (0, '/images/venues/dace-1.webp'), (1, '/images/venues/dace-2.webp'), (2, '/images/venues/dace-3.webp'),
                   (3, '/images/venues/dace-4.webp'), (4, '/images/venues/dace-5.webp')) AS i(pos, url)
WHERE v.name = 'Dace Athletic Club | RK Puram';

-- Two REPPP venues in South Delhi. Run once in the Neon SQL Editor (safe to run again: it skips venues that already exist).
-- Real prices are NOT known yet: price_per_hour is a ₹1 placeholder (the column must be > 0) and no booking slots are created,
-- so these venues cannot be booked by the hourly flow until the admin sets them (Admin -> Venues). Hosting prices and slots
-- are set under Admin -> Hosting. Rating and review count are set by migration 011 (Vasant Kunj 5.0/36, Mehrauli 4.6/365).

-- 1) REPPP | Vasant Kunj  (24/7)
INSERT INTO venues (name, location, price_per_hour, rating, review_count, image, open_time, close_time, description, latitude, longitude, map_url, place_name, amenities)
SELECT 'REPPP | Vasant Kunj',
       'Farm 6, Green Avenue Street, Vasant Kunj, New Delhi, Delhi 110070',
       1, 5.0, 36, '/images/venues/reppp-vk-1.webp', '00:00', '23:59',
       'REPPP | Vasant Kunj in South Delhi is a modern sports facility designed for players who enjoy fast-paced racquet sports in a well-equipped setting. The venue features 4 pickleball courts and 1 padel court, making it a great choice for casual games, practice sessions, and competitive matches. Players can enjoy convenient amenities such as floodlights, air coolers, parking, washrooms, drinking water, and comfortable seating areas. Whether you are looking to play pickleball with friends or experience padel in a professionally maintained environment, REPPP offers a convenient sporting destination in Vasant Kunj. Book your game at REPPP | Vasant Kunj on PlayNora.',
       28.507228, 77.149764,
       'https://www.google.com/maps/dir//REPPP+%7C+Vasant+Kunj,+FARM+NO+6,+Green+Avenue+St,+Shree+Ram+Ln,+Vasant+Kunj,+New+Delhi,+Delhi+110070/@30.679946,76.7221076,11z/data=!4m8!4m7!1m0!1m5!1m1!1s0x390d1fffc2ebe011:0xa454ac093d043dea!2m2!1d77.1497636!2d28.5072284?entry=ttu&g_ep=EgoyMDI2MTIwNi4wIKXMDSoASAFQAw%3D%3D',
       'REPPP | Vasant Kunj',
       'Cafe|Drinking Water|Parking|Equipment Rental|Sitting Area|Washroom|Wi-Fi|Floodlights'
WHERE NOT EXISTS (SELECT 1 FROM venues WHERE name = 'REPPP | Vasant Kunj');

-- 2) REPPP Mehrauli (migration 011 renames it to 'REPPP | Mehrauli'). Opening hours were not given: the schema default (06:00-23:00) is used.
INSERT INTO venues (name, location, price_per_hour, rating, review_count, image, description, latitude, longitude, map_url, place_name, amenities)
SELECT 'REPPP | Mehrauli',
       'Farm No. 1, near Qutab Minar Metro Station, Ladha Sarai Village, Mehrauli, Delhi 110030',
       1, 4.6, 365, '/images/venues/reppp-mehrauli-1.webp',
       'Get Ready to Smash and Dink at Rackonnect Exclusive Padel Pickle Park (REPPP) – India’s biggest padel and pickleball facility, featuring 6 premium pickleball courts and 3 world-class padel courts imported from Poland. Designed for champions and sports enthusiasts, REPPP offers an unparalleled playing experience with top-tier court conditions and exclusive access. Whether you’re a seasoned pro or a beginner, step into a world of competitive action and a vibrant community at one of the finest sports parks in the country!',
       28.515149, 77.186404,
       'https://www.google.com/maps/dir//Rackonnect+Exclusive+Padel+Pickle+Park+(REPPP),+near+Qutab+Minar+Metro+Station,+Aam+Bagh,+Ladha+Sarai+Village,+Mehrauli,+New+Delhi,+Delhi+110030/@30.679946,76.7221076,11z/data=!4m8!4m7!1m0!1m5!1m1!1s0x390d1ff1ae1d3ccf:0xaa6e285e78f77f93!2m2!1d77.1864039!2d28.5151485?entry=ttu&g_ep=EgoyMDI2MTIwNi4wIKXMDSoASAFQAw%3D%3D',
       'Rackonnect Exclusive Padel Pickle Park (REPPP)',
       'Cafe|Drinking Water|Floodlights|Parking|Equipment Rental|Sitting Area|Washroom'
WHERE NOT EXISTS (SELECT 1 FROM venues WHERE name = 'REPPP | Mehrauli');

-- Sports: both venues offer pickleball and padel.
INSERT INTO venue_sports (venue_id, sport_id)
SELECT v.id, s.id FROM venues v JOIN sports s ON s.name IN ('Pickleball', 'Padel')
WHERE v.name IN ('REPPP | Vasant Kunj', 'REPPP | Mehrauli')
ON CONFLICT DO NOTHING;

-- Gallery (first image is the cover).
INSERT INTO venue_images (venue_id, position, url)
SELECT v.id, g.n - 1, '/images/venues/reppp-vk-' || g.n || '.webp'
FROM venues v CROSS JOIN generate_series(1, 7) AS g(n)
WHERE v.name = 'REPPP | Vasant Kunj' AND NOT EXISTS (SELECT 1 FROM venue_images i WHERE i.venue_id = v.id);

INSERT INTO venue_images (venue_id, position, url)
SELECT v.id, g.n - 1, '/images/venues/reppp-mehrauli-' || g.n || '.webp'
FROM venues v CROSS JOIN generate_series(1, 7) AS g(n)
WHERE v.name = 'REPPP | Mehrauli' AND NOT EXISTS (SELECT 1 FROM venue_images i WHERE i.venue_id = v.id);

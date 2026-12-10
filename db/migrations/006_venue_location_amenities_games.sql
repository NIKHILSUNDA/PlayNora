-- Venue map location + amenities (admin-controlled) and richer games (image, description, LIVE/UPCOMING chosen by admin).

-- Amenities shown on the venue page, '|' separated. Existing venues keep the four amenities the site always showed.
ALTER TABLE venues ADD COLUMN amenities TEXT NOT NULL DEFAULT 'Washroom|Parking|Drinking Water|Sitting Area';
ALTER TABLE venues ADD CONSTRAINT ck_venue_geo_pair CHECK ((latitude IS NULL) = (longitude IS NULL));
ALTER TABLE venues ADD CONSTRAINT ck_venue_geo_range CHECK (
    (latitude IS NULL OR latitude BETWEEN -90 AND 90) AND (longitude IS NULL OR longitude BETWEEN -180 AND 180));

ALTER TABLE game_sessions ADD COLUMN image       VARCHAR(300) NOT NULL DEFAULT '';
ALTER TABLE game_sessions ADD COLUMN description VARCHAR(300) NOT NULL DEFAULT '';
ALTER TABLE game_sessions ADD COLUMN phase       VARCHAR(10)  NOT NULL DEFAULT 'UPCOMING';
ALTER TABLE game_sessions ADD CONSTRAINT ck_session_phase CHECK (phase IN ('LIVE', 'UPCOMING'));
-- Games that already exist keep behaving as before: today's games are live, later ones upcoming.
UPDATE game_sessions SET phase = 'LIVE' WHERE session_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date;

CREATE OR REPLACE VIEW admin_venue_view AS
SELECT v.id,
       v.name,
       v.location,
       v.description,
       v.price_per_hour,
       v.status,
       v.submitted_by,
       v.rating,
       v.review_count,
       v.open_time,
       v.close_time,
       v.created_at,
       v.rejection_reason,
       COALESCE((SELECT string_agg(s.name, '|' ORDER BY s.id)
                 FROM venue_sports vs JOIN sports s ON s.id = vs.sport_id
                 WHERE vs.venue_id = v.id), '') AS sport_names,
       COALESCE((SELECT string_agg(i.url, '|' ORDER BY i.position)
                 FROM venue_images i WHERE i.venue_id = v.id), '') AS image_urls,
       COALESCE(b.bookings_count, 0) AS bookings_count,
       COALESCE(b.revenue, 0) AS revenue,
       COALESCE((SELECT string_agg(s.name || ':' || p.price_per_hour::text, '|' ORDER BY s.id)
                 FROM venue_sport_prices p JOIN sports s ON s.id = p.sport_id
                 WHERE p.venue_id = v.id), '') AS sport_prices,
       v.latitude,
       v.longitude,
       v.map_url,
       v.place_name,
       v.amenities
FROM venues v
LEFT JOIN (
    SELECT bk.venue_id,
           COUNT(*) FILTER (WHERE bk.status IN ('CONFIRMED', 'CANCELLED')) AS bookings_count,
           COALESCE(SUM(bk.total_amount) FILTER (WHERE bk.status = 'CONFIRMED'), 0) AS revenue
    FROM bookings bk
    GROUP BY bk.venue_id
) b ON b.venue_id = v.id;

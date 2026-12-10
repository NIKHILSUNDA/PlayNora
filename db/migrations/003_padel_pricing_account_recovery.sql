-- Padel, per-sport pricing, booked sport, Google sign-in, password reset.

INSERT INTO sports (slug, name, description, image)
VALUES ('padel', 'Padel', 'Outdoor padel courts.', '/images/sports/padel.jpg');

-- Optional per-sport hourly price; sports without a row use venues.price_per_hour.
CREATE TABLE venue_sport_prices (
    venue_id       BIGINT         NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
    sport_id       BIGINT         NOT NULL REFERENCES sports (id),
    price_per_hour NUMERIC(10, 2) NOT NULL,
    PRIMARY KEY (venue_id, sport_id),
    CONSTRAINT ck_sport_price CHECK (price_per_hour > 0)
);

-- Snapshot of the sport chosen at booking time (NULL for bookings made before this migration).
ALTER TABLE bookings ADD COLUMN sport_name VARCHAR(80);

ALTER TABLE users ADD COLUMN google_sub VARCHAR(64);
CREATE UNIQUE INDEX uq_users_google_sub ON users (google_sub) WHERE google_sub IS NOT NULL;

CREATE TABLE password_reset_tokens (
    id         UUID PRIMARY KEY,
    user_id    UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_reset_token_hash UNIQUE (token_hash)
);
CREATE INDEX idx_reset_tokens_user ON password_reset_tokens (user_id);

-- Admin read models: booked sport + per-sport prices (new columns only at the end of the views).
CREATE OR REPLACE VIEW admin_booking_view AS
SELECT b.id,
       b.reference,
       b.user_id,
       u.full_name AS user_name,
       u.email AS user_email,
       b.venue_id,
       v.name AS venue_name,
       COALESCE(b.sport_name,
                (SELECT string_agg(s.name, ', ' ORDER BY s.id)
                 FROM venue_sports vs JOIN sports s ON s.id = vs.sport_id
                 WHERE vs.venue_id = b.venue_id), '') AS sport,
       b.booking_date,
       b.start_time,
       b.total_amount AS amount,
       CASE
           WHEN b.status = 'CANCELLED' THEN 'CANCELLED'
           WHEN b.status = 'CONFIRMED'
                AND ((b.booking_date + b.end_time) AT TIME ZONE 'Asia/Kolkata') <= now() THEN 'COMPLETED'
           WHEN b.status = 'CONFIRMED' THEN 'CONFIRMED'
           ELSE 'PENDING'
       END AS status,
       CASE
           WHEN pay.status = 'CAPTURED' THEN 'PAID'
           WHEN pay.status = 'REFUNDED' THEN 'REFUNDED'
           WHEN pay.status = 'REFUND_REQUIRED' THEN 'REFUND_DUE'
           WHEN pay.status = 'CREATED' AND pay.failure_reason IS NOT NULL THEN 'FAILED'
           ELSE 'PENDING'
       END AS payment_status,
       b.created_at,
       b.cancel_reason
FROM bookings b
JOIN users u ON u.id = b.user_id
JOIN venues v ON v.id = b.venue_id
LEFT JOIN LATERAL (
    SELECT p.status, p.failure_reason
    FROM payments p
    WHERE p.booking_id = b.id
    ORDER BY (p.status <> 'CREATED') DESC, p.created_at DESC
    LIMIT 1
) pay ON TRUE
WHERE b.status IN ('CONFIRMED', 'CANCELLED')
   OR (b.status = 'PENDING_PAYMENT' AND b.hold_expires_at >= now());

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
                 WHERE p.venue_id = v.id), '') AS sport_prices
FROM venues v
LEFT JOIN (
    SELECT bk.venue_id,
           COUNT(*) FILTER (WHERE bk.status IN ('CONFIRMED', 'CANCELLED')) AS bookings_count,
           COALESCE(SUM(bk.total_amount) FILTER (WHERE bk.status = 'CONFIRMED'), 0) AS revenue
    FROM bookings bk
    GROUP BY bk.venue_id
) b ON b.venue_id = v.id;

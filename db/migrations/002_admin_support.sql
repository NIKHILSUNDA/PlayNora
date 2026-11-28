-- Admin dashboard support: venue lifecycle, sports metadata, refunds, platform settings, read-model views.

-- 1. Users: DISABLED -> BLOCKED
ALTER TABLE users DROP CONSTRAINT ck_users_status;
UPDATE users SET status = 'BLOCKED' WHERE status = 'DISABLED';
ALTER TABLE users ADD CONSTRAINT ck_users_status CHECK (status IN ('ACTIVE', 'BLOCKED'));

-- 2. Venues: status replaces the active flag; description, hours, review metadata, images
ALTER TABLE venues
    ADD COLUMN status           VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN description      VARCHAR(2000) NOT NULL DEFAULT '',
    ADD COLUMN open_time        TIME         NOT NULL DEFAULT '06:00',
    ADD COLUMN close_time       TIME         NOT NULL DEFAULT '23:00',
    ADD COLUMN submitted_by     VARCHAR(100) NOT NULL DEFAULT 'Admin',
    ADD COLUMN rejection_reason VARCHAR(255);
UPDATE venues SET status = CASE WHEN active THEN 'ACTIVE' ELSE 'INACTIVE' END;
DROP INDEX idx_venues_active_rating;
ALTER TABLE venues DROP COLUMN active;
ALTER TABLE venues ADD CONSTRAINT ck_venues_status CHECK (status IN ('ACTIVE', 'INACTIVE', 'PENDING', 'REJECTED'));
ALTER TABLE venues ADD CONSTRAINT ck_venues_hours CHECK (close_time > open_time);
CREATE INDEX idx_venues_status_rating ON venues (status, rating DESC, id);

CREATE TABLE venue_images (
    venue_id BIGINT       NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
    position INTEGER      NOT NULL,
    url      VARCHAR(300) NOT NULL,
    PRIMARY KEY (venue_id, position)
);
INSERT INTO venue_images (venue_id, position, url) SELECT id, 0, image FROM venues;

-- 3. Sports metadata
ALTER TABLE sports
    ADD COLUMN description VARCHAR(500) NOT NULL DEFAULT '',
    ADD COLUMN image       VARCHAR(300) NOT NULL DEFAULT '',
    ADD COLUMN status      VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE sports ADD CONSTRAINT ck_sports_status CHECK (status IN ('ACTIVE', 'INACTIVE'));
UPDATE sports SET description = '5-a-side and 7-a-side turf football.', image = '/images/sports/football.jpg' WHERE slug = 'football';
UPDATE sports SET description = 'Net-enclosed box cricket arenas.',     image = '/images/sports/cricket.jpg'   WHERE slug = 'cricket';
UPDATE sports SET description = 'Indoor and outdoor pickleball courts.', image = '/images/sports/pickleball.jpg' WHERE slug = 'pickleball';

-- 4. Bookings: cancellation metadata
ALTER TABLE bookings
    ADD COLUMN cancel_reason VARCHAR(255),
    ADD COLUMN cancelled_at  TIMESTAMPTZ;

-- 5. Payments: refunds
ALTER TABLE payments
    ADD COLUMN refund_id         VARCHAR(64),
    ADD COLUMN refund_amount     NUMERIC(12, 2),
    ADD COLUMN refund_started_at TIMESTAMPTZ,
    ADD COLUMN refunded_at       TIMESTAMPTZ;
ALTER TABLE payments DROP CONSTRAINT ck_payment_status;
ALTER TABLE payments ADD CONSTRAINT ck_payment_status CHECK (status IN ('CREATED', 'CAPTURED', 'REFUND_REQUIRED', 'REFUNDED'));

-- 6. Platform settings (single row)
CREATE TABLE platform_settings (
    id                         INTEGER PRIMARY KEY,
    platform_name              VARCHAR(60)    NOT NULL,
    support_email              VARCHAR(254)   NOT NULL,
    platform_fee               NUMERIC(10, 2) NOT NULL,
    cancellation_window_hours  INTEGER        NOT NULL,
    max_advance_booking_days   INTEGER        NOT NULL,
    maintenance_mode           BOOLEAN        NOT NULL DEFAULT FALSE,
    notify_new_booking         BOOLEAN        NOT NULL DEFAULT TRUE,
    notify_cancellation        BOOLEAN        NOT NULL DEFAULT TRUE,
    notify_payment_failure     BOOLEAN        NOT NULL DEFAULT TRUE,
    notify_venue_submission    BOOLEAN        NOT NULL DEFAULT TRUE,
    notify_daily_summary       BOOLEAN        NOT NULL DEFAULT FALSE,
    updated_at                 TIMESTAMPTZ    NOT NULL DEFAULT now(),
    CONSTRAINT ck_settings_singleton CHECK (id = 1),
    CONSTRAINT ck_settings_fee CHECK (platform_fee >= 0),
    CONSTRAINT ck_settings_window CHECK (cancellation_window_hours >= 0),
    CONSTRAINT ck_settings_advance CHECK (max_advance_booking_days BETWEEN 1 AND 365)
);
INSERT INTO platform_settings (id, platform_name, support_email, platform_fee, cancellation_window_hours, max_advance_booking_days)
VALUES (1, 'PlayNora', 'team@playnora.co.in', 50, 24, 60);

-- 7. Read models for the admin dashboard (derived statuses live in SQL so that filtering/sorting/paging stay in the database).
-- Operating-day logic uses Asia/Kolkata, matching playnora.booking.timezone.
CREATE VIEW admin_user_view AS
SELECT u.id,
       u.full_name AS name,
       u.email,
       COALESCE(u.phone, '') AS phone,
       u.role,
       u.status,
       u.created_at AS joined_at,
       COALESCE(s.bookings_count, 0) AS bookings_count,
       COALESCE(s.total_spent, 0) AS total_spent
FROM users u
LEFT JOIN (
    SELECT b.user_id,
           COUNT(*) FILTER (WHERE b.status IN ('CONFIRMED', 'CANCELLED')) AS bookings_count,
           COALESCE(SUM(b.total_amount) FILTER (WHERE b.status = 'CONFIRMED'), 0) AS total_spent
    FROM bookings b
    GROUP BY b.user_id
) s ON s.user_id = u.id;

CREATE VIEW admin_venue_view AS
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
       COALESCE(b.revenue, 0) AS revenue
FROM venues v
LEFT JOIN (
    SELECT bk.venue_id,
           COUNT(*) FILTER (WHERE bk.status IN ('CONFIRMED', 'CANCELLED')) AS bookings_count,
           COALESCE(SUM(bk.total_amount) FILTER (WHERE bk.status = 'CONFIRMED'), 0) AS revenue
    FROM bookings bk
    GROUP BY bk.venue_id
) b ON b.venue_id = v.id;

-- Abandoned checkouts (expired holds) are not business bookings, so they are excluded here.
CREATE VIEW admin_booking_view AS
SELECT b.id,
       b.reference,
       b.user_id,
       u.full_name AS user_name,
       u.email AS user_email,
       b.venue_id,
       v.name AS venue_name,
       COALESCE((SELECT string_agg(s.name, ', ' ORDER BY s.id)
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

CREATE VIEW admin_transaction_view AS
SELECT p.id,
       p.booking_id,
       b.reference AS booking_ref,
       u.full_name AS user_name,
       u.email AS user_email,
       p.amount,
       p.currency,
       CASE upper(COALESCE(p.method, ''))
           WHEN 'UPI' THEN 'UPI'
           WHEN 'CARD' THEN 'Card'
           WHEN 'NETBANKING' THEN 'Net Banking'
           WHEN 'WALLET' THEN 'Wallet'
           ELSE COALESCE(p.method, '')
       END AS method,
       CASE
           WHEN p.status = 'CAPTURED' THEN 'SUCCESS'
           WHEN p.status = 'REFUNDED' THEN 'REFUNDED'
           WHEN p.status = 'REFUND_REQUIRED' THEN 'REFUND_DUE'
           WHEN p.failure_reason IS NOT NULL THEN 'FAILED'
           ELSE 'PENDING'
       END AS status,
       p.provider_order_id AS razorpay_order_id,
       p.provider_payment_id AS razorpay_payment_id,
       p.refund_id,
       p.refund_amount,
       p.failure_reason,
       p.created_at
FROM payments p
JOIN bookings b ON b.id = p.booking_id
JOIN users u ON u.id = b.user_id;

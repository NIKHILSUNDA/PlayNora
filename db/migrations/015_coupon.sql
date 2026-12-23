alter table bookings add column if not exists coupon_code varchar(24), add column if not exists discount_amount numeric(12,2) not null default 0;
alter table bookings drop constraint if exists ck_booking_total;
alter table bookings add constraint ck_booking_total check (total_amount = venue_amount + platform_fee - discount_amount and total_amount > 0 and discount_amount >= 0);
alter table hosted_game_payments add column if not exists coupon_code varchar(24), add column if not exists discount_amount numeric(12,2) not null default 0;

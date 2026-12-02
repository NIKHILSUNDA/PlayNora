-- Admin can switch the platform fee on or off. TRUE keeps today's behaviour (the configured fee is charged and shown).
-- When FALSE no fee is charged, shown at checkout or added to the total; the configured amount is kept for when it is switched back on.
ALTER TABLE platform_settings ADD COLUMN platform_fee_enabled BOOLEAN NOT NULL DEFAULT TRUE;

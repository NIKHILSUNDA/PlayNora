-- Replaces the Redis features of the old Spring Boot backend so the app runs on Vercel + Postgres only.

-- Fixed-window rate limiter (per IP + bucket + minute).
CREATE TABLE rate_limits (
    bucket      VARCHAR(40)  NOT NULL,
    subject     VARCHAR(80)  NOT NULL,
    window_start BIGINT      NOT NULL,
    hits        INTEGER      NOT NULL DEFAULT 1,
    PRIMARY KEY (bucket, subject, window_start)
);
CREATE INDEX idx_rate_limits_window ON rate_limits (window_start);

-- Access tokens revoked by logout (jti) until they would have expired anyway.
CREATE TABLE token_denylist (
    jti        VARCHAR(64) PRIMARY KEY,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_token_denylist_expiry ON token_denylist (expires_at);

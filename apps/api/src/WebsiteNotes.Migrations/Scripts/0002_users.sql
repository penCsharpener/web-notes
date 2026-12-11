CREATE TABLE users (
  id                 uuid PRIMARY KEY,
  created_at         timestamptz NOT NULL DEFAULT now(),
  last_seen_at       timestamptz NOT NULL DEFAULT now(),
  purged_through_seq bigint      NOT NULL DEFAULT 0
);

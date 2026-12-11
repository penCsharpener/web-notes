CREATE TABLE notes (
  user_id           uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id                uuid        NOT NULL,
  domain            text        NOT NULL,
  match_mode        text        NOT NULL CHECK (match_mode IN ('exact','ignoreQuery','pathPrefix','domain','wildcard')),
  match_key         text        NOT NULL,
  url               text        NOT NULL,
  page_title        text        NOT NULL DEFAULT '',
  body              text        NOT NULL DEFAULT '',
  tags              text[]      NOT NULL DEFAULT '{}',
  anchor            jsonb       NULL,
  is_todo           boolean     NOT NULL DEFAULT false,
  is_done           boolean     NOT NULL DEFAULT false,
  remind_at         timestamptz NULL,
  expires_at        timestamptz NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  deleted_at        timestamptz NULL,
  version           integer     NOT NULL CHECK (version >= 1),
  device_id         text        NOT NULL DEFAULT '',
  seq               bigint      NOT NULL DEFAULT nextval('note_seq'),
  server_updated_at timestamptz NOT NULL DEFAULT now(),
  search            tsvector GENERATED ALWAYS AS (
                      setweight(to_tsvector('simple', page_title), 'A') ||
                      setweight(to_tsvector('simple', body), 'B')) STORED,
  PRIMARY KEY (user_id, id)
);

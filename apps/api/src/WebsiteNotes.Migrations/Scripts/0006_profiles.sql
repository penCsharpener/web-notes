-- Profiles: one user connects several browsers (e.g. work, private); every note belongs to exactly one profile.
-- Existing rows get 'default' through the column default (metadata-only change, no table rewrite).
ALTER TABLE notes ADD COLUMN IF NOT EXISTS profile text NOT NULL DEFAULT 'default'
  CONSTRAINT ck_notes_profile_len CHECK (char_length(profile) BETWEEN 1 AND 50);

-- Pull filtered by profile: WHERE user_id = ? AND profile = ? AND seq > ? ORDER BY seq.
CREATE INDEX IF NOT EXISTS ix_notes_user_profile_seq     ON notes (user_id, profile, seq);
-- Reader list filtered by profile with the default sort (updated_at DESC).
CREATE INDEX IF NOT EXISTS ix_notes_user_profile_updated ON notes (user_id, profile, updated_at DESC);

-- Profiles that were created explicitly exist before they have notes. The push upsert also registers
-- every profile it writes, so this table plus "default" is the full list.
CREATE TABLE IF NOT EXISTS profiles (
  user_id    uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 50),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, name)
);

INSERT INTO profiles (user_id, name)
SELECT DISTINCT user_id, profile FROM notes
ON CONFLICT (user_id, name) DO NOTHING;

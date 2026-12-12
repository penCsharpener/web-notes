-- Profile moves: a note can change its profile (the reader pushes it with a different profile). Browsers of the
-- old profile pull only their own profile, so they would keep a stale copy forever. former_profiles lists the
-- profiles the note used to belong to; a profile-filtered pull also returns notes that moved away from that
-- profile (carrying their new profile), so the old browser can drop its copy. Server-internal: never in a DTO,
-- only the push upsert writes it. Constant default: metadata-only change, no table rewrite.
ALTER TABLE notes ADD COLUMN IF NOT EXISTS former_profiles text[] NOT NULL DEFAULT '{}';

-- Pull for profile P, second branch: WHERE user_id = ? AND cardinality(former_profiles) > 0 AND P = ANY(former_profiles)
-- AND seq > ? ORDER BY seq. Moved notes are rare, so a partial (user_id, seq) index stays tiny and delivers them
-- in seq order; a GIN index on former_profiles would find them too, but unordered (sort needed for the cursor).
CREATE INDEX IF NOT EXISTS ix_notes_user_seq_moved ON notes (user_id, seq) WHERE cardinality(former_profiles) > 0;

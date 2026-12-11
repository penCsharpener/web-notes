CREATE INDEX IF NOT EXISTS ix_notes_title_trgm ON notes USING gin (page_title gin_trgm_ops);

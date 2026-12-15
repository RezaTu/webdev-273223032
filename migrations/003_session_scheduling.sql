-- Slice 3: sessions get a length and a creator, so clashes can be detected and only the
-- creator may reschedule or cancel. The unique index is the database's own last line of
-- defence: two sessions of one group can never start at the same moment, even if the
-- service-layer clash check were bypassed by a race.
ALTER TABLE sessions
  ADD COLUMN duration_minutes INTEGER NOT NULL DEFAULT 60
    CHECK (duration_minutes BETWEEN 15 AND 480),
  ADD COLUMN created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

UPDATE sessions s SET created_by = g.owner_id FROM groups g WHERE g.id = s.group_id;

CREATE UNIQUE INDEX sessions_group_starts_at_unique ON sessions (group_id, starts_at);
CREATE INDEX sessions_starts_at_idx ON sessions (starts_at);

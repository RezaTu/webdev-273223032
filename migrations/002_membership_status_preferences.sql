-- Slice 2: a per-membership notification preference, 0 (on) or 1 (muted).
ALTER TABLE memberships
  ADD COLUMN muted SMALLINT NOT NULL DEFAULT 0 CHECK (muted IN (0, 1));

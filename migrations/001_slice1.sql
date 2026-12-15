-- Slice 1: users, study groups, memberships (the many-to-many) and sessions, plus seed rows.
-- PostgreSQL. Seeded sessions are placed relative to now() so a fresh database always has
-- upcoming sessions to show.

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  google_id TEXT UNIQUE,
  email_verified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_email_lower_unique ON users (lower(email));

CREATE TABLE groups (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  course_code TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, group_id)
);

CREATE TABLE sessions (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  place TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Two seeded students. Neither has a password until SEED_STUDENT_PASSWORD is set,
-- and then only its bcrypt hash is stored.
INSERT INTO users (email, password_hash, email_verified) VALUES
  ('student@example.com', NULL, true),
  ('student2@example.com', NULL, true);

INSERT INTO groups (title, course_code, description, capacity, owner_id) VALUES
  ('Algorithms Exam Prep', 'CS301', 'Practice problems and exam review', 6, 1),
  ('Database Study Circle', 'DB210', 'SQL and normalization practice', 5, 1),
  ('Web Development Lab Buddies', 'WD330', 'Pair up on the course exercises', 2, 2);

INSERT INTO memberships (user_id, group_id) VALUES
  (1, 1),
  (1, 2),
  (2, 1),
  (2, 3);

INSERT INTO sessions (group_id, title, starts_at, place) VALUES
  (1, 'Dynamic Programming Review', date_trunc('hour', now()) + interval '2 days 18 hours', 'Library Room 204'),
  (1, 'Graph Algorithms Workshop', date_trunc('hour', now()) + interval '4 days 16 hours', 'Science Hall 112'),
  (2, 'SQL Joins Practice', date_trunc('hour', now()) + interval '3 days 17 hours', 'Study Lab 3');

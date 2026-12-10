PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  google_id TEXT UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  course_code TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  capacity INTEGER NOT NULL,
  owner_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (owner_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS memberships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  group_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, group_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  place TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
);

INSERT INTO users (email, password_hash, email_verified)
VALUES ('student@example.com', NULL, 1);

INSERT INTO groups (title, course_code, description, capacity, owner_id)
VALUES
  ('Algorithms Exam Prep', 'CS301', 'Practice problems and exam review', 6, 1),
  ('Database Study Circle', 'DB210', 'SQL and normalization practice', 5, 1);

INSERT INTO memberships (user_id, group_id)
VALUES
  (1, 1),
  (1, 2);

INSERT INTO sessions (group_id, title, starts_at, place)
VALUES
  (1, 'Dynamic Programming Review', '2026-12-15T18:00:00Z', 'Library Room 204'),
  (1, 'Graph Algorithms Workshop', '2026-12-18T16:30:00Z', 'Science Hall 112'),
  (2, 'SQL Joins Practice', '2026-12-17T17:00:00Z', 'Study Lab 3');

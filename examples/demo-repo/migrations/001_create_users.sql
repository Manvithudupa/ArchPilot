-- Initial users table for the demo application.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL
);
